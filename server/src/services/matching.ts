/**
 * Phase 7 + Ride Polishing + BlaBlaCar Parity — Matching Engine
 *
 * Turns a passenger's pickup/dropoff request into a ranked list of open trips.
 * Uses PostGIS corridor search (1.5km default corridor, ±90 min departure window,
 * sub-route distance & walking distance calculations) followed by JS scoring.
 */
import fs from 'fs';
import path from 'path';
import { query } from '~/db/pool';
import { getLocations } from '~/services/live';
import { logger } from '~/utils/logger';

// ── Weight file hot-reload ────────────────────────────────────────────────────
const WEIGHTS_PATH = path.resolve(__dirname, '../data/ranking_weights.json');

export interface RankingWeights {
  route_overlap: number;
  time_fit: number;
  detour: number;
  trust: number;
  preferences: number;
}

function loadWeights(): RankingWeights {
  try {
    return JSON.parse(fs.readFileSync(WEIGHTS_PATH, 'utf8')) as RankingWeights;
  } catch {
    logger.warn('ranking_weights.json not found; using defaults');
    return { route_overlap: 0.30, time_fit: 0.25, detour: 0.20, trust: 0.15, preferences: 0.10 };
  }
}

let _weights = loadWeights();

if (fs.existsSync(WEIGHTS_PATH)) {
  fs.watch(WEIGHTS_PATH, () => {
    try {
      _weights = loadWeights();
      logger.info({ weights: _weights }, 'ranking_weights.json reloaded');
    } catch { /* ignore transient write events */ }
  });
}

export function currentWeights(): RankingWeights { return _weights; }

// ── Types ─────────────────────────────────────────────────────────────────────
export interface TripPreferences {
  chat: 'quiet' | 'friendly' | 'chatty';
  smoking: boolean;
  pets: boolean;
  music: boolean;
  luggage: 'small' | 'medium' | 'large';
  spare_helmet: boolean;
}

export interface SearchParams {
  pickup_lat: number;
  pickup_lng: number;
  dropoff_lat: number;
  dropoff_lng: number;
  /** Centre of departure window */
  departure_time: Date;
  seats?: number;
  radius_m?: number;
  window_mins?: number;
  women_only?: boolean;
  community_id?: string | null;
  vehicle_type?: string | null;
  instant_only?: boolean;
  /** Passenger gender for preference scoring (optional) */
  passenger_gender?: string | null;
  /** Passenger user ID — used to filter blocked users */
  passenger_id?: string | null;
}

export interface SmartPickup {
  lat: number;
  lng: number;
  /** Nearest landmark name within 350 m, or null */
  landmark: string | null;
}

export interface MatchResult {
  trip_id: string;
  rider_id: string;
  rider_name: string;
  trust_score: number;
  rider_avg_rating: number;
  rider_total_trips: number;
  departure_time: string;
  origin_label: string;
  destination_label: string;
  origin_lat?: number;
  origin_lng?: number;
  dest_lat?: number;
  dest_lng?: number;
  route_geojson?: string | null;
  seats_available: number;
  seats_total: number;
  fare_set: number | null;
  fare_per_seat: number | null;
  fare_cap: number;
  pro_rata_fare_set: number | null;
  pro_rata_fare_cap: number;
  sub_leg_distance_km: number;
  total_distance_km: number;
  duration_mins: number;
  walking_distance_m: number;
  relative_time_badge: string;
  is_women_only: boolean;
  instant_book: boolean;
  allow_enroute_pickup: boolean;
  trip_status: 'open' | 'in_progress';
  max_two_in_back: boolean;
  prefs: TripPreferences;
  vehicle_type: string;
  vehicle_make: string;
  vehicle_model: string;
  registration_suffix: string;
  community_id: string | null;
  notes: string | null;
  smart_pickup: SmartPickup;
  smart_dropoff: SmartPickup;
  stopovers: Array<{ order: number; label: string; lat: number; lng: number }>;
  score: number;
  /** Score breakdown for "Why this match?" */
  score_breakdown: {
    route_overlap: number;
    time_fit: number;
    detour: number;
    trust: number;
    preferences: number;
  };
}

