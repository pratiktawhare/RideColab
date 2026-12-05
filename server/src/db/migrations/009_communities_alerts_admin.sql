-- ─────────────────────────────────────────────────────────────
-- Migration 009: Phase 11 — Communities, Ride Alerts, Inbox & Admin Ops
-- ─────────────────────────────────────────────────────────────

-- 1. Extend communities with approval lifecycle & metadata
ALTER TABLE communities
  ADD COLUMN IF NOT EXISTS status   TEXT NOT NULL DEFAULT 'approved'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'college',
  ADD COLUMN IF NOT EXISTS city     TEXT NOT NULL DEFAULT 'Pune';

CREATE INDEX IF NOT EXISTS idx_communities_status ON communities(status);

-- 2. Extend community_members with optional peer vouching
ALTER TABLE community_members
  ADD COLUMN IF NOT EXISTS is_verified_member BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS vouched_by         UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS vouched_at         TIMESTAMPTZ;

-- 3. Community feed posts & organizer announcements
CREATE TABLE IF NOT EXISTS community_posts (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  community_id UUID        NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  author_id    UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title        TEXT,
  body         TEXT        NOT NULL,
  is_pinned    BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_community_posts_comm ON community_posts(community_id, is_pinned DESC, created_at DESC);

-- 4. Structured "Rides Needed" requests within communities
CREATE TABLE IF NOT EXISTS community_rides_needed (
  id           UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  community_id UUID          NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  requester_id UUID          NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  origin_label TEXT          NOT NULL,
  origin_lat   NUMERIC(10,6) NOT NULL,
  origin_lng   NUMERIC(10,6) NOT NULL,
  dest_label   TEXT          NOT NULL,
  dest_lat     NUMERIC(10,6) NOT NULL,
  dest_lng     NUMERIC(10,6) NOT NULL,
  depart_at    TIMESTAMPTZ   NOT NULL,
  seats_needed INT           NOT NULL DEFAULT 1 CHECK (seats_needed BETWEEN 1 AND 6),
  notes        TEXT,
  status       TEXT          NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fulfilled', 'cancelled')),
  created_at   TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_comm_rides_needed_comm ON community_rides_needed(community_id, status, depart_at);

-- 5. Event-driven Ride Alerts (automated route watches)
CREATE TABLE IF NOT EXISTS ride_alerts (
  id                   UUID                  PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID                  NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  community_id         UUID                  REFERENCES communities(id) ON DELETE SET NULL,
  origin_label         TEXT                  NOT NULL,
  origin_lat           NUMERIC(10,6)         NOT NULL,
  origin_lng           NUMERIC(10,6)         NOT NULL,
  origin_point         GEOGRAPHY(POINT,4326) NOT NULL,
  dest_label           TEXT                  NOT NULL,
  dest_lat             NUMERIC(10,6)         NOT NULL,
  dest_lng             NUMERIC(10,6)         NOT NULL,
  dest_point           GEOGRAPHY(POINT,4326) NOT NULL,
  depart_from          TIMESTAMPTZ           NOT NULL,
  depart_to            TIMESTAMPTZ           NOT NULL,
  radius_m             INT                   NOT NULL DEFAULT 1500,
  seats_needed         INT                   NOT NULL DEFAULT 1,
  is_active            BOOLEAN               NOT NULL DEFAULT TRUE,
  last_matched_trip_id UUID                  REFERENCES trips(id) ON DELETE SET NULL,
  created_at           TIMESTAMPTZ           NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ride_alerts_user   ON ride_alerts(user_id, is_active);
CREATE INDEX IF NOT EXISTS idx_ride_alerts_origin ON ride_alerts USING GIST(origin_point);
CREATE INDEX IF NOT EXISTS idx_ride_alerts_dest   ON ride_alerts USING GIST(dest_point);

-- 6. Multi-row In-App Notification Inbox (separate from push_token table `notifications`)
CREATE TABLE IF NOT EXISTS user_notifications (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT        NOT NULL,
  title      TEXT        NOT NULL,
  body       TEXT        NOT NULL,
  data       JSONB,
  is_read    BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_user_notifications_inbox ON user_notifications(user_id, is_read, created_at DESC);

-- 7. Extend reports moderation statuses & audit metadata
ALTER TABLE reports
  ADD COLUMN IF NOT EXISTS resolution_note TEXT,
  ADD COLUMN IF NOT EXISTS resolved_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS resolved_at     TIMESTAMPTZ;

ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_status_check;
ALTER TABLE reports
  ADD CONSTRAINT reports_status_check
  CHECK (status IN ('pending', 'investigating', 'reviewed', 'resolved', 'dismissed'));

-- 8. Seed additional open Pune commuter communities safely
INSERT INTO communities (name, description, invite_code, status, category, city)
VALUES
  ('Hinjewadi IT Commuters', 'Daily carpool & bike-pool network for Hinjewadi Phase 1, 2 & 3 commuters', 'HINJEW', 'approved', 'workplace', 'Pune'),
  ('Kothrud & MIT Campus', 'Students and commuters traveling along Kothrud, Karve Road & Paud Road', 'KOTHRD', 'approved', 'college', 'Pune')
ON CONFLICT (invite_code) DO NOTHING;
