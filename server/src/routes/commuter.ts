// ─────────────────────────────────────────────────────────────
// Commuter routes (mounted at /api/v1/users/me)
//   Saved Places & Smart Commute Schedules
// ─────────────────────────────────────────────────────────────
import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticate } from '~/middleware/authenticate';
import {
  listSavedPlaces,
  createSavedPlace,
  deleteSavedPlace,
} from '~/services/savedPlaces';
import {
  listSchedules,
  createSchedule,
  deleteSchedule,
  getScheduleSuggestions,
} from '~/services/commuteSchedules';

const router = Router();
router.use(authenticate);

// ── Saved Places ──────────────────────────────────────────────
const SavedPlaceSchema = z.object({
  label: z.string().min(1).max(60),
  place_type: z.enum(['home', 'work', 'college', 'transit', 'custom']).default('custom'),
  address_label: z.string().min(1).max(200),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

router.get('/saved-places', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const items = await listSavedPlaces(req.user!.sub);
    res.json({ success: true, data: items });
  } catch (err) {
    next(err);
  }
});

router.post('/saved-places', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = SavedPlaceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid saved place', details: parsed.error.flatten() },
      });
      return;
    }
    const created = await createSavedPlace(req.user!.sub, parsed.data);
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    next(err);
  }
});

router.delete('/saved-places/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const deleted = await deleteSavedPlace(req.user!.sub, req.params['id'] ?? '');
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Saved place not found' } });
      return;
    }
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

// ── Smart Commute Schedules ───────────────────────────────────
const ScheduleSchema = z.object({
  label: z.string().min(1).max(80),
  role: z.enum(['passenger', 'rider']).default('passenger'),
  origin_label: z.string().min(1),
  origin_lat: z.number().min(-90).max(90),
  origin_lng: z.number().min(-180).max(180),
  dest_label: z.string().min(1),
  dest_lat: z.number().min(-90).max(90),
  dest_lng: z.number().min(-180).max(180),
  depart_time: z.string().regex(/^\d{2}:\d{2}$/, 'Format HH:MM (24h)'),
  days_of_week: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
  radius_m: z.number().int().min(300).max(5000).optional(),
});

router.get('/schedules', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const items = await listSchedules(req.user!.sub);
    res.json({ success: true, data: items });
  } catch (err) {
    next(err);
  }
});

router.post('/schedules', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = ScheduleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid schedule', details: parsed.error.flatten() },
      });
      return;
    }
    const created = await createSchedule(req.user!.sub, parsed.data);
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    next(err);
  }
});

router.delete('/schedules/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const deleted = await deleteSchedule(req.user!.sub, req.params['id'] ?? '');
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Schedule not found' } });
      return;
    }
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

router.get('/schedule-suggestions', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const suggestions = await getScheduleSuggestions(req.user!.sub);
    res.json({ success: true, data: suggestions });
  } catch (err) {
    next(err);
  }
});

export default router;