// ── PostGIS SQL filter ────────────────────────────────────────────────────────
const SEARCH_SQL = `
WITH candidates AS (
  SELECT
    t.id                  AS trip_id,
    t.rider_id,
    t.status              AS trip_status,
    COALESCE(t.allow_enroute_pickup, false) AS allow_enroute_pickup,
    u.name                AS rider_name,
    COALESCE(ts.score, 50)::numeric AS trust_score,
    COALESCE(ts.avg_rating, 0)::numeric AS rider_avg_rating,
    COALESCE(ts.total_trips, 0)::int AS rider_total_trips,
    t.depart_at           AS departure_time,
    t.origin_label,
    t.origin_lat,
    t.origin_lng,
    t.dest_label          AS destination_label,
    t.dest_lat,
    t.dest_lng,
    ST_AsGeoJSON(t.route) AS route_geojson,
    t.seats_available,
    t.seats_total,
    t.fare_set,
    t.fare_per_seat,
    t.fare_cap,
    t.distance_m,
    t.duration_s,
    t.is_women_only,
    COALESCE(t.instant_book, false) AS instant_book,
    COALESCE(t.max_two_in_back, false) AS max_two_in_back,
    COALESCE(t.prefs, '{"chat":"friendly","smoking":false,"pets":false,"music":true,"luggage":"medium","spare_helmet":false}'::jsonb) AS prefs,
    t.community_id,
    t.notes,
    COALESCE(t.stopovers, '[]'::jsonb) AS stopovers,
    vc.type               AS vehicle_type,
    vc.make               AS vehicle_make,
    vc.model              AS vehicle_model,
    v.plate_number        AS registration_suffix,
    LEAST(0.999, GREATEST(0.0,
      ST_LineLocatePoint(t.route::geometry, ST_SetSRID(ST_MakePoint($2, $1), 4326))
    )) AS pickup_frac,
    ST_LineSubstring(
      t.route::geometry,
      LEAST(0.999, GREATEST(0.0, ST_LineLocatePoint(t.route::geometry, ST_SetSRID(ST_MakePoint($2, $1), 4326)))),
      1.0
    ) AS tail_geom,
    ST_ClosestPoint(t.route::geometry, ST_SetSRID(ST_MakePoint($2, $1), 4326)) AS pickup_snap_geom
  FROM trips t
  JOIN users  u  ON t.rider_id   = u.id
  LEFT JOIN trust_scores ts ON ts.user_id = u.id
  JOIN vehicles  v  ON t.vehicle_id = v.id
  JOIN vehicle_catalog vc ON v.catalog_id = vc.id
  WHERE (
      t.status = 'open'
      OR (t.status = 'in_progress' AND COALESCE(t.allow_enroute_pickup, false) = true)
    )
    AND t.route IS NOT NULL
    AND t.seats_available > 0
    AND t.seats_available >= $5
    -- pickup within corridor
    AND ST_DWithin(
          t.route,
          ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography,
          $6
        )
    -- departure window (live en-route rides remain visible for up to 4 hours after start)
    AND (
      t.depart_at BETWEEN $7 AND $8
      OR (
        t.status = 'in_progress'
        AND COALESCE(t.allow_enroute_pickup, false) = true
        AND COALESCE(t.started_at, t.depart_at) >= NOW() - INTERVAL '4 hours'
      )
    )
    -- optional filters
    AND ($9::uuid IS NULL OR t.community_id = $9::uuid)
    AND ($10 = false OR t.is_women_only = true)
    AND ($11::text IS NULL OR vc.type = $11::text)
    -- block filter: exclude riders blocked by or who blocked the passenger
    AND ($12::uuid IS NULL OR t.rider_id NOT IN (
      SELECT blocked_id FROM blocked_users WHERE blocker_id = $12::uuid
      UNION
      SELECT blocker_id FROM blocked_users WHERE blocked_id = $12::uuid
    ))
    AND ($13 = false OR COALESCE(t.instant_book, false) = true)
)
SELECT
  c.trip_id, c.rider_id, c.trip_status, c.allow_enroute_pickup,
  c.rider_name, c.trust_score, c.rider_avg_rating, c.rider_total_trips,
  c.departure_time, c.origin_label, c.origin_lat, c.origin_lng,
  c.destination_label, c.dest_lat, c.dest_lng, c.route_geojson,
  c.seats_available, c.seats_total, c.fare_set, c.fare_per_seat, c.fare_cap,
  c.distance_m, c.duration_s, c.is_women_only, c.instant_book, c.max_two_in_back,
  c.prefs, c.community_id, c.notes, c.stopovers,
  c.vehicle_type, c.vehicle_make, c.vehicle_model, c.registration_suffix,
  c.pickup_frac,
  ST_Y(c.pickup_snap_geom) AS pickup_snap_lat,
  ST_X(c.pickup_snap_geom) AS pickup_snap_lng,
  ST_Distance(
    c.pickup_snap_geom::geography,
    ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography
  ) AS pickup_detour_m,
  ST_Y(ST_ClosestPoint(c.tail_geom, ST_SetSRID(ST_MakePoint($4, $3), 4326))) AS dropoff_snap_lat,
  ST_X(ST_ClosestPoint(c.tail_geom, ST_SetSRID(ST_MakePoint($4, $3), 4326))) AS dropoff_snap_lng,
  ST_Distance(
    ST_ClosestPoint(c.tail_geom, ST_SetSRID(ST_MakePoint($4, $3), 4326))::geography,
    ST_SetSRID(ST_MakePoint($4, $3), 4326)::geography
  ) AS dropoff_detour_m,
  GREATEST(0.05, LEAST(1.0,
    (1.0 - c.pickup_frac) * ST_LineLocatePoint(c.tail_geom, ST_SetSRID(ST_MakePoint($4, $3), 4326))
  )) AS raw_overlap,
  ROUND((
    GREATEST(0.05,
      (1.0 - c.pickup_frac) * ST_LineLocatePoint(c.tail_geom, ST_SetSRID(ST_MakePoint($4, $3), 4326))
    ) * c.distance_m / 1000.0
  )::numeric, 1) AS sub_leg_distance_km
FROM candidates c
WHERE ST_DWithin(
    c.tail_geom::geography,
    ST_SetSRID(ST_MakePoint($4, $3), 4326)::geography,
    $6
  )
  AND ST_Distance(
    c.pickup_snap_geom::geography,
    ST_ClosestPoint(c.tail_geom, ST_SetSRID(ST_MakePoint($4, $3), 4326))::geography
  ) > 100
ORDER BY c.departure_time
LIMIT 50
`;

