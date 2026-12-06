// ─────────────────────────────────────────────────────────────
// Routing service — ORS Directions with OSRM + road-polyline fallback
// ─────────────────────────────────────────────────────────────
// Rule: Routing APIs are NEVER called at search time.
//   1. Look up route_cache by rounded coordinates.
//   2. If found → return cached geometry.
//   3. If not → try ORS → fallback to OSRM → fallback to road-factored LineString.
//   4. Store PostGIS LINESTRING in route_cache (for direct origin-dest).
// ─────────────────────────────────────────────────────────────
import { query } from '~/db/pool';
import { env } from '~/config/app';
import { logger } from '~/utils/logger';

export interface StopoverCoord {
  order?: number;
  label?: string;
  lat: number;
  lng: number;
}

export interface RouteResult {
  distance_m: number;
  duration_s: number;
  /** PostGIS LINESTRING as WKT — already stored in DB */
  route_wkt: string;
  source: 'cache' | 'ors' | 'osrm' | 'fallback';
}

// Round to 4 decimal places for cache key
function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371e3;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ── ORS Directions API call ────────────────────────────────────
async function fetchOrsRoute(
  originLat: number,
  originLng: number,
  destLat: number,
  destLng: number,
  stopovers: StopoverCoord[] = [],
): Promise<{ distance_m: number; duration_s: number; geojson: object } | null> {
  if (!env.ORS_API_KEY) {
    logger.warn('ORS_API_KEY not set — skipping ORS');
    return null;
  }

  const url = 'https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson';
  logger.info({ originLat, originLng, destLat, destLng, stopoverCount: stopovers.length }, 'calling ORS directions');

  const coordinates = [
    [originLng, originLat],
    ...stopovers.map((s) => [s.lng, s.lat]),
    [destLng, destLat],
  ];

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': env.ORS_API_KEY,
        'Content-Type': 'application/json',
        'Accept': 'application/json, application/geo+json, application/gpx+xml, img/png; charset=utf-8',
      },
      body: JSON.stringify({ coordinates }),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      logger.warn({ status: res.status }, 'ORS directions request failed — falling back to OSRM');
      return null;
    }

    const data = await res.json() as {
      features: Array<{
        properties: { summary: { distance: number; duration: number } };
        geometry: object;
      }>;
    };

    const feature = data.features?.[0];
    if (!feature) return null;

    return {
      distance_m: Math.round(feature.properties.summary.distance),
      duration_s: Math.round(feature.properties.summary.duration),
      geojson: feature.geometry,
    };
  } catch (err) {
    logger.warn({ err }, 'ORS directions failed/timed out — falling back to OSRM');
    return null;
  }
}

// ── Free OSRM fallback (no key required) ──────────────────────
async function fetchOsrmRoute(
  originLat: number,
  originLng: number,
  destLat: number,
  destLng: number,
  stopovers: StopoverCoord[] = [],
): Promise<{ distance_m: number; duration_s: number; geojson: object } | null> {
  const coords = [
    `${originLng},${originLat}`,
    ...stopovers.map((s) => `${s.lng},${s.lat}`),
    `${destLng},${destLat}`,
  ].join(';');

  const url = `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`;
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      logger.warn({ status: res.status }, 'OSRM route request failed');
      return null;
    }
    const data = await res.json() as {
      code?: string;
      routes?: Array<{
        distance: number;
        duration: number;
        geometry: object;
      }>;
    };
    const r = data.routes?.[0];
    if (!r || !r.geometry) return null;
    return {
      distance_m: Math.round(r.distance),
      duration_s: Math.round(r.duration),
      geojson: r.geometry,
    };
  } catch (err) {
    logger.warn({ err }, 'OSRM fallback failed or timed out');
    return null;
  }
}

// ── Road-factored geometry fallback if offline / rate-limited ─
function buildFallbackRoute(
  originLat: number,
  originLng: number,
  destLat: number,
  destLng: number,
  stopovers: StopoverCoord[] = [],
): { distance_m: number; duration_s: number; geojson: object } {
  const pts: Array<[number, number]> = [
    [originLng, originLat],
    ...stopovers.map((s) => [s.lng, s.lat] as [number, number]),
    [destLng, destLat],
  ];

  let straightM = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    straightM += haversineMeters(p1[1], p1[0], p2[1], p2[0]);
  }

  const distance_m = Math.max(500, Math.round(straightM * 1.35));
  const duration_s = Math.max(120, Math.round((distance_m / 1000) * 150)); // ~24 km/h urban avg

  return {
    distance_m,
    duration_s,
    geojson: {
      type: 'LineString',
      coordinates: pts,
    },
  };
}

