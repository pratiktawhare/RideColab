-- RideColab Consolidated PostgreSQL + PostGIS Schema (Migrations 001-012)
-- Generated from server/src/db/migrations/*.sql

-- ============================================================================
-- Source: 001_initial_schema.sql
-- ============================================================================
-- ============================================================
-- Migration 001 — Full RideColab schema
-- Run via: npx ts-node server/src/db/migrate.ts
-- ============================================================

-- PostGIS
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ─── updated_at trigger function ────────────────────────────
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ─── app_config ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS app_config (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  description TEXT,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─── users ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  email               TEXT        UNIQUE NOT NULL,
  password_hash       TEXT        NOT NULL,
  name                TEXT        NOT NULL,
  gender              TEXT        CHECK (gender IN ('male','female','other','prefer_not_to_say')),
  upi_id              TEXT,
  language            TEXT        NOT NULL DEFAULT 'en' CHECK (language IN ('en','hi','mr')),
  mode                TEXT        NOT NULL DEFAULT 'passenger' CHECK (mode IN ('rider','passenger')),
  role                TEXT        NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  consent_given_at    TIMESTAMPTZ,
  weekly_trips_used   INT         NOT NULL DEFAULT 0,
  weekly_reset_at     TIMESTAMPTZ NOT NULL DEFAULT date_trunc('week', NOW()) + INTERVAL '7 days',
  is_active           BOOLEAN     NOT NULL DEFAULT TRUE,
  is_anonymised       BOOLEAN     NOT NULL DEFAULT FALSE,
  google_id           TEXT        UNIQUE,
  refresh_token_hash  TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_mode  ON users(mode);

CREATE OR REPLACE TRIGGER trg_users_updated_at
BEFORE UPDATE ON users
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ─── trust_scores ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS trust_scores (
  user_id     UUID        PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  score       NUMERIC(5,2) NOT NULL DEFAULT 10,
  total_trips INT         NOT NULL DEFAULT 0,
  no_shows    INT         NOT NULL DEFAULT 0,
  late_cancels INT        NOT NULL DEFAULT 0,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE TRIGGER trg_trust_scores_updated_at
BEFORE UPDATE ON trust_scores
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ─── emergency_contacts ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS emergency_contacts (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT        NOT NULL,
  phone       TEXT        NOT NULL,
  relation    TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_emergency_contacts_user ON emergency_contacts(user_id);

-- ─── user_declarations ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS user_declarations (
  user_id            UUID        PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  has_valid_licence  BOOLEAN     NOT NULL DEFAULT FALSE,
  has_insurance      BOOLEAN     NOT NULL DEFAULT FALSE,
  declared_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─── refresh_tokens ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT        NOT NULL UNIQUE,
  expires_at  TIMESTAMPTZ NOT NULL,
  revoked     BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_hash ON refresh_tokens(token_hash);

-- ─── vehicle_catalog ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS vehicle_catalog (
  id              UUID    PRIMARY KEY DEFAULT gen_random_uuid(),
  type            TEXT    NOT NULL CHECK (type IN ('car','bike','auto','ev')),
  make            TEXT    NOT NULL,
  model           TEXT    NOT NULL,
  variant         TEXT,
  fuel_type       TEXT    NOT NULL CHECK (fuel_type IN ('petrol','diesel','cng','electric')),
  claimed_kmpl    NUMERIC(6,2),   -- km/L for ICE, km/kWh for EV
  kwh_per_100km   NUMERIC(6,2),   -- EV only
  seats           INT     NOT NULL DEFAULT 4,
  source          TEXT    NOT NULL DEFAULT 'ARAI',  -- data source note
  is_active       BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS idx_vehicle_catalog_type_make ON vehicle_catalog(type, make);

-- ─── vehicles ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS vehicles (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  catalog_id      UUID        NOT NULL REFERENCES vehicle_catalog(id),
  plate_number    TEXT        NOT NULL,
  is_active       BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_vehicles_user ON vehicles(user_id);

-- ─── fuel_prices ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS fuel_prices (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  fuel_type   TEXT        UNIQUE NOT NULL CHECK (fuel_type IN ('petrol','diesel','cng','electric')),
  price_per_unit NUMERIC(8,2) NOT NULL,   -- ₹/L or ₹/kWh
  unit        TEXT        NOT NULL,        -- 'litre' or 'kWh'
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE TRIGGER trg_fuel_prices_updated_at
BEFORE UPDATE ON fuel_prices
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ─── landmarks ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS landmarks (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT        NOT NULL,
  name_hi     TEXT,
  name_mr     TEXT,
  category    TEXT        NOT NULL DEFAULT 'general',
  location    GEOGRAPHY(POINT,4326) NOT NULL,
  city        TEXT        NOT NULL DEFAULT 'Pune'
);
CREATE INDEX IF NOT EXISTS idx_landmarks_location ON landmarks USING GIST(location);
CREATE INDEX IF NOT EXISTS idx_landmarks_name ON landmarks(name);

-- ─── route_cache ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS route_cache (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  origin_lat      NUMERIC(10,6) NOT NULL,
  origin_lng      NUMERIC(10,6) NOT NULL,
  dest_lat        NUMERIC(10,6) NOT NULL,
  dest_lng        NUMERIC(10,6) NOT NULL,
  distance_m      INT         NOT NULL,
  duration_s      INT         NOT NULL,
  route           GEOGRAPHY(LINESTRING,4326) NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (origin_lat, origin_lng, dest_lat, dest_lng)
);
CREATE INDEX IF NOT EXISTS idx_route_cache_coords ON route_cache(origin_lat, origin_lng, dest_lat, dest_lng);

-- ─── communities ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS communities (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT        NOT NULL,
  description     TEXT,
  invite_code     TEXT        UNIQUE NOT NULL,
  created_by      UUID        REFERENCES users(id) ON DELETE SET NULL,
  is_active       BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_communities_invite_code ON communities(invite_code);

CREATE OR REPLACE TRIGGER trg_communities_updated_at
BEFORE UPDATE ON communities
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ─── community_members ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS community_members (
  community_id    UUID        NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role            TEXT        NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member')),
  joined_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (community_id, user_id)
);

-- ─── trips ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS trips (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  rider_id        UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vehicle_id      UUID        REFERENCES vehicles(id) ON DELETE SET NULL,
  origin_label    TEXT        NOT NULL,
  origin_lat      NUMERIC(10,6) NOT NULL,
  origin_lng      NUMERIC(10,6) NOT NULL,
  dest_label      TEXT        NOT NULL,
  dest_lat        NUMERIC(10,6) NOT NULL,
  dest_lng        NUMERIC(10,6) NOT NULL,
  route           GEOGRAPHY(LINESTRING,4326),
  distance_m      INT,
  duration_s      INT,
  depart_at       TIMESTAMPTZ NOT NULL,
  seats_total     INT         NOT NULL DEFAULT 1,
  seats_available INT         NOT NULL DEFAULT 1,
  fare_set        NUMERIC(8,2) NOT NULL,    -- total trip cost set by rider
  fare_cap        NUMERIC(8,2) NOT NULL,    -- server-enforced max
  status          TEXT        NOT NULL DEFAULT 'open' CHECK (status IN ('open','full','in_progress','completed','cancelled')),
  community_id    UUID        REFERENCES communities(id) ON DELETE SET NULL,
  is_recurring    BOOLEAN     NOT NULL DEFAULT FALSE,
  rrule           TEXT,                     -- iCal RRULE string
  parent_trip_id  UUID        REFERENCES trips(id) ON DELETE CASCADE,
  notes           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_trips_rider         ON trips(rider_id);
CREATE INDEX IF NOT EXISTS idx_trips_depart_at     ON trips(depart_at);
CREATE INDEX IF NOT EXISTS idx_trips_status        ON trips(status);
CREATE INDEX IF NOT EXISTS idx_trips_origin        ON trips USING GIST(
  ST_SetSRID(ST_MakePoint(origin_lng, origin_lat), 4326)
);

CREATE OR REPLACE TRIGGER trg_trips_updated_at
BEFORE UPDATE ON trips
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ─── bookings ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS bookings (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id         UUID        NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  passenger_id    UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pickup_label    TEXT        NOT NULL,
  pickup_lat      NUMERIC(10,6) NOT NULL,
  pickup_lng      NUMERIC(10,6) NOT NULL,
  dropoff_label   TEXT        NOT NULL,
  dropoff_lat     NUMERIC(10,6) NOT NULL,
  dropoff_lng     NUMERIC(10,6) NOT NULL,
  fare_share      NUMERIC(8,2) NOT NULL,   -- passenger's share
  status          TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','in_progress','completed','cancelled','no_show')),
  chat_key_iv     TEXT,                    -- AES-256-GCM IV for per-booking chat key
  payment_ref     TEXT,                    -- UPI transaction ref (self-reported)
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (trip_id, passenger_id)
);
CREATE INDEX IF NOT EXISTS idx_bookings_trip      ON bookings(trip_id);
CREATE INDEX IF NOT EXISTS idx_bookings_passenger ON bookings(passenger_id);
CREATE INDEX IF NOT EXISTS idx_bookings_status    ON bookings(status);

CREATE OR REPLACE TRIGGER trg_bookings_updated_at
BEFORE UPDATE ON bookings
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ─── live_locations ──────────────────────────────────────────
-- Hot state in Redis, flushed here every 30s, deleted post-trip
CREATE TABLE IF NOT EXISTS live_locations (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id     UUID        NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  location    GEOGRAPHY(POINT,4326) NOT NULL,
  bearing     NUMERIC(5,2),
  speed_kmh   NUMERIC(6,2),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_live_locations_trip ON live_locations(trip_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_live_locations_user ON live_locations(user_id);

-- ─── messages ────────────────────────────────────────────────
-- AES-256-GCM encrypted; key derived per booking via HKDF
CREATE TABLE IF NOT EXISTS messages (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id      UUID        NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  sender_id       UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body_encrypted  TEXT        NOT NULL,   -- base64 ciphertext
  iv              TEXT        NOT NULL,   -- base64 IV
  sent_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_messages_booking ON messages(booking_id, sent_at);

-- ─── reviews ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS reviews (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id      UUID        NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  reviewer_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reviewee_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating          INT         NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment         TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (booking_id, reviewer_id)
);
CREATE INDEX IF NOT EXISTS idx_reviews_reviewee ON reviews(reviewee_id);

-- ─── notifications ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS notifications (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type            TEXT        NOT NULL,
  title           TEXT        NOT NULL,
  body            TEXT        NOT NULL,
  data            JSONB,
  is_read         BOOLEAN     NOT NULL DEFAULT FALSE,
  sent_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, sent_at DESC);

-- ─── sos_alerts ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sos_alerts (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  trip_id         UUID        REFERENCES trips(id) ON DELETE SET NULL,
  location        GEOGRAPHY(POINT,4326),
  resolved        BOOLEAN     NOT NULL DEFAULT FALSE,
  resolved_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─── geocoding_cache ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS geocoding_cache (
  query_hash      TEXT        PRIMARY KEY,
  query_text      TEXT        NOT NULL,
  results         JSONB       NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at      TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '24 hours'
);

-- ─── admin_audit_log ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS admin_audit_log (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id        UUID        REFERENCES users(id) ON DELETE SET NULL,
  action          TEXT        NOT NULL,
  target_table    TEXT,
  target_id       TEXT,
  old_value       JSONB,
  new_value       JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- Source: 002_phase7_women_only.sql
-- ============================================================================
-- Migration 002 — Phase 7: add is_women_only column to trips
ALTER TABLE trips ADD COLUMN IF NOT EXISTS is_women_only BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_trips_women_only ON trips(is_women_only) WHERE is_women_only = TRUE;


-- ============================================================================
-- Source: 003_phase8_bookings.sql
-- ============================================================================
-- Phase 8: Booking Flow
-- Adds booking state machine, ride codes, encrypted messages,
-- cancellation streak tracking

-- ── Extend bookings table ─────────────────────────────────────
-- bookings already has: id, trip_id, passenger_id, pickup_label/lat/lng,
-- dropoff_label/lat/lng, fare_share, status, chat_key_iv, payment_ref,
-- created_at, updated_at

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS ride_code      TEXT,
  ADD COLUMN IF NOT EXISTS seats_booked   INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS started_at     TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS completed_at   TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_at   TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancel_reason  TEXT,
  ADD COLUMN IF NOT EXISTS cancelled_by   UUID REFERENCES users(id) ON DELETE SET NULL;

-- Ensure status column has the right values
ALTER TABLE bookings
  DROP CONSTRAINT IF EXISTS bookings_status_check;

ALTER TABLE bookings
  ADD CONSTRAINT bookings_status_check
  CHECK (status IN ('pending','accepted','started','completed','declined','cancelled'));

-- ── messages table already has body_encrypted, iv, sender_id ──
-- Just add index for chat history queries
CREATE INDEX IF NOT EXISTS idx_messages_booking_created
  ON messages(booking_id, sent_at);

-- ── Cancellation streak tracking ─────────────────────────────
CREATE TABLE IF NOT EXISTS cancellation_events (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  booking_id   UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  cancelled_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cancel_events_user_time
  ON cancellation_events(user_id, cancelled_at);

-- ── can_post_trips flag on users ──────────────────────────────
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS can_post_trips BOOLEAN NOT NULL DEFAULT TRUE;

-- ── Add push token to notifications table ────────────────────
ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS push_token TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Unique constraint so we can upsert push tokens
ALTER TABLE notifications
  DROP CONSTRAINT IF EXISTS notifications_user_id_key;

ALTER TABLE notifications
  ADD CONSTRAINT notifications_user_id_key UNIQUE (user_id);

-- ── Add indexes for common booking queries ────────────────────
CREATE INDEX IF NOT EXISTS idx_bookings_passenger
  ON bookings(passenger_id, status);

CREATE INDEX IF NOT EXISTS idx_bookings_trip_status
  ON bookings(trip_id, status);

-- ============================================================================
-- Source: 004_phase9_live_safety.sql
-- ============================================================================
-- Phase 9: Live Ride & Safety
-- Adds share_token to trips, helmet/safe-arrival to bookings, ride_events table

-- ── share_token on trips ───────────────────────────────────────
ALTER TABLE trips
  ADD COLUMN IF NOT EXISTS share_token TEXT UNIQUE;

CREATE INDEX IF NOT EXISTS idx_trips_share_token ON trips(share_token);

-- ── Safety columns on bookings ────────────────────────────────
ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS helmet_checked_at   TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS safe_arrival_at     TIMESTAMPTZ;

-- ── ride_events table (audit trail for safety events) ─────────
CREATE TABLE IF NOT EXISTS ride_events (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id     UUID        REFERENCES trips(id) ON DELETE CASCADE,
  booking_id  UUID        REFERENCES bookings(id) ON DELETE CASCADE,
  user_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_type  TEXT        NOT NULL,  -- 'sos', 'helmet_check', 'safe_arrival', 'deviation_alert', 'long_stop'
  data        JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ride_events_trip    ON ride_events(trip_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ride_events_booking ON ride_events(booking_id);
CREATE INDEX IF NOT EXISTS idx_ride_events_user    ON ride_events(user_id);
CREATE INDEX IF NOT EXISTS idx_ride_events_type    ON ride_events(event_type);

-- ── live_locations index (ensure exists) ──────────────────────
CREATE INDEX IF NOT EXISTS idx_live_locations_trip
  ON live_locations(trip_id, recorded_at DESC);


-- ============================================================================
-- Source: 005_phase10_ratings_trust.sql
-- ============================================================================
-- ─────────────────────────────────────────────────────────────
-- Migration 005: Phase 10 — Payments, Ratings & Trust
-- ─────────────────────────────────────────────────────────────

-- ─── reviews — add tags column ────────────────────────────────
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';

-- ─── trust_scores — add formula columns ───────────────────────
ALTER TABLE trust_scores ADD COLUMN IF NOT EXISTS avg_rating          NUMERIC(3,2)  NOT NULL DEFAULT 0;
ALTER TABLE trust_scores ADD COLUMN IF NOT EXISTS total_ratings       INT           NOT NULL DEFAULT 0;
ALTER TABLE trust_scores ADD COLUMN IF NOT EXISTS cancellation_rate   NUMERIC(5,4)  NOT NULL DEFAULT 0;
ALTER TABLE trust_scores ADD COLUMN IF NOT EXISTS community_member    BOOLEAN       NOT NULL DEFAULT FALSE;
ALTER TABLE trust_scores ADD COLUMN IF NOT EXISTS profile_complete    BOOLEAN       NOT NULL DEFAULT FALSE;

-- ─── bookings — add payment confirmation ──────────────────────
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_confirmed    BOOLEAN     NOT NULL DEFAULT FALSE;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_confirmed_at TIMESTAMPTZ;

-- ─── blocked_users ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS blocked_users (
  blocker_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX IF NOT EXISTS idx_blocked_users_blocker ON blocked_users(blocker_id);
CREATE INDEX IF NOT EXISTS idx_blocked_users_blocked ON blocked_users(blocked_id);

-- ─── reports ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS reports (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id  UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reported_id  UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  booking_id   UUID        REFERENCES bookings(id) ON DELETE SET NULL,
  reason       TEXT        NOT NULL,
  details      TEXT,
  status       TEXT        NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'reviewed', 'dismissed')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (reporter_id <> reported_id)
);
CREATE INDEX IF NOT EXISTS idx_reports_reported ON reports(reported_id);
CREATE INDEX IF NOT EXISTS idx_reports_status   ON reports(status);
CREATE INDEX IF NOT EXISTS idx_reports_reporter ON reports(reporter_id);

-- ─── app_config defaults for Phase 10 ────────────────────────
INSERT INTO app_config (key, value, description) VALUES
  ('payment.demo_mode',       'false',  'If true, show simulated payment screen instead of UPI intent')
ON CONFLICT (key) DO NOTHING;

INSERT INTO app_config (key, value, description) VALUES
  ('trust.recalc_on_rating',  'true',   'Recalculate trust score immediately after a rating is submitted')
ON CONFLICT (key) DO NOTHING;


-- ============================================================================
-- Source: 006_ride_polishing.sql
-- ============================================================================
-- ─────────────────────────────────────────────────────────────
-- Migration 006: Ride Polishing (Stopovers, OTP, Sub-Routes)
-- ─────────────────────────────────────────────────────────────

-- 1. Trips table: Add stopovers waypoints & corridor preferences
ALTER TABLE trips
ADD COLUMN IF NOT EXISTS stopovers JSONB DEFAULT '[]'::jsonb,
ADD COLUMN IF NOT EXISTS corridor_radius_m INT DEFAULT 1500;

COMMENT ON COLUMN trips.stopovers IS 'Array of intermediate waypoints: [{"order":1, "label":"Warje Flyover", "lat":18.4795, "lng":73.7998, "est_offset_mins":15}]';

-- 2. Bookings table: Add boarding OTP, walking distance, and sub-leg metrics
ALTER TABLE bookings
ADD COLUMN IF NOT EXISTS boarding_otp VARCHAR(4),
ADD COLUMN IF NOT EXISTS boarded_at TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS pickup_landmark TEXT,
ADD COLUMN IF NOT EXISTS dropoff_landmark TEXT,
ADD COLUMN IF NOT EXISTS walking_distance_m INT DEFAULT 0,
ADD COLUMN IF NOT EXISTS sub_leg_distance_km NUMERIC(6, 2);

-- 3. Trigger: Auto-generate 4-digit OTP upon booking creation if not supplied
CREATE OR REPLACE FUNCTION generate_booking_otp()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.boarding_otp IS NULL THEN
    NEW.boarding_otp := LPAD(FLOOR(RANDOM() * 10000)::TEXT, 4, '0');
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_booking_otp ON bookings;
CREATE TRIGGER trg_booking_otp
BEFORE INSERT ON bookings
FOR EACH ROW EXECUTE FUNCTION generate_booking_otp();

-- 4. Spatial index on landmarks for rapid stopover auto-detection
CREATE INDEX IF NOT EXISTS idx_landmarks_location_gist ON landmarks USING GIST (location);

-- ============================================================================
-- Source: 007_blablacar_flow.sql
-- ============================================================================
-- ─────────────────────────────────────────────────────────────
-- Migration 007: BlaBlaCar Parity (Pricing, Comfort, Prefs, Cash-Only, Lifecycle)
-- ─────────────────────────────────────────────────────────────

-- 1. Extend trips table with BlaBlaCar publish options & per-seat pricing
ALTER TABLE trips
  ADD COLUMN IF NOT EXISTS instant_book          BOOLEAN       NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS max_two_in_back       BOOLEAN       NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS prefs                 JSONB         NOT NULL DEFAULT '{"chat":"friendly","smoking":false,"pets":false,"music":true,"luggage":"medium","spare_helmet":false}'::jsonb,
  ADD COLUMN IF NOT EXISTS fare_per_seat         NUMERIC(8,2),
  ADD COLUMN IF NOT EXISTS fare_recommended_low  NUMERIC(8,2),
  ADD COLUMN IF NOT EXISTS fare_recommended_high NUMERIC(8,2),
  ADD COLUMN IF NOT EXISTS return_trip_id        UUID          REFERENCES trips(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS started_at            TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS completed_at          TIMESTAMPTZ;

-- 2. Extend bookings with optional cash settlement acknowledgement
ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS cash_acknowledged_at  TIMESTAMPTZ;

-- 3. Update app_config with realistic urban Pune cost-sharing defaults
INSERT INTO app_config (key, value, description)
VALUES
  ('fare.real_world_factor', '0.68', 'Urban traffic & AC mileage multiplier applied to ARAI fuel figure'),
  ('fare.ev_real_world_factor', '0.78', 'Urban traffic & AC multiplier for EV range/consumption'),
  ('fare.car_maintenance_per_km', '2.50', 'Wear-and-tear / tyres / maintenance cost-sharing allowance (INR/km)'),
  ('fare.bike_maintenance_per_km', '1.20', 'Two-wheeler maintenance cost-sharing allowance (INR/km)'),
  ('fare.green_zone_min_ratio', '0.50', 'Lower bound of Green optimal booking range relative to per-seat cap'),
  ('fare.green_zone_max_ratio', '0.80', 'Upper bound of Green optimal booking range relative to per-seat cap')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, description = EXCLUDED.description;

-- ============================================================================
-- Source: 008_enroute_pickup_mode.sql
-- ============================================================================
-- ─────────────────────────────────────────────────────────────
-- Migration 008: En-Route Live Pickup Mode (BlaBlaCar Pre-book vs Quick Ride Live)
-- ─────────────────────────────────────────────────────────────
ALTER TABLE trips
  ADD COLUMN IF NOT EXISTS allow_enroute_pickup BOOLEAN NOT NULL DEFAULT FALSE;

-- ============================================================================
-- Source: 009_communities_alerts_admin.sql
-- ============================================================================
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

-- ============================================================================
-- Source: 010_phase12_commuter_pack.sql
-- ============================================================================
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

-- ============================================================================
-- Source: 011_vehicles_upgrade.sql
-- ============================================================================
-- Phase 12 Enhancement — Real-world Vehicle Registration & Popular Catalog Expansion

ALTER TABLE vehicle_catalog
  ADD COLUMN IF NOT EXISTS is_custom BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE vehicles
  ADD COLUMN IF NOT EXISTS color TEXT DEFAULT 'White',
  ADD COLUMN IF NOT EXISTS seats_offered INT,
  ADD COLUMN IF NOT EXISTS is_private_plate BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'unverified'
    CHECK (verification_status IN ('unverified', 'pending', 'verified'));

-- Expand popular Pune/India models (skip if already present)
WITH additions(type, make, model, variant, fuel_type, claimed_kmpl, kwh_per_100km, seats) AS (
  VALUES
    ('car', 'Tata', 'Punch', 'Pure Petrol', 'petrol', 18.80::numeric, NULL::numeric, 4),
    ('car', 'Tata', 'Tiago', 'XT Petrol', 'petrol', 19.00, NULL, 4),
    ('car', 'Maruti Suzuki', 'Fronx', 'Delta Petrol', 'petrol', 21.80, NULL, 4),
    ('car', 'Maruti Suzuki', 'Grand Vitara', 'CNG', 'cng', 26.60, NULL, 4),
    ('car', 'Hyundai', 'Exter', 'SX Petrol', 'petrol', 19.40, NULL, 4),
    ('car', 'Mahindra', 'XUV 3XO', 'MX Petrol', 'petrol', 18.80, NULL, 4),
    ('car', 'Mahindra', 'XUV700', 'AX5 Diesel', 'diesel', 16.50, NULL, 6),
    ('car', 'Toyota', 'Urban Cruiser Hyryder', 'CNG', 'cng', 26.60, NULL, 4),
    ('car', 'Kia', 'Seltos', 'HTK Petrol', 'petrol', 17.00, NULL, 4),
    ('ev', 'Tata', 'Punch.ev', 'Long Range', 'electric', 8.00, 12.50, 4),
    ('ev', 'Tata', 'Curvv.ev', '55 kWh', 'electric', 7.50, 13.30, 4),
    ('ev', 'MG', 'Windsor EV', '38 kWh', 'electric', 7.60, 13.10, 4),
    ('bike', 'Honda', 'Shine 125', 'Standard', 'petrol', 55.00, NULL, 1),
    ('bike', 'Bajaj', 'Pulsar 150', 'DTS-i', 'petrol', 47.00, NULL, 1),
    ('bike', 'Royal Enfield', 'Classic 350', 'Signals', 'petrol', 35.00, NULL, 1),
    ('bike', 'Yamaha', 'FZ-S FI', 'V3', 'petrol', 45.00, NULL, 1),
    ('bike', 'TVS', 'Jupiter', '125cc Scooter', 'petrol', 50.00, NULL, 1),
    ('bike', 'Suzuki', 'Access 125', 'Standard', 'petrol', 48.00, NULL, 1),
    ('ev', 'Ola', 'S1 Pro', 'Gen 2', 'electric', 30.00, 3.30, 1),
    ('ev', 'TVS', 'iQube', 'Standard', 'electric', 31.00, 3.20, 1),
    ('ev', 'Bajaj', 'Chetak', 'Urbane', 'electric', 29.00, 3.40, 1),
    ('ev', 'Ather', 'Rizta', 'Z 3.7 kWh', 'electric', 29.00, 3.40, 1)
)
INSERT INTO vehicle_catalog (type, make, model, variant, fuel_type, claimed_kmpl, kwh_per_100km, seats, source, is_custom)
SELECT a.type, a.make, a.model, a.variant, a.fuel_type, a.claimed_kmpl, a.kwh_per_100km, a.seats, 'ARAI / OEM Reference', FALSE
FROM additions a
WHERE NOT EXISTS (
  SELECT 1 FROM vehicle_catalog vc
  WHERE LOWER(vc.make) = LOWER(a.make)
    AND LOWER(vc.model) = LOWER(a.model)
    AND COALESCE(LOWER(vc.variant), '') = COALESCE(LOWER(a.variant), '')
);

-- ============================================================================
-- Source: 012_phase14_hardening.sql
-- ============================================================================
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

