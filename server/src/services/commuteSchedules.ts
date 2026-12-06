// ─────────────────────────────────────────────────────────────
// Commute Schedules service — daily routine presets + matching rides
// ─────────────────────────────────────────────────────────────
import { query } from '~/db/pool';

export interface CommuteScheduleRow {
  id: string;
  user_id: string;
  label: string;
  role: 'passenger' | 'rider';
  origin_label: string;
  origin_lat: number;
  origin_lng: number;
  dest_label: string;
  dest_lat: number;
  dest_lng: number;
  depart_time: string;
  days_of_week: number[];
  radius_m: number;
  is_active: boolean;
  created_at: string;
}

export interface ScheduleSuggestion {
  schedule_id: string;
  schedule_label: string;
  depart_time: string;
  origin_label: string;
  origin_lat: number;
  origin_lng: number;
  dest_label: string;
  dest_lat: number;
  dest_lng: number;
  matching_trips: Array<{
    trip_id: string;
    rider_name: string;
    rider_trust: number;
    origin_label: string;
    dest_label: string;
    depart_at: string;
    seats_available: number;
    fare_per_seat: number | null;
    fare_set: number | null;
  }>;
}

export async function listSchedules(userId: string): Promise<CommuteScheduleRow[]> {
  const res = await query<CommuteScheduleRow>(
    `SELECT id, user_id, label, role,
            origin_label, origin_lat::float8 AS origin_lat, origin_lng::float8 AS origin_lng,
            dest_label, dest_lat::float8 AS dest_lat, dest_lng::float8 AS dest_lng,
            depart_time, days_of_week, radius_m, is_active, created_at
     FROM commute_schedules
     WHERE user_id = $1
     ORDER BY depart_time ASC, created_at DESC`,
    [userId],
  );
  return res.rows;
}

export async function createSchedule(
  userId: string,
  input: {
    label: string;
    role: 'passenger' | 'rider';
    origin_label: string;
    origin_lat: number;
    origin_lng: number;
    dest_label: string;
    dest_lat: number;
    dest_lng: number;
    depart_time: string;
    days_of_week?: number[];
    radius_m?: number;
  },
): Promise<CommuteScheduleRow> {
  const days = input.days_of_week && input.days_of_week.length > 0 ? input.days_of_week : [1, 2, 3, 4, 5];
  const res = await query<CommuteScheduleRow>(
    `INSERT INTO commute_schedules (
       user_id, label, role,
       origin_label, origin_lat, origin_lng, origin_point,
       dest_label, dest_lat, dest_lng, dest_point,
       depart_time, days_of_week, radius_m
     ) VALUES (
       $1, $2, $3,
       $4, $5::float8, $6::float8, ST_SetSRID(ST_MakePoint($6::float8, $5::float8), 4326)::geography,
       $7, $8::float8, $9::float8, ST_SetSRID(ST_MakePoint($9::float8, $8::float8), 4326)::geography,
       $10, $11::int[], $12
     )
     RETURNING id, user_id, label, role,
               origin_label, origin_lat::float8 AS origin_lat, origin_lng::float8 AS origin_lng,
               dest_label, dest_lat::float8 AS dest_lat, dest_lng::float8 AS dest_lng,
               depart_time, days_of_week, radius_m, is_active, created_at`,
    [
      userId,
      input.label.trim(),
      input.role,
      input.origin_label.trim(),
      input.origin_lat,
      input.origin_lng,
      input.dest_label.trim(),
      input.dest_lat,
      input.dest_lng,
      input.depart_time,
      days,
      input.radius_m ?? 1500,
    ],
  );
  return res.rows[0]!;
}

export async function deleteSchedule(userId: string, scheduleId: string): Promise<boolean> {
  const res = await query(
    `DELETE FROM commute_schedules WHERE id = $1 AND user_id = $2 RETURNING id`,
    [scheduleId, userId],
  );
  return res.rows.length > 0;
}

/**
 * Find open trips that match any of the user's active commute schedules.
 * Checks weekday match in IST (or returns matching upcoming rides if today matches)
 * and evaluates PostGIS corridor + sub-route direction.
 */
export async function getScheduleSuggestions(userId: string): Promise<ScheduleSuggestion[]> {
  const schedules = await listSchedules(userId);
  const active = schedules.filter((s) => s.is_active);
  if (active.length === 0) return [];

  // IST day of week (0 = Sunday .. 6 = Saturday)
  const istNow = new Date(Date.now() + 330 * 60_000);
  const istDow = istNow.getUTCDay();

  const suggestions: ScheduleSuggestion[] = [];

  for (const s of active) {
    if (!s.days_of_week.includes(istDow)) continue;

    const matchRes = await query<{
      trip_id: string;
      rider_name: string;
      rider_trust: number;
      origin_label: string;
      dest_label: string;
      depart_at: string;
      seats_available: number;
      fare_per_seat: number | null;
      fare_set: number | null;
    }>(
      `WITH candidate AS (
         SELECT
           t.id AS trip_id,
           u.name AS rider_name,
           COALESCE(ts.score, 50)::int AS rider_trust,
           t.origin_label,
           t.dest_label,
           t.depart_at,
           t.seats_available,
           t.fare_per_seat::float8 AS fare_per_seat,
           t.fare_set::float8 AS fare_set,
           t.route,
           LEAST(0.999, GREATEST(0.0, ST_LineLocatePoint(t.route::geometry, $2::geometry))) AS p_frac
         FROM trips t
         JOIN users u ON u.id = t.rider_id
         LEFT JOIN trust_scores ts ON ts.user_id = u.id
         WHERE t.status = 'open'
           AND t.rider_id <> $1
           AND t.seats_available >= 1
           AND t.depart_at >= NOW()
           AND t.depart_at <= NOW() + INTERVAL '24 hours'
           AND t.route IS NOT NULL
           AND ST_DWithin(t.route, ST_SetSRID(ST_MakePoint($4::float8, $3::float8), 4326)::geography, $5)
       )
       SELECT trip_id, rider_name, rider_trust, origin_label, dest_label,
              depart_at, seats_available, fare_per_seat, fare_set
       FROM candidate
       WHERE ST_DWithin(
         ST_LineSubstring(route::geometry, p_frac, 1.0)::geography,
         ST_SetSRID(ST_MakePoint($7::float8, $6::float8), 4326)::geography,
         $5
       )
       ORDER BY depart_at ASC
       LIMIT 5`,
      [
        userId,
        `SRID=4326;POINT(${s.origin_lng} ${s.origin_lat})`,
        s.origin_lat,
        s.origin_lng,
        s.radius_m,
        s.dest_lat,
        s.dest_lng,
      ],
    );

    suggestions.push({
      schedule_id: s.id,
      schedule_label: s.label,
      depart_time: s.depart_time,
      origin_label: s.origin_label,
      origin_lat: s.origin_lat,
      origin_lng: s.origin_lng,
      dest_label: s.dest_label,
      dest_lat: s.dest_lat,
      dest_lng: s.dest_lng,
      matching_trips: matchRes.rows,
    });
  }

  return suggestions;
}
