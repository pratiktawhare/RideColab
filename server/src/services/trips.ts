// ─────────────────────────────────────────────────────────────
// Trip service — fare cap calculation + weekly limit logic
// ─────────────────────────────────────────────────────────────
import { query, withTransaction } from '~/db/pool';
import { logger } from '~/utils/logger';
import { calculateFareCap, getConfig } from '~/services/fare';
import { getRoute } from '~/services/routing';

export type { FareCap } from '~/services/fare';
export { calculateFareCap };

export interface SuggestedStopover {
  name: string;
  label: string;
  lat: number;
  lng: number;
  category: string;
  position_fraction: number;
}

// ── Suggest popular landmarks along route as stopovers ────────
export async function getSuggestedStopovers(
  originLat: number,
  originLng: number,
  destLat: number,
  destLng: number,
): Promise<SuggestedStopover[]> {
  const route = await getRoute(originLat, originLng, destLat, destLng);
  if (!route || !route.route_wkt) return [];

  const res = await query<SuggestedStopover>(
    `SELECT name,
            name AS label,
            ST_Y(location::geometry) AS lat,
            ST_X(location::geometry) AS lng,
            category,
            ROUND(ST_LineLocatePoint(ST_GeomFromText($1, 4326), location::geometry)::numeric, 3) AS position_fraction
     FROM landmarks
     WHERE ST_DWithin(
             location,
             ST_GeogFromText($1),
             500
           )
       AND ST_Distance(location, ST_SetSRID(ST_MakePoint($3, $2), 4326)::geography) > 1000
       AND ST_Distance(location, ST_SetSRID(ST_MakePoint($5, $4), 4326)::geography) > 1000
     ORDER BY ST_LineLocatePoint(ST_GeomFromText($1, 4326), location::geometry)
     LIMIT 5`,
    [route.route_wkt, originLat, originLng, destLat, destLng],
  );

  return res.rows;
}

// calculateFareCap and getConfig are imported from ~/services/fare

// ── Check weekly trip limit ────────────────────────────────────
export async function checkWeeklyLimit(riderId: string): Promise<void> {
  const limitStr = await getConfig('trip.weekly_limit', '14');
  const limit = parseInt(limitStr, 10);
  if (!Number.isFinite(limit) || limit <= 0) return;

  // Materialise reset if cron missed (Render sleep mitigation)
  await query(
    `UPDATE users
     SET weekly_trips_used = 0,
         weekly_reset_at = date_trunc('week', NOW()) + INTERVAL '7 days'
     WHERE id = $1 AND weekly_reset_at <= NOW()`,
    [riderId],
  );

  const res = await query<{ weekly_trips_used: number }>(
    `SELECT weekly_trips_used FROM users WHERE id = $1`,
    [riderId],
  );

  const used = res.rows[0]?.weekly_trips_used ?? 0;
  if (used >= limit) {
    const err = Object.assign(new Error('WEEKLY_LIMIT_EXCEEDED'), {
      name: 'WEEKLY_LIMIT_EXCEEDED',
      limit,
    });
    throw err;
  }
}

// ── Increment weekly trip counter ─────────────────────────────
export async function incrementWeeklyTrips(
  riderId: string,
  client?: import('pg').PoolClient,
): Promise<void> {
  const q = client
    ? (text: string, params: unknown[]) => client.query(text, params)
    : (text: string, params: unknown[]) => query(text, params);

  await q(
    `UPDATE users SET weekly_trips_used = weekly_trips_used + 1 WHERE id = $1`,
    [riderId],
  );
}

// ── Materialise recurring trips for next N days ───────────────
export async function materialiseRecurringTrips(days = 7): Promise<number> {
  // Find parent trips with rrule set and is_recurring = true
  const parents = await query<{
    id: string;
    rider_id: string;
    vehicle_id: string | null;
    origin_label: string;
    origin_lat: number;
    origin_lng: number;
    dest_label: string;
    dest_lat: number;
    dest_lng: number;
    route: string | null;
    distance_m: number | null;
    duration_s: number | null;
    seats_total: number;
    seats_available: number;
    fare_set: number;
    fare_cap: number;
    community_id: string | null;
    notes: string | null;
    depart_at: Date;
    rrule: string;
  }>(
    `SELECT t.*
     FROM trips t
     WHERE t.is_recurring = true
       AND t.rrule IS NOT NULL
       AND t.parent_trip_id IS NULL
       AND t.status != 'cancelled'`,
  );

  let created = 0;

  for (const parent of parents.rows) {
    // Simple daily weekday materialisation
    // A full RRULE parser would be rrule.js; for now we do simple MON-FRI logic
    const now = new Date();
    for (let d = 1; d <= days; d++) {
      const target = new Date(now);
      target.setDate(now.getDate() + d);
      // Skip weekends for simplest case (Mon=1, Fri=5)
      const dow = target.getDay();
      if (dow === 0 || dow === 6) continue;

      // Set departure time from parent
      const parentDepart = new Date(parent.depart_at);
      target.setHours(parentDepart.getHours(), parentDepart.getMinutes(), 0, 0);

      // Check if child already exists for this date
      const exists = await query(
        `SELECT id FROM trips WHERE parent_trip_id = $1 AND DATE(depart_at) = DATE($2)`,
        [parent.id, target.toISOString()],
      );
      if (exists.rows.length > 0) continue;

      // Create child trip
      await query(
        `INSERT INTO trips (
          rider_id, vehicle_id, origin_label, origin_lat, origin_lng,
          dest_label, dest_lat, dest_lng, route, distance_m, duration_s,
          depart_at, seats_total, seats_available, fare_set, fare_cap,
          status, community_id, is_recurring, parent_trip_id, notes
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,
          $9::geography,$10,$11,$12,$13,$14,$15,$16,
          'open',$17,false,$18,$19
        )`,
        [
          parent.rider_id,
          parent.vehicle_id,
          parent.origin_label,
          Number(parent.origin_lat),
          Number(parent.origin_lng),
          parent.dest_label,
          Number(parent.dest_lat),
          Number(parent.dest_lng),
          parent.route,
          parent.distance_m,
          parent.duration_s,
          target.toISOString(),
          parent.seats_total,
          parent.seats_available,
          Number(parent.fare_set),
          Number(parent.fare_cap),
          parent.community_id,
          parent.id,
          parent.notes,
        ],
      );
      created++;
    }
  }

  logger.info({ created }, 'recurring trips materialised');
  return created;
}

// ── Reset weekly counters (called by cron every Monday) ───────
export async function resetWeeklyCounters(): Promise<void> {
  const res = await query(
    `UPDATE users
     SET weekly_trips_used = 0,
         weekly_reset_at = date_trunc('week', NOW()) + INTERVAL '7 days'
     WHERE weekly_reset_at <= NOW()`,
  );
  logger.info({ updated: res.rowCount }, 'weekly trip counters reset');
}
