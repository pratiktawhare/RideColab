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
