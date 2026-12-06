-- Phase 12 — Saved Places, Smart Commute Schedules, Carpool Pools & Eco Badges

CREATE TABLE IF NOT EXISTS user_saved_places (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label         TEXT NOT NULL,
  place_type    TEXT NOT NULL DEFAULT 'custom' CHECK (place_type IN ('home', 'work', 'college', 'transit', 'custom')),
  address_label TEXT NOT NULL,
  lat           DECIMAL(9,6) NOT NULL,
  lng           DECIMAL(9,6) NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_saved_places_user ON user_saved_places (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS commute_schedules (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label         TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'passenger' CHECK (role IN ('passenger', 'rider')),
  origin_label  TEXT NOT NULL,
  origin_lat    DECIMAL(9,6) NOT NULL,
  origin_lng    DECIMAL(9,6) NOT NULL,
  origin_point  GEOGRAPHY(POINT, 4326) NOT NULL,
  dest_label    TEXT NOT NULL,
  dest_lat      DECIMAL(9,6) NOT NULL,
  dest_lng      DECIMAL(9,6) NOT NULL,
  dest_point    GEOGRAPHY(POINT, 4326) NOT NULL,
  depart_time   TEXT NOT NULL,
  days_of_week  INT[] NOT NULL DEFAULT '{1,2,3,4,5}',
  radius_m      INT NOT NULL DEFAULT 1500,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_commute_schedules_user ON commute_schedules (user_id, is_active);

CREATE TABLE IF NOT EXISTS carpool_pools (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL,
  description   TEXT,
  invite_code   TEXT UNIQUE NOT NULL,
  created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS carpool_pool_members (
  pool_id       UUID NOT NULL REFERENCES carpool_pools(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role          TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  joined_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (pool_id, user_id)
);

CREATE TABLE IF NOT EXISTS pool_turn_logs (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id            UUID NOT NULL REFERENCES carpool_pools(id) ON DELETE CASCADE,
  driver_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  trip_date          DATE NOT NULL DEFAULT CURRENT_DATE,
  notes              TEXT,
  settled_in_person  BOOLEAN NOT NULL DEFAULT TRUE,
  logged_by          UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_pool_turn_logs_pool ON pool_turn_logs (pool_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_badges (
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  badge_key   TEXT NOT NULL,
  earned_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, badge_key)
);