// ── Main: cache-first route fetch ─────────────────────────────
export async function getRoute(
  originLat: number,
  originLng: number,
  destLat: number,
  destLng: number,
  stopovers: StopoverCoord[] = [],
): Promise<RouteResult | null> {
  const oLat = round4(originLat);
  const oLng = round4(originLng);
  const dLat = round4(destLat);
  const dLng = round4(destLng);

  // 1. Check cache (only for standard origin-to-destination routes without intermediate stops)
  if (stopovers.length === 0) {
    const cached = await query<{
      distance_m: number;
      duration_s: number;
      route_wkt: string;
    }>(
      `SELECT distance_m,
              duration_s,
              ST_AsText(route::geometry) AS route_wkt
       FROM route_cache
       WHERE origin_lat = $1
         AND origin_lng = $2
         AND dest_lat   = $3
         AND dest_lng   = $4`,
      [oLat, oLng, dLat, dLng],
    );

    if (cached.rows.length > 0) {
      logger.debug({ oLat, oLng, dLat, dLng }, 'route cache hit');
      const row = cached.rows[0]!;
      void query(
        `UPDATE route_cache SET last_used_at = NOW()
         WHERE origin_lat = $1 AND origin_lng = $2 AND dest_lat = $3 AND dest_lng = $4`,
        [oLat, oLng, dLat, dLng],
      ).catch(() => {});
      return {
        distance_m: row.distance_m,
        duration_s: row.duration_s,
        route_wkt: row.route_wkt,
        source: 'cache',
      };
    }
  }

  // 2. Try ORS -> fallback to OSRM -> fallback to road-factored LineString
  let routeData = await fetchOrsRoute(originLat, originLng, destLat, destLng, stopovers);
  let source: RouteResult['source'] = 'ors';

  if (!routeData) {
    routeData = await fetchOsrmRoute(originLat, originLng, destLat, destLng, stopovers);
    source = 'osrm';
  }

  if (!routeData) {
    routeData = buildFallbackRoute(originLat, originLng, destLat, destLng, stopovers);
    source = 'fallback';
  }

  // 3. Store in route_cache as PostGIS GEOGRAPHY if fetched from live router without stopovers
  if (stopovers.length === 0 && source !== 'fallback') {
    await query(
      `INSERT INTO route_cache (origin_lat, origin_lng, dest_lat, dest_lng,
         distance_m, duration_s, route)
       VALUES ($1, $2, $3, $4, $5, $6,
         ST_SetSRID(ST_GeomFromGeoJSON($7), 4326)::geography)
       ON CONFLICT (origin_lat, origin_lng, dest_lat, dest_lng)
       DO UPDATE SET
         distance_m = $5,
         duration_s = $6,
         route      = ST_SetSRID(ST_GeomFromGeoJSON($7), 4326)::geography,
         last_used_at = NOW(),
         created_at = NOW()`,
      [oLat, oLng, dLat, dLng, routeData.distance_m, routeData.duration_s, JSON.stringify(routeData.geojson)],
    );
  }

  // Convert GeoJSON geometry to WKT
  const wktRes = await query<{ route_wkt: string }>(
    `SELECT ST_AsText(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326)) AS route_wkt`,
    [JSON.stringify(routeData.geojson)],
  );

  return {
    distance_m: routeData.distance_m,
    duration_s: routeData.duration_s,
    route_wkt: wktRes.rows[0]?.route_wkt ?? '',
    source,
  };
}

// ── Turn-by-turn directions for In-App Navigation ─────────────
export interface RouteStep {
  instruction: string;
  road: string;
  distance_m: number;
  duration_s: number;
  lat: number;
  lng: number;
  maneuver_type: string;
  maneuver_modifier?: string;
}

export interface RouteLegSummary {
  from_label: string;
  to_label: string;
  distance_m: number;
  duration_s: number;
}

export interface RouteDirections {
  distance_m: number;
  duration_s: number;
  steps: RouteStep[];
  legs: RouteLegSummary[];
  geojson: object;
}

