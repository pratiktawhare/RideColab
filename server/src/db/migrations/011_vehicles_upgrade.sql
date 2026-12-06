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
