// ─────────────────────────────────────────────────────────────
// Ride Alerts service — event-driven PostGIS supply matching
// ─────────────────────────────────────────────────────────────
import { query } from '~/db/pool';
import { createInAppNotification } from '~/services/notifications';
import { logger } from '~/utils/logger';

export interface RideAlertRow {
  id: string;
  user_id: string;
  community_id: string | null;
  origin_label: string;
  origin_lat: number;
  origin_lng: number;
  dest_label: string;
  dest_lat: number;
  dest_lng: number;
  depart_from: string;
  depart_to: string;
  radius_m: number;
  seats_needed: number;
  is_active: boolean;
  last_matched_trip_id: string | null;
  created_at: string;
}

export async function createRideAlert(
  userId: string,
  input: {
    community_id?: string | null;
    origin_label: string;
    origin_lat: number;
    origin_lng: number;
    dest_label: string;
    dest_lat: number;
    dest_lng: number;
    depart_from: string;
    depart_to: string;
    radius_m?: number;
    seats_needed?: number;
  },
): Promise<RideAlertRow> {
  const res = await query<RideAlertRow>(
    `INSERT INTO ride_alerts (
       user_id, community_id,
       origin_label, origin_lat, origin_lng, origin_point,
       dest_label, dest_lat, dest_lng, dest_point,
       depart_from, depart_to, radius_m, seats_needed
     ) VALUES (
       $1, $2,
       $3, $4::float8, $5::float8, ST_SetSRID(ST_MakePoint($5::float8, $4::float8), 4326)::geography,
       $6, $7::float8, $8::float8, ST_SetSRID(ST_MakePoint($8::float8, $7::float8), 4326)::geography,
       $9, $10, $11, $12
     )
     RETURNING id, user_id, community_id, origin_label, origin_lat, origin_lng,
               dest_label, dest_lat, dest_lng, depart_from, depart_to,
               radius_m, seats_needed, is_active, last_matched_trip_id, created_at`,
    [
      userId,
      input.community_id ?? null,
      input.origin_label,
      input.origin_lat,
      input.origin_lng,
      input.dest_label,
      input.dest_lat,
      input.dest_lng,
      input.depart_from,
      input.depart_to,
      input.radius_m ?? 1500,
      input.seats_needed ?? 1,
    ],
  );
  return res.rows[0]!;
}

export async function getMyRideAlerts(userId: string): Promise<RideAlertRow[]> {
  const res = await query<RideAlertRow>(
    `SELECT id, user_id, community_id, origin_label, origin_lat, origin_lng,
            dest_label, dest_lat, dest_lng, depart_from, depart_to,
            radius_m, seats_needed, is_active, last_matched_trip_id, created_at
     FROM ride_alerts
     WHERE user_id = $1 AND is_active = TRUE AND depart_to >= NOW() - INTERVAL '2 hours'
     ORDER BY created_at DESC
     LIMIT 25`,
    [userId],
  );
  return res.rows;
}

export async function deleteRideAlert(userId: string, alertId: string): Promise<boolean> {
  const res = await query(
    `DELETE FROM ride_alerts WHERE id = $1 AND user_id = $2 RETURNING id`,
    [alertId, userId],
  );
  return res.rows.length > 0;
}

/**
 * Evaluate active Ride Alerts whenever a new trip is published (`POST /trips`).
 * Uses PostGIS corridor & sub-route tail matching (handles loop stopovers too).
 */
export async function matchRideAlertsForTrip(tripId: string): Promise<number> {
  try {
    const res = await query<{
      alert_id: string;
      user_id: string;
      origin_label: string;
      dest_label: string;
      trip_origin: string;
      trip_dest: string;
      depart_at: string;
    }>(
      `WITH target_trip AS (
         SELECT id, rider_id, route, seats_available, depart_at, community_id, origin_label, dest_label
         FROM trips
         WHERE id = $1 AND status = 'open' AND route IS NOT NULL
       ),
       matched AS (
         SELECT
           ra.id AS alert_id,
           ra.user_id,
           ra.origin_label,
           ra.dest_label,
           t.origin_label AS trip_origin,
           t.dest_label AS trip_dest,
           t.depart_at,
           LEAST(0.999, GREATEST(0.0, ST_LineLocatePoint(t.route::geometry, ra.origin_point::geometry))) AS p_frac
         FROM ride_alerts ra
         JOIN target_trip t ON TRUE
         WHERE ra.is_active = TRUE
           AND ra.user_id <> t.rider_id
           AND ra.seats_needed <= t.seats_available
           AND t.depart_at BETWEEN ra.depart_from AND ra.depart_to
           AND (ra.community_id IS NULL OR ra.community_id = t.community_id)
           AND ST_DWithin(t.route, ra.origin_point, ra.radius_m)
       )
       SELECT m.*
       FROM matched m
       JOIN target_trip t ON TRUE
       WHERE ST_DWithin(
         ST_LineSubstring(t.route::geometry, m.p_frac, 1.0)::geography,
         (SELECT dest_point FROM ride_alerts WHERE id = m.alert_id),
         (SELECT radius_m FROM ride_alerts WHERE id = m.alert_id)
       )`,
      [tripId],
    );

    for (const row of res.rows) {
      await query(
        `UPDATE ride_alerts SET last_matched_trip_id = $1 WHERE id = $2`,
        [tripId, row.alert_id],
      );

      const timeStr = new Date(row.depart_at).toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
      });

      await createInAppNotification(
        row.user_id,
        'ride_alert_match',
        '🔔 Ride Alert Match Found!',
        `${row.trip_origin} → ${row.trip_dest} departing at ${timeStr} matches your alert (${row.origin_label} → ${row.dest_label}).`,
        {
          screen: 'search-rides',
          tripId,
          alertId: row.alert_id,
          pickup_label: row.origin_label,
          dest_label: row.dest_label,
        },
      );
    }

    if (res.rows.length > 0) {
      logger.info({ tripId, matchedAlerts: res.rows.length }, 'Ride alerts triggered for new trip');
    }
    return res.rows.length;
  } catch (err) {
    logger.warn({ err, tripId }, 'Failed to evaluate ride alerts for trip');
    return 0;
  }
}
