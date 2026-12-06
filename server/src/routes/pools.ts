// ─────────────────────────────────────────────────────────────
// Carpool Pools routes (/api/v1/pools)
// ─────────────────────────────────────────────────────────────
import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticate } from '~/middleware/authenticate';
import { query } from '~/db/pool';
import {
  listMyPools,
  createPool,
  joinPoolByCode,
  leavePool,
  getPoolDetail,
  logPoolTurn,
} from '~/services/pools';

const router = Router();
router.use(authenticate);

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pools = await listMyPools(req.user!.sub);
    res.json({ success: true, data: pools });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = z.object({
      name: z.string().min(2).max(80),
      description: z.string().max(300).optional(),
    }).parse(req.body);
    const created = await createPool(req.user!.sub, body);
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    next(err);
  }
});

router.post('/join-by-code', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { invite_code } = z.object({ invite_code: z.string().min(4).max(16) }).parse(req.body);
    const joined = await joinPoolByCode(req.user!.sub, invite_code);
    res.json({ success: true, data: joined });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/join', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const poolId = req.params['id']!;
    const pRes = await query<{ invite_code: string }>(
      `SELECT invite_code FROM carpool_pools WHERE id = $1`,
      [poolId],
    );
    if (pRes.rows.length === 0) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Pool not found' } });
      return;
    }
    const body = req.body as { invite_code?: string } | undefined;
    if (body?.invite_code && body.invite_code.trim().toUpperCase() !== pRes.rows[0]!.invite_code.toUpperCase()) {
      res.status(400).json({ success: false, error: { code: 'INVALID_CODE', message: 'Invite code does not match' } });
      return;
    }
    const joined = await joinPoolByCode(req.user!.sub, pRes.rows[0]!.invite_code);
    res.json({ success: true, data: joined });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/leave', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await leavePool(req.user!.sub, req.params['id']!);
    res.json({ success: true, data: { left: true } });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const detail = await getPoolDetail(req.user!.sub, req.params['id']!);
    res.json({ success: true, data: detail });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/turns', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = z.object({
      driver_id: z.string().uuid().optional(),
      trip_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      notes: z.string().max(200).optional(),
      settled_in_person: z.boolean().optional().default(true),
    }).parse(req.body ?? {});

    const log = await logPoolTurn(req.user!.sub, req.params['id']!, body);
    res.status(201).json({ success: true, data: log });
  } catch (err) {
    next(err);
  }
});

export default router;
