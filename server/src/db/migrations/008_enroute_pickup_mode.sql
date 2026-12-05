-- ─────────────────────────────────────────────────────────────
-- Migration 008: En-Route Live Pickup Mode (BlaBlaCar Pre-book vs Quick Ride Live)
-- ─────────────────────────────────────────────────────────────
ALTER TABLE trips
  ADD COLUMN IF NOT EXISTS allow_enroute_pickup BOOLEAN NOT NULL DEFAULT FALSE;