function formatOsrmInstruction(
  type: string,
  modifier: string | undefined,
  roadName: string,
): string {
  const modText = modifier ? modifier.replace(/_/g, ' ') : '';
  const roadPart = roadName ? ` onto ${roadName}` : '';
  switch (type) {
    case 'depart':
      return roadName ? `Head on ${roadName}` : 'Start driving along the route';
    case 'arrive':
      return 'Arrive at destination';
    case 'turn':
    case 'new name':
    case 'end of road':
      return `${modifier ? `Turn ${modText}` : 'Continue'}${roadPart}`;
    case 'merge':
      return `Merge ${modText}${roadPart}`;
    case 'fork':
      return `Keep ${modText || 'straight'} at fork${roadPart}`;
    case 'roundabout':
    case 'rotary':
      return `Take roundabout${roadPart}`;
    case 'off ramp':
    case 'on ramp':
      return `Take ramp ${modText}${roadPart}`;
    default:
      return roadName ? `Continue on ${roadName}` : 'Continue straight';
  }
}

export async function getRouteDirections(
  originLat: number,
  originLng: number,
  destLat: number,
  destLng: number,
  stopovers: StopoverCoord[] = [],
  originLabel = 'Start',
  destLabel = 'Destination',
): Promise<RouteDirections> {
  const orderedStops = [...stopovers].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const waypoints: Array<{ label: string; lat: number; lng: number }> = [
    { label: originLabel, lat: originLat, lng: originLng },
    ...orderedStops.map((s, idx) => ({
      label: s.label || `Stop ${idx + 1}`,
      lat: Number(s.lat),
      lng: Number(s.lng),
    })),
    { label: destLabel, lat: destLat, lng: destLng },
  ];

  const coords = waypoints.map((w) => `${w.lng},${w.lat}`).join(';');
  const url = `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=true`;

  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        routes?: Array<{
          distance: number;
          duration: number;
          geometry: object;
          legs?: Array<{
            distance: number;
            duration: number;
            steps?: Array<{
              distance: number;
              duration: number;
              name?: string;
              maneuver?: {
                type?: string;
                modifier?: string;
                location?: [number, number];
              };
            }>;
          }>;
        }>;
      };

      const route = data.routes?.[0];
      if (route && route.geometry) {
        const steps: RouteStep[] = [];
        const legs: RouteLegSummary[] = [];

        (route.legs ?? []).forEach((leg, legIdx) => {
          const fromWp = waypoints[legIdx];
          const toWp = waypoints[legIdx + 1];
          legs.push({
            from_label: fromWp?.label ?? `Stop ${legIdx}`,
            to_label: toWp?.label ?? 'Destination',
            distance_m: Math.round(leg.distance),
            duration_s: Math.round(leg.duration),
          });

          for (const st of leg.steps ?? []) {
            const loc = st.maneuver?.location;
            const mType = st.maneuver?.type ?? 'continue';
            const mMod = st.maneuver?.modifier;
            const road = st.name?.trim() ?? '';
            steps.push({
              instruction:
                mType === 'arrive' && toWp
                  ? `Arrive at ${toWp.label}`
                  : formatOsrmInstruction(mType, mMod, road),
              road,
              distance_m: Math.round(st.distance),
              duration_s: Math.round(st.duration),
              lat: loc?.[1] ?? toWp?.lat ?? destLat,
              lng: loc?.[0] ?? toWp?.lng ?? destLng,
              maneuver_type: mType,
              maneuver_modifier: mMod,
            });
          }
        });

        return {
          distance_m: Math.round(route.distance),
          duration_s: Math.round(route.duration),
          steps,
          legs,
          geojson: route.geometry,
        };
      }
    }
  } catch (err) {
    logger.warn({ err }, 'OSRM turn-by-turn directions failed — using waypoint fallback');
  }

  // Fallback leg-by-leg guidance
  const fb = buildFallbackRoute(originLat, originLng, destLat, destLng, orderedStops);
  const steps: RouteStep[] = [];
  const legs: RouteLegSummary[] = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i]!;
    const b = waypoints[i + 1]!;
    const dM = Math.max(300, Math.round(haversineMeters(a.lat, a.lng, b.lat, b.lng) * 1.3));
    const durS = Math.max(60, Math.round((dM / 1000) * 150));
    legs.push({ from_label: a.label, to_label: b.label, distance_m: dM, duration_s: durS });
    steps.push({
      instruction: `Drive towards ${b.label}`,
      road: `${a.label} → ${b.label}`,
      distance_m: dM,
      duration_s: durS,
      lat: b.lat,
      lng: b.lng,
      maneuver_type: i === waypoints.length - 2 ? 'arrive' : 'continue',
    });
  }

  return {
    distance_m: fb.distance_m,
    duration_s: fb.duration_s,
    steps,
    legs,
    geojson: fb.geojson,
  };
}
