import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticate } from '~/middleware/authenticate';
import { query } from '~/db/pool';

const router = Router();

const INDIAN_PLATE_RE = /^([A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}|\d{2}BH\d{4}[A-Z]{1,2})$/;

function normalizePlate(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase();
}

function getSafeCustomMileage(
  type: 'car' | 'bike' | 'ev',
  fuelType: 'petrol' | 'diesel' | 'cng' | 'electric',
  seatsRequested?: number,
): { claimed_kmpl: number; kwh_per_100km: number | null; seats: number; effectiveFuel: string } {
  const isTwoWheeler = type === 'bike' || (type === 'ev' && seatsRequested === 1);
  if (type === 'ev' || fuelType === 'electric') {
    return isTwoWheeler
      ? { claimed_kmpl: 30.0, kwh_per_100km: 3.3, seats: 1, effectiveFuel: 'electric' }
      : { claimed_kmpl: 7.5, kwh_per_100km: 13.5, seats: Math.min(6, Math.max(2, seatsRequested ?? 4)), effectiveFuel: 'electric' };
  }
  if (isTwoWheeler) {
    return { claimed_kmpl: 48.0, kwh_per_100km: null, seats: 1, effectiveFuel: 'petrol' };
  }
  const seats = Math.min(6, Math.max(1, seatsRequested ?? 4));
  if (fuelType === 'diesel') return { claimed_kmpl: 20.0, kwh_per_100km: null, seats, effectiveFuel: 'diesel' };
  if (fuelType === 'cng') return { claimed_kmpl: 24.0, kwh_per_100km: null, seats, effectiveFuel: 'cng' };
  return { claimed_kmpl: 18.0, kwh_per_100km: null, seats, effectiveFuel: 'petrol' };
}

// ─────────────────────────────────────────────────────────────
// GET /catalog/vehicles — browse official vehicle catalog (no auth)
// ─────────────────────────────────────────────────────────────
router.get('/vehicles', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { type, make, fuel_type, q } = req.query;
    const conditions: string[] = ['is_active = true', 'COALESCE(is_custom, false) = false'];
    const values: unknown[] = [];
    let idx = 1;

    if (type) { conditions.push(`type = $${idx++}`); values.push(type); }
    if (make) { conditions.push(`LOWER(make) = LOWER($${idx++})`); values.push(make); }
    if (fuel_type) { conditions.push(`fuel_type = $${idx++}`); values.push(fuel_type); }
    if (q && String(q).trim().length > 0) {
      conditions.push(`(make ILIKE $${idx} OR model ILIKE $${idx} OR COALESCE(variant, '') ILIKE $${idx})`);
      values.push(`%${String(q).trim()}%`);
      idx++;
    }

    const { rows } = await query(
      `SELECT id, type, make, model, variant, fuel_type,
              claimed_kmpl::float8 AS claimed_kmpl,
              kwh_per_100km::float8 AS kwh_per_100km,
              seats
       FROM vehicle_catalog
       WHERE ${conditions.join(' AND ')}
       ORDER BY type, make, model, variant`,
      values,
    );
    res.json({ success: true, data: rows, meta: { total: rows.length } });
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────
// GET /catalog/vehicles/:id
// ─────────────────────────────────────────────────────────────
router.get('/vehicles/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rows } = await query(
      `SELECT id, type, make, model, variant, fuel_type,
              claimed_kmpl::float8 AS claimed_kmpl,
              kwh_per_100km::float8 AS kwh_per_100km,
              seats, source
       FROM vehicle_catalog WHERE id = $1 AND is_active = true`,
      [req.params.id],
    );
    if (!rows[0]) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Vehicle not found in catalog' } });
      return;
    }
    res.json({ success: true, data: rows[0] });
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────
// /users/me/vehicles (requires auth — mounted separately)
// ─────────────────────────────────────────────────────────────
export const myVehiclesRouter = Router();
myVehiclesRouter.use(authenticate);

myVehiclesRouter.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rows } = await query(
      `SELECT v.id, v.catalog_id, v.plate_number,
              COALESCE(v.color, 'White') AS color,
              COALESCE(v.seats_offered, vc.seats) AS seats_offered,
              COALESCE(v.is_private_plate, true) AS is_private_plate,
              COALESCE(v.verification_status, 'unverified') AS verification_status,
              v.is_active, v.created_at,
              vc.type, vc.make, vc.model, vc.variant, vc.fuel_type,
              vc.claimed_kmpl::float8 AS claimed_kmpl,
              vc.kwh_per_100km::float8 AS kwh_per_100km,
              vc.seats,
              COALESCE(vc.is_custom, false) AS is_custom
       FROM vehicles v
       JOIN vehicle_catalog vc ON vc.id = v.catalog_id
       WHERE v.user_id = $1 AND v.is_active = true
       ORDER BY v.created_at DESC`,
      [req.user!.sub],
    );
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});

const AddVehicleSchema = z.object({
  catalog_id: z.string().uuid().optional(),
  custom: z.object({
    type: z.enum(['car', 'bike', 'ev']),
    make: z.string().min(2).max(50),
    model: z.string().min(1).max(60),
    variant: z.string().max(50).optional(),
    fuel_type: z.enum(['petrol', 'diesel', 'cng', 'electric']),
    seats: z.number().int().min(1).max(6).optional(),
  }).optional(),
  plate_number: z.string().min(4).max(16),
  color: z.string().min(2).max(30).optional().default('White'),
  seats_offered: z.number().int().min(1).max(6).optional(),
  is_private_plate: z.boolean().optional().default(true),
}).refine((d) => Boolean(d.catalog_id || d.custom), {
  message: 'Select a catalog vehicle or provide custom vehicle details',
});

