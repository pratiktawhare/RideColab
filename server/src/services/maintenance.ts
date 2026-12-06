// ─────────────────────────────────────────────────────────────
// Daily Storage Hygiene Service (Phase 14)
// Keeps Neon Postgres well below the 500 MB free-tier quota
// ─────────────────────────────────────────────────────────────
import { query } from '~/db/pool';
import { logger } from '~/utils/logger';

export interface CleanupSummary {
  live_locations_deleted: number;
  refresh_tokens_deleted: number;
  geocoding_cache_deleted: number;
  route_cache_deleted: number;
  ride_alerts_deleted: number;
  notifications_deleted: number;
  rides_needed_deleted: number;
  total_deleted: number;
  ran_at: string;
}

export async function runDailyStorageCleanup(): Promise<CleanupSummary> {
  const [
    liveRes,
    tokenRes,
    geoRes,
    routeRes,
    alertRes,
    notifRes,
    needRes,
  ] = await Promise.all([
    query(
      `DELETE FROM live_locations ll
       WHERE ll.recorded_at < NOW() - INTERVAL '2 hours'
          OR EXISTS (
            SELECT 1 FROM trips t
            WHERE t.id = ll.trip_id AND t.status IN ('completed', 'cancelled')
          )`,
    ),
    query(`DELETE FROM refresh_tokens WHERE expires_at < NOW() OR revoked = TRUE`),
    query(`DELETE FROM geocoding_cache WHERE expires_at < NOW()`),
    query(`DELETE FROM route_cache WHERE last_used_at < NOW() - INTERVAL '60 days'`),
    query(`DELETE FROM ride_alerts WHERE depart_to < NOW() - INTERVAL '2 days'`),
    query(`DELETE FROM user_notifications WHERE is_read = TRUE AND created_at < NOW() - INTERVAL '30 days'`),
    query(`DELETE FROM community_rides_needed WHERE depart_at < NOW() - INTERVAL '7 days'`),
  ]);

  const live_locations_deleted = liveRes.rowCount ?? 0;
  const refresh_tokens_deleted = tokenRes.rowCount ?? 0;
  const geocoding_cache_deleted = geoRes.rowCount ?? 0;
  const route_cache_deleted = routeRes.rowCount ?? 0;
  const ride_alerts_deleted = alertRes.rowCount ?? 0;
  const notifications_deleted = notifRes.rowCount ?? 0;
  const rides_needed_deleted = needRes.rowCount ?? 0;

  const summary: CleanupSummary = {
    live_locations_deleted,
    refresh_tokens_deleted,
    geocoding_cache_deleted,
    route_cache_deleted,
    ride_alerts_deleted,
    notifications_deleted,
    rides_needed_deleted,
    total_deleted:
      live_locations_deleted +
      refresh_tokens_deleted +
      geocoding_cache_deleted +
      route_cache_deleted +
      ride_alerts_deleted +
      notifications_deleted +
      rides_needed_deleted,
    ran_at: new Date().toISOString(),
  };

  logger.info(summary, 'Daily storage cleanup completed');
  return summary;
}
