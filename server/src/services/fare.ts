// ─────────────────────────────────────────────────────────────
// Fare Service — BlaBlaCar-style cost-sharing & range engine
//
// Core cost-sharing formula (non-profit, server-enforced):
//   Combustion: cost_per_km_high = (fuel_price / (claimed_kmpl × RWF)) + maintenance_per_km
//   EV:         cost_per_km_high = ((kwh_per_100km / 100) × fuel_price / evRWF) + maintenance_per_km
//
// Total Trip Cap:   cap = distance_km × cost_per_km_high
// Per-Seat Cap:     per_seat_cap = seats <= 1 ? cap : cap / seats
//                   (Guarantees seats_booked × fare_per_seat ≤ total trip cap)
//
// BlaBlaCar Range & Probability Guidance:
//   - per_seat_min:              ~40% of per_seat_cap (or bare fuel split)
//   - per_seat_recommended_low:  50% of per_seat_cap (Green start)
//   - per_seat_recommended_high: 80% of per_seat_cap (Green end — high booking probability)
//   - Amber zone:                > recommended_high up to per_seat_cap
//   - Red zone:                  > per_seat_cap (blocked server-side)
// ─────────────────────────────────────────────────────────────
import { query } from '~/db/pool';
import { logger } from '~/utils/logger';

export interface FareBreakdown {
  fuel_type: string;
  fuel_price: number;        // ₹/L or ₹/kWh
  claimed_kmpl: number | null;
  kwh_per_100km: number | null;
  real_world_factor: number;
  maintenance_per_km: number;
  vehicle_type?: string;
  distance_km: number;
  cost_per_km_low: number;
  cost_per_km_high: number;
}

export interface FareEstimate {
  low: number;                       // legacy per-pax share at ARAI mileage
  high: number;                      // legacy per-pax share at real-world mileage
  cap: number;                       // max total trip cost (₹)
  per_seat_min: number;              // minimum suggested per seat (₹)
  per_seat_recommended_low: number;  // Green zone start (₹)
  per_seat_recommended_high: number; // Green zone end (₹)
  per_seat_default: number;          // optimal default per seat (₹)
  per_seat_cap: number;              // hard per-seat ceiling (₹)
  breakdown: FareBreakdown;
}

export interface FareCap {
  cap: number;
  low: number;
  high: number;
  per_seat_min: number;
  per_seat_recommended_low: number;
  per_seat_recommended_high: number;
  per_seat_default: number;
  per_seat_cap: number;
  distance_m: number;
}

export interface RealisticFareOptions {
  maintenancePerKm?: number;
  evRealWorldFactor?: number;
  greenMinRatio?: number;
  greenMaxRatio?: number;
  vehicleType?: string;
}

