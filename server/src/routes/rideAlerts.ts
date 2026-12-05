import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticate } from '~/middleware/authenticate';
import { createRideAlert, getMyRideAlerts, deleteRideAlert } from '~/services/rideAlerts';

const router = Router();
router.use(authenticate);

const CreateAlertSchema = z.object({
  community_id: z.string().uuid().nullable().optional(),
  origin_label: z.string().min(1),
  origin_lat:   z.number().min(-90).max(90),
  origin_lng:   z.number().min(-180).max(180),
  dest_label:   z.string().min(1),
  dest_lat:     z.number().min(-90).max(90),
  dest_lng:     z.number().min(-180).max(180),
  depart_from:  z.string().datetime({ offset: true }).or(z.string().min(1)),
  depart_to:    z.string().datetime({ offset: true }).or(z.string().min(1)),
  radius_m:     z.number().int().min(300).max(5000).optional().default(1500),
  seats_needed: z.number().int().min(1).max(6).optional().default(1),
});

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const alerts = await getMyRideAlerts(req.user!.sub);
    res.json({ success: true, data: alerts });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = CreateAlertSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid alert details', details: parsed.error.flatten() },
      });
      return;
    }
    const alert = await createRideAlert(req.user!.sub, parsed.data);
    res.status(201).json({ success: true, data: alert });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const deleted = await deleteRideAlert(req.user!.sub, req.params['id'] ?? '');
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Ride alert not found' } });
      return;
    }
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

export default router;