// ── Nearest landmark lookup ───────────────────────────────────────────────────
async function nearestLandmark(lat: number, lng: number): Promise<string | null> {
  try {
    const res = await query<{ name: string }>(
      `SELECT name FROM landmarks
       WHERE ST_DWithin(
         location,
         ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
         350
       )
       ORDER BY ST_Distance(
         location,
         ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography
       )
       LIMIT 1`,
      [lng, lat],
    );
    return res.rows[0]?.name ?? null;
  } catch { return null; }
}

// ── Scoring helpers ───────────────────────────────────────────────────────────

function gaussianTimeFit(tripTime: Date, requestedTime: Date, sigmaMins = 30): number {
  const deltaMs = Math.abs(tripTime.getTime() - requestedTime.getTime());
  const deltaMins = deltaMs / 60_000;
  return Math.exp(-0.5 * Math.pow(deltaMins / sigmaMins, 2));
}

function detourScore(detourM: number, radiusM: number): number {
  return Math.max(0, 1 - detourM / radiusM);
}

function getRelativeTimeBadge(tripTime: Date, reqTime: Date): string {
  const diffMs = tripTime.getTime() - reqTime.getTime();
  const diffMins = Math.round(diffMs / 60_000);

  if (Math.abs(diffMins) <= 5) return '🟢 Right on time';
  if (diffMins > 0) {
    if (diffMins < 60) return `Leaves in ${diffMins}m`;
    const h = Math.floor(diffMins / 60);
    const m = diffMins % 60;
    return `+${h}h ${m > 0 ? `${m}m` : ''}`;
  } else {
    const absM = Math.abs(diffMins);
    if (absM < 60) return `${absM}m earlier`;
    return `-${Math.floor(absM / 60)}h earlier`;
  }
}

