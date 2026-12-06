-- Phase 14 — Storage Optimization, Live Location Uniqueness & DPDP Hardening

-- 1. Purge stale/completed live_locations & deduplicate before adding unique constraint
DELETE FROM live_locations ll
USING trips t
WHERE ll.trip_id = t.id
  AND (t.status IN ('completed', 'cancelled') OR ll.recorded_at < NOW() - INTERVAL '2 hours');

DELETE FROM live_locations a
USING live_locations b
WHERE a.trip_id = b.trip_id
  AND a.user_id = b.user_id
  AND (a.recorded_at < b.recorded_at OR (a.recorded_at = b.recorded_at AND a.id < b.id));

CREATE UNIQUE INDEX IF NOT EXISTS uq_live_locations_trip_user
  ON live_locations (trip_id, user_id);

-- 2. Track LRU usage on route_cache for periodic pruning
ALTER TABLE route_cache
  ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- 3. Track DPDP consent policy version on users
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS consent_version TEXT DEFAULT '2026-07-15';