myVehiclesRouter.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = AddVehicleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid vehicle details', details: parsed.error.flatten() },
      });
      return;
    }

    const data = parsed.data;
    const plate = normalizePlate(data.plate_number);
    if (!INDIAN_PLATE_RE.test(plate)) {
      res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_PLATE_FORMAT',
          message: 'Enter a valid Indian registration number (e.g. MH12AB1234 or 22BH1234AB).',
        },
      });
      return;
    }

    if (!data.is_private_plate) {
      res.status(400).json({
        success: false,
        error: {
          code: 'PRIVATE_VEHICLE_ONLY',
          message: 'Only private white-plate vehicles are permitted on RideColab cost-sharing rides.',
        },
      });
      return;
    }

    let catalogId = data.catalog_id;
    let defaultSeats = data.seats_offered;

    if (data.custom) {
      const defaults = getSafeCustomMileage(
        data.custom.type,
        data.custom.fuel_type,
        data.seats_offered ?? data.custom.seats,
      );
      defaultSeats = data.seats_offered ?? defaults.seats;

      // Reuse matching custom catalog row if already present
      const existingCat = await query<{ id: string }>(
        `SELECT id FROM vehicle_catalog
         WHERE LOWER(make) = LOWER($1) AND LOWER(model) = LOWER($2)
           AND fuel_type = $3 AND type = $4 AND is_custom = true
         LIMIT 1`,
        [data.custom.make.trim(), data.custom.model.trim(), defaults.effectiveFuel, data.custom.type],
      );

      if (existingCat.rows[0]) {
        catalogId = existingCat.rows[0].id;
      } else {
        const insCat = await query<{ id: string }>(
          `INSERT INTO vehicle_catalog (
             type, make, model, variant, fuel_type, claimed_kmpl, kwh_per_100km, seats, source, is_active, is_custom
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'USER_CUSTOM', true, true)
           RETURNING id`,
          [
            data.custom.type,
            data.custom.make.trim(),
            data.custom.model.trim(),
            data.custom.variant?.trim() || null,
            defaults.effectiveFuel,
            defaults.claimed_kmpl,
            defaults.kwh_per_100km,
            defaults.seats,
          ],
        );
        catalogId = insCat.rows[0]!.id;
      }
    } else if (catalogId) {
      const { rows: catRows } = await query<{ id: string; seats: number }>(
        'SELECT id, seats FROM vehicle_catalog WHERE id = $1 AND is_active = true',
        [catalogId],
      );
      if (!catRows[0]) {
        res.status(400).json({ success: false, error: { code: 'NOT_FOUND', message: 'Vehicle not found in catalog' } });
        return;
      }
      if (!defaultSeats) defaultSeats = catRows[0].seats;
    }

    const { rows } = await query(
      `INSERT INTO vehicles (user_id, catalog_id, plate_number, color, seats_offered, is_private_plate, verification_status)
       VALUES ($1, $2, $3, $4, $5, $6, 'unverified')
       RETURNING id, catalog_id, plate_number, color, seats_offered, is_private_plate, verification_status, created_at`,
      [req.user!.sub, catalogId, plate, data.color.trim(), defaultSeats ?? null, data.is_private_plate],
    );
    res.status(201).json({ success: true, data: rows[0] });
  } catch (err) {
    next(err);
  }
});

const PatchVehicleSchema = z.object({
  plate_number: z.string().min(4).max(16).optional(),
  color: z.string().min(2).max(30).optional(),
  seats_offered: z.number().int().min(1).max(6).optional(),
}).refine((d) => d.plate_number !== undefined || d.color !== undefined || d.seats_offered !== undefined, {
  message: 'Provide at least one field to update',
});

myVehiclesRouter.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = PatchVehicleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid vehicle update', details: parsed.error.flatten() },
      });
      return;
    }

    const d = parsed.data;
    const updates: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (d.plate_number !== undefined) {
      const plate = normalizePlate(d.plate_number);
      if (!INDIAN_PLATE_RE.test(plate)) {
        res.status(400).json({
          success: false,
          error: { code: 'INVALID_PLATE_FORMAT', message: 'Invalid Indian plate format (e.g. MH12AB1234)' },
        });
        return;
      }
      updates.push(`plate_number = $${idx++}`);
      values.push(plate);
    }
    if (d.color !== undefined) {
      updates.push(`color = $${idx++}`);
      values.push(d.color.trim());
    }
    if (d.seats_offered !== undefined) {
      updates.push(`seats_offered = $${idx++}`);
      values.push(d.seats_offered);
    }

    values.push(req.params.id, req.user!.sub);
    const { rows, rowCount } = await query(
      `UPDATE vehicles SET ${updates.join(', ')}
       WHERE id = $${idx++} AND user_id = $${idx} AND is_active = true
       RETURNING id, plate_number, color, seats_offered, verification_status`,
      values,
    );
    if (!rowCount) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Vehicle not found' } });
      return;
    }
    res.json({ success: true, data: rows[0] });
  } catch (err) {
    next(err);
  }
});

myVehiclesRouter.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rowCount } = await query(
      'UPDATE vehicles SET is_active = false WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user!.sub],
    );
    if (!rowCount) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Vehicle not found' } });
      return;
    }
    res.json({ success: true, data: { message: 'Vehicle removed' } });
  } catch (err) {
    next(err);
  }
});

export default router;