// ── Main search function ──────────────────────────────────────────────────────
export async function searchRides(params: SearchParams): Promise<MatchResult[]> {
  const {
    pickup_lat, pickup_lng, dropoff_lat, dropoff_lng,
    departure_time, seats = 1, radius_m = 1500, window_mins = 90,
    women_only = false, community_id = null, vehicle_type = null,
    instant_only = false, passenger_gender = null, passenger_id = null,
  } = params;

  const earliest = new Date(departure_time.getTime() - window_mins * 60_000);
  const latest   = new Date(departure_time.getTime() + window_mins * 60_000);

  const result = await query(
    SEARCH_SQL,
    [
      pickup_lat, pickup_lng,       // $1, $2
      dropoff_lat, dropoff_lng,     // $3, $4
      seats,                        // $5
      radius_m,                     // $6
      earliest, latest,             // $7, $8
      community_id,                 // $9
      women_only,                   // $10
      vehicle_type,                 // $11
      passenger_id,                 // $12
      instant_only,                 // $13
    ],
  );

  const weights = currentWeights();

  const rawMatches = await Promise.all(
    result.rows.map(async (row): Promise<MatchResult | null> => {
      const tripId = row.trip_id as string;
      const tripStatus = (row.trip_status as 'open' | 'in_progress') ?? 'open';
      const pickupFrac = Number(row.pickup_frac) || 0;

      // For already-started (in_progress) rides: if live GPS shows driver already passed pickup by > 800m, skip
      if (tripStatus === 'in_progress') {
        try {
          const liveLocs = await getLocations(tripId);
          const driverLoc = liveLocs.find((l) => l.userId === (row.rider_id as string)) ?? liveLocs[0];
          if (driverLoc) {
            const locRes = await query<{ driver_frac: number }>(
              `SELECT ST_LineLocatePoint(route::geometry, ST_SetSRID(ST_MakePoint($2, $1), 4326)) AS driver_frac
               FROM trips WHERE id = $3`,
              [driverLoc.lat, driverLoc.lng, tripId],
            );
            const driverFrac = Number(locRes.rows[0]?.driver_frac ?? 0);
            const passedMeters = (driverFrac - pickupFrac) * (Number(row.distance_m) || 0);
            if (passedMeters > 800) {
              return null;
            }
          }
        } catch {
          // If live GPS check unavailable, keep trip eligible
        }
      }

      const snapLat: number = Number(row.pickup_snap_lat);
      const snapLng: number = Number(row.pickup_snap_lng);
      const dropSnapLat: number = Number(row.dropoff_snap_lat);
      const dropSnapLng: number = Number(row.dropoff_snap_lng);
      const detourM: number = Number(row.pickup_detour_m);
      const rawOverlap: number = Number(row.raw_overlap);

      const overlapScore = Math.min(1, Math.max(0, rawOverlap));
      const tripDepart = new Date(row.departure_time as string);
      const tfScore      = gaussianTimeFit(tripDepart, departure_time);
      const detScore     = detourScore(detourM, radius_m);
      const tScore       = Math.min(1, Number(row.trust_score) / 100);

      let prefScore = 0.5;
      if (passenger_gender === 'female' && row.is_women_only) prefScore = 1.0;
      else if (passenger_gender !== 'female' && !row.is_women_only) prefScore = 0.8;
      if (row.instant_book) prefScore = Math.min(1, prefScore + 0.15);

      const totalScore =
        overlapScore * weights.route_overlap +
        tfScore      * weights.time_fit +
        detScore     * weights.detour +
        tScore       * weights.trust +
        prefScore    * weights.preferences;

      const [pickupLm, dropoffLm] = await Promise.all([
        nearestLandmark(snapLat, snapLng),
        nearestLandmark(dropSnapLat, dropSnapLng),
      ]);

      const subLegKm = Number(row.sub_leg_distance_km) || 0;
      const walkingM = Math.round(detourM);

      // Pro-rata per-seat calculations (THE MONEY RULE: never exceeds sub-leg cap)
      const seatsTotal = Math.max(1, Number(row.seats_total) || 1);
      const perSeatCapFull = Number(row.fare_cap) / seatsTotal;
      const proRataFareCap = Math.max(5, Math.ceil(perSeatCapFull * rawOverlap));

      const perSeatSetFull =
        row.fare_per_seat != null
          ? Number(row.fare_per_seat)
          : row.fare_set != null
          ? Number(row.fare_set) / seatsTotal
          : null;

      let proRataFareSet: number | null = null;
      if (perSeatSetFull != null) {
        proRataFareSet = Math.min(proRataFareCap, Math.max(5, Math.round(perSeatSetFull * rawOverlap)));
      }

      const defaultPrefs: TripPreferences = {
        chat: 'friendly',
        smoking: false,
        pets: false,
        music: true,
        luggage: 'medium',
        spare_helmet: false,
      };
      const rawPrefs = (row.prefs ?? {}) as Partial<TripPreferences>;

      return {
        trip_id:              row.trip_id as string,
        rider_id:             row.rider_id as string,
        rider_name:           row.rider_name as string,
        trust_score:          Number(row.trust_score),
        rider_avg_rating:     Number(row.rider_avg_rating) || 0,
        rider_total_trips:    Number(row.rider_total_trips) || 0,
        departure_time:       tripDepart.toISOString(),
        origin_label:         row.origin_label as string,
        destination_label:    row.destination_label as string,
        origin_lat:           row.origin_lat != null ? Number(row.origin_lat) : undefined,
        origin_lng:           row.origin_lng != null ? Number(row.origin_lng) : undefined,
        dest_lat:             row.dest_lat != null ? Number(row.dest_lat) : undefined,
        dest_lng:             row.dest_lng != null ? Number(row.dest_lng) : undefined,
        route_geojson:        (row.route_geojson as string | null) ?? null,
        seats_available:      Number(row.seats_available),
        seats_total:          seatsTotal,
        fare_set:             row.fare_set != null ? Number(row.fare_set) : null,
        fare_per_seat:        perSeatSetFull != null ? Math.round(perSeatSetFull) : null,
        fare_cap:             Number(row.fare_cap),
        pro_rata_fare_set:    proRataFareSet,
        pro_rata_fare_cap:    proRataFareCap,
        sub_leg_distance_km:  subLegKm,
        total_distance_km:    Math.round(((Number(row.distance_m) || 0) / 1000) * 10) / 10,
        duration_mins:        Math.round((Number(row.duration_s) || 0) / 60),
        walking_distance_m:   walkingM,
        relative_time_badge:
          row.trip_status === 'in_progress'
            ? '🟢 Live · On the move'
            : getRelativeTimeBadge(tripDepart, departure_time),
        is_women_only:        Boolean(row.is_women_only),
        instant_book:         Boolean(row.instant_book),
        allow_enroute_pickup: Boolean(row.allow_enroute_pickup),
        trip_status:          (row.trip_status as 'open' | 'in_progress') ?? 'open',
        max_two_in_back:      Boolean(row.max_two_in_back),
        prefs:                { ...defaultPrefs, ...rawPrefs },
        vehicle_type:         row.vehicle_type as string,
        vehicle_make:         row.vehicle_make as string,
        vehicle_model:        row.vehicle_model as string,
        registration_suffix:  row.registration_suffix as string,
        community_id:         row.community_id as string | null,
        notes:                row.notes as string | null,
        smart_pickup: {
          lat:      snapLat,
          lng:      snapLng,
          landmark: pickupLm,
        },
        smart_dropoff: {
          lat:      dropSnapLat,
          lng:      dropSnapLng,
          landmark: dropoffLm,
        },
        stopovers:            (row.stopovers as Array<{ order: number; label: string; lat: number; lng: number }>) ?? [],
        score: Math.round(totalScore * 1000) / 1000,
        score_breakdown: {
          route_overlap: Math.round(overlapScore * weights.route_overlap * 1000) / 1000,
          time_fit:      Math.round(tfScore      * weights.time_fit      * 1000) / 1000,
          detour:        Math.round(detScore     * weights.detour        * 1000) / 1000,
          trust:         Math.round(tScore       * weights.trust         * 1000) / 1000,
          preferences:   Math.round(prefScore    * weights.preferences   * 1000) / 1000,
        },
      } satisfies MatchResult;
    }),
  );

  const results = rawMatches.filter((m): m is MatchResult => m !== null);
  return results.sort((a, b) => b.score - a.score);
}