// ── Pure calculation — no DB calls ────────────────────────────
export function calculateFareFromParams(
  fuelPrice: number,
  fuelType: string,
  claimedKmpl: number | null,
  kwhPer100km: number | null,
  distanceM: number,
  seats: number,
  realWorldFactor: number,
  options: RealisticFareOptions = {},
): FareEstimate {
  const {
    maintenancePerKm = 0,
    evRealWorldFactor = 1.0,
    greenMinRatio = 0.50,
    greenMaxRatio = 0.80,
    vehicleType,
  } = options;

  const distanceKm = distanceM / 1000;

  let costPerKmLow: number;
  let costPerKmHigh: number;

  if (fuelType === 'electric' && kwhPer100km) {
    costPerKmLow = (kwhPer100km / 100) * fuelPrice;
    costPerKmHigh = ((kwhPer100km / 100) * fuelPrice) / evRealWorldFactor + maintenancePerKm;
  } else if (claimedKmpl) {
    costPerKmLow = fuelPrice / claimedKmpl;
    costPerKmHigh = fuelPrice / (claimedKmpl * realWorldFactor) + maintenancePerKm;
  } else {
    throw new Error('VEHICLE_MILEAGE_MISSING');
  }

  const totalLow = costPerKmLow * distanceKm;
  const totalHigh = costPerKmHigh * distanceKm;

  const cap = round2(totalHigh);
  const low = round2(totalLow / (seats + 1));
  const high = round2(totalHigh / (seats + 1));

  // Per-seat BlaBlaCar metrics (guarantees seats × per_seat_cap ≤ cap)
  const effectiveSeatDivisor = Math.max(1, seats);
  const perSeatCap = round2(cap / effectiveSeatDivisor);
  const perSeatRecLow = distanceKm > 0 ? Math.max(5, Math.round(perSeatCap * greenMinRatio)) : 0;
  const perSeatRecHigh = distanceKm > 0 ? Math.max(perSeatRecLow, Math.round(perSeatCap * greenMaxRatio)) : 0;
  const perSeatMin = distanceKm > 0 ? Math.max(5, Math.min(perSeatRecLow, Math.round(perSeatCap * 0.35))) : 0;
  const perSeatDefault = distanceKm > 0 ? Math.round((perSeatRecLow + perSeatRecHigh) / 2) : 0;

  const breakdown: FareBreakdown = {
    fuel_type: fuelType,
    fuel_price: fuelPrice,
    claimed_kmpl: claimedKmpl,
    kwh_per_100km: kwhPer100km,
    real_world_factor: fuelType === 'electric' ? evRealWorldFactor : realWorldFactor,
    maintenance_per_km: round2(maintenancePerKm),
    vehicle_type: vehicleType,
    distance_km: round2(distanceKm),
    cost_per_km_low: round2(costPerKmLow),
    cost_per_km_high: round2(costPerKmHigh),
  };

  return {
    low,
    high,
    cap,
    per_seat_min: perSeatMin,
    per_seat_recommended_low: perSeatRecLow,
    per_seat_recommended_high: perSeatRecHigh,
    per_seat_default: perSeatDefault,
    per_seat_cap: perSeatCap,
    breakdown,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ── DB helper — get app_config value ─────────────────────────
export async function getConfig(key: string, defaultVal: string): Promise<string> {
  const res = await query<{ value: string }>(
    `SELECT value FROM app_config WHERE key = $1`,
    [key],
  );
  return res.rows[0]?.value ?? defaultVal;
}

// Batched config reader for realistic fare parameters
async function getRealisticFareConfig(vehicleType: string): Promise<RealisticFareOptions & { rwf: number }> {
  const res = await query<{ key: string; value: string }>(
    `SELECT key, value FROM app_config WHERE key IN (
       'fare.real_world_factor',
       'fare.ev_real_world_factor',
       'fare.car_maintenance_per_km',
       'fare.bike_maintenance_per_km',
       'fare.green_zone_min_ratio',
       'fare.green_zone_max_ratio'
     )`,
  );
  const map = new Map(res.rows.map((r) => [r.key, parseFloat(r.value)]));
  const isTwoWheeler = vehicleType === 'bike' || vehicleType === 'scooter';

  return {
    rwf: map.get('fare.real_world_factor') || 0.68,
    evRealWorldFactor: map.get('fare.ev_real_world_factor') || 0.78,
    maintenancePerKm: isTwoWheeler
      ? (map.get('fare.bike_maintenance_per_km') ?? 1.20)
      : (map.get('fare.car_maintenance_per_km') ?? 2.50),
    greenMinRatio: map.get('fare.green_zone_min_ratio') ?? 0.50,
    greenMaxRatio: map.get('fare.green_zone_max_ratio') ?? 0.80,
    vehicleType,
  };
}

// ── DB lookup — fare estimate for a user vehicle ──────────────
export async function estimateByVehicle(
  vehicleId: string,
  distanceM: number,
  seats: number,
): Promise<FareEstimate> {
  const vehicleRes = await query<{
    type: string;
    fuel_type: string;
    claimed_kmpl: string | null;
    kwh_per_100km: string | null;
  }>(
    `SELECT vc.type, vc.fuel_type, vc.claimed_kmpl, vc.kwh_per_100km
     FROM vehicles v
     JOIN vehicle_catalog vc ON vc.id = v.catalog_id
     WHERE v.id = $1 AND v.is_active = true`,
    [vehicleId],
  );

  const vRow = vehicleRes.rows[0];
  if (!vRow) throw Object.assign(new Error('VEHICLE_NOT_FOUND'), { code: 'VEHICLE_NOT_FOUND' });

  const fuelRes = await query<{ price_per_unit: string }>(
    `SELECT price_per_unit FROM fuel_prices WHERE fuel_type = $1`,
    [vRow.fuel_type],
  );
  const fuelRow = fuelRes.rows[0];
  if (!fuelRow) throw Object.assign(new Error('FUEL_PRICE_NOT_FOUND'), { code: 'FUEL_PRICE_NOT_FOUND' });

  const cfg = await getRealisticFareConfig(vRow.type);

  return calculateFareFromParams(
    Number(fuelRow.price_per_unit),
    vRow.fuel_type,
    vRow.claimed_kmpl !== null ? Number(vRow.claimed_kmpl) : null,
    vRow.kwh_per_100km !== null ? Number(vRow.kwh_per_100km) : null,
    distanceM,
    seats,
    cfg.rwf,
    cfg,
  );
}

// ── DB lookup — fare estimate for a catalog vehicle (no user vehicle needed) ──
export async function estimateByCatalog(
  catalogId: string,
  distanceM: number,
  seats: number,
): Promise<FareEstimate> {
  const catRes = await query<{
    type: string;
    fuel_type: string;
    claimed_kmpl: string | null;
    kwh_per_100km: string | null;
  }>(
    `SELECT type, fuel_type, claimed_kmpl, kwh_per_100km
     FROM vehicle_catalog WHERE id = $1 AND is_active = true`,
    [catalogId],
  );

  const cRow = catRes.rows[0];
  if (!cRow) throw Object.assign(new Error('VEHICLE_NOT_FOUND'), { code: 'VEHICLE_NOT_FOUND' });

  const fuelRes = await query<{ price_per_unit: string }>(
    `SELECT price_per_unit FROM fuel_prices WHERE fuel_type = $1`,
    [cRow.fuel_type],
  );
  const fuelRow = fuelRes.rows[0];
  if (!fuelRow) throw Object.assign(new Error('FUEL_PRICE_NOT_FOUND'), { code: 'FUEL_PRICE_NOT_FOUND' });

  const cfg = await getRealisticFareConfig(cRow.type);

  return calculateFareFromParams(
    Number(fuelRow.price_per_unit),
    cRow.fuel_type,
    cRow.claimed_kmpl !== null ? Number(cRow.claimed_kmpl) : null,
    cRow.kwh_per_100km !== null ? Number(cRow.kwh_per_100km) : null,
    distanceM,
    seats,
    cfg.rwf,
    cfg,
  );
}

// ── DB — all current fuel prices ──────────────────────────────
export async function getFuelPrices() {
  const res = await query<{
    id: string;
    fuel_type: string;
    price_per_unit: string;
    unit: string;
    updated_at: string;
  }>(`SELECT id, fuel_type, price_per_unit, unit, updated_at FROM fuel_prices ORDER BY fuel_type`);
  return res.rows.map((r) => ({ ...r, price_per_unit: Number(r.price_per_unit) }));
}

// ── DB — update a fuel price (admin only) ────────────────────
export async function updateFuelPrice(id: string, price: number): Promise<{ id: string; fuel_type: string; price_per_unit: number }> {
  if (price <= 0) throw Object.assign(new Error('INVALID_PRICE'), { code: 'INVALID_PRICE' });
  const res = await query<{ id: string; fuel_type: string; price_per_unit: string }>(
    `UPDATE fuel_prices SET price_per_unit = $1 WHERE id = $2
     RETURNING id, fuel_type, price_per_unit`,
    [price, id],
  );
  const row = res.rows[0];
  if (!res.rowCount || !row) throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
  logger.info({ id, price }, 'fuel price updated');
  return { id: row.id, fuel_type: row.fuel_type, price_per_unit: Number(row.price_per_unit) };
}

// ── Backwards compat — used by trips.ts ──────────────────────
export async function calculateFareCap(
  vehicleId: string,
  distanceM: number,
  seats: number,
): Promise<FareCap> {
  const est = await estimateByVehicle(vehicleId, distanceM, seats);
  return {
    cap: est.cap,
    low: est.low,
    high: est.high,
    per_seat_min: est.per_seat_min,
    per_seat_recommended_low: est.per_seat_recommended_low,
    per_seat_recommended_high: est.per_seat_recommended_high,
    per_seat_default: est.per_seat_default,
    per_seat_cap: est.per_seat_cap,
    distance_m: distanceM,
  };
}
