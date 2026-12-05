import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticate } from '~/middleware/authenticate';
import { query } from '~/db/pool';
import {
  listCommunities,
  requestCommunity,
  joinCommunityById,
  joinCommunityByCode,
  leaveCommunity,
  vouchMember,
  getCommunityLeaderboard,
} from '~/services/communities';

const router = Router();
router.use(authenticate);

// ── GET /communities — list approved + user's requested communities ─────────
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const items = await listCommunities(req.user!.sub);
    res.json({ success: true, data: items });
  } catch (err) {
    next(err);
  }
});

// ── POST /communities/request — request creating a new community ───────────
const RequestSchema = z.object({
  name:        z.string().min(3).max(80),
  description: z.string().max(400).optional(),
  category:    z.enum(['college', 'workplace', 'neighborhood', 'general']).optional().default('college'),
  city:        z.string().max(60).optional().default('Pune'),
});

router.post('/request', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = RequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid community request', details: parsed.error.flatten() },
      });
      return;
    }
    const created = await requestCommunity(req.user!.sub, parsed.data);
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    next(err);
  }
});

// ── POST /communities/join-by-code — shortcut join via invite code ─────────
router.post('/join-by-code', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = z.object({ invite_code: z.string().min(3).max(16) }).parse(req.body);
    const joined = await joinCommunityByCode(req.user!.sub, body.invite_code);
    res.json({ success: true, data: joined });
  } catch (err) {
    next(err);
  }
});

// ── POST /communities/:id/join — open 1-tap join ───────────────────────────
router.post('/:id/join', async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Allow passing optional invite_code in body or simply joining open community directly
    const body = req.body as { invite_code?: string } | undefined;
    const communityId = req.params['id']!;
    if (body?.invite_code) {
      const check = await query<{ invite_code: string }>(
        `SELECT invite_code FROM communities WHERE id = $1`,
        [communityId],
      );
      if (check.rows[0] && check.rows[0].invite_code.toUpperCase() !== body.invite_code.trim().toUpperCase()) {
        res.status(400).json({ success: false, error: { code: 'INVALID_CODE', message: 'Invite code does not match' } });
        return;
      }
    }
    const joined = await joinCommunityById(req.user!.sub, communityId);
    res.json({ success: true, data: joined });
  } catch (err) {
    next(err);
  }
});

// ── DELETE /communities/:id/leave ──────────────────────────────────────────
router.delete('/:id/leave', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await leaveCommunity(req.user!.sub, req.params['id']!);
    res.json({ success: true, data: { left: true } });
  } catch (err) {
    next(err);
  }
});

// ── POST /communities/:id/vouch — optional peer vouching ───────────────────
router.post('/:id/vouch', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { target_user_id } = z.object({ target_user_id: z.string().uuid() }).parse(req.body);
    const result = await vouchMember(req.user!.sub, req.params['id']!, target_user_id);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

// ── GET /communities/:id/members ───────────────────────────────────────────
router.get('/:id/members', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const mRes = await query(
      `SELECT cm.user_id, u.name, cm.role, cm.is_verified_member, cm.joined_at,
              COALESCE(ts.score, 50) AS trust_score
       FROM community_members cm
       JOIN users u ON u.id = cm.user_id AND u.is_active = TRUE
       LEFT JOIN trust_scores ts ON ts.user_id = u.id
       WHERE cm.community_id = $1
       ORDER BY cm.is_verified_member DESC, trust_score DESC, cm.joined_at ASC
       LIMIT 60`,
      [req.params['id']],
    );
    res.json({ success: true, data: mRes.rows });
  } catch (err) {
    next(err);
  }
});

// ── GET /communities/:id/feed & /posts ─────────────────────────────────────
const getFeedHandler = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pRes = await query(
      `SELECT p.id, p.community_id, p.author_id, u.name AS author_name,
              p.title, p.body, p.is_pinned, p.created_at
       FROM community_posts p
       JOIN users u ON u.id = p.author_id
       WHERE p.community_id = $1
       ORDER BY p.is_pinned DESC, p.created_at DESC
       LIMIT 40`,
      [req.params['id']],
    );
    res.json({ success: true, data: pRes.rows });
  } catch (err) {
    next(err);
  }
};

router.get('/:id/feed', getFeedHandler);
router.get('/:id/posts', getFeedHandler);

router.post('/:id/posts', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const communityId = req.params['id']!;
    const userId = req.user!.sub;
    const body = z.object({
      title: z.string().max(120).optional(),
      body: z.string().min(1).max(1000),
      is_pinned: z.boolean().optional().default(false),
    }).parse(req.body);

    const memRes = await query<{ role: string }>(
      `SELECT role FROM community_members WHERE community_id = $1 AND user_id = $2`,
      [communityId, userId],
    );
    if (memRes.rows.length === 0) {
      res.status(403).json({ success: false, error: { code: 'NOT_A_MEMBER', message: 'Join community to post updates' } });
      return;
    }

    const canPin = memRes.rows[0]!.role === 'admin' || req.user!.role === 'admin';
    const ins = await query(
      `INSERT INTO community_posts (community_id, author_id, title, body, is_pinned)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [communityId, userId, body.title?.trim() || null, body.body.trim(), canPin && body.is_pinned],
    );
    res.status(201).json({ success: true, data: ins.rows[0] });
  } catch (err) {
    next(err);
  }
});

// ── GET/POST /communities/:id/rides-needed ─────────────────────────────────
router.get('/:id/rides-needed', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rRes = await query(
      `SELECT r.*, u.name AS requester_name, COALESCE(ts.score, 50) AS requester_trust
       FROM community_rides_needed r
       JOIN users u ON u.id = r.requester_id
       LEFT JOIN trust_scores ts ON ts.user_id = r.requester_id
       WHERE r.community_id = $1 AND r.status = 'open' AND r.depart_at >= NOW() - INTERVAL '2 hours'
       ORDER BY r.depart_at ASC
       LIMIT 40`,
      [req.params['id']],
    );
    res.json({ success: true, data: rRes.rows });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/rides-needed', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const communityId = req.params['id']!;
    const userId = req.user!.sub;
    const body = z.object({
      origin_label: z.string().min(1),
      origin_lat:   z.number().min(-90).max(90),
      origin_lng:   z.number().min(-180).max(180),
      dest_label:   z.string().min(1),
      dest_lat:     z.number().min(-90).max(90),
      dest_lng:     z.number().min(-180).max(180),
      depart_at:    z.string().min(1),
      seats_needed: z.number().int().min(1).max(6).optional().default(1),
      notes:        z.string().max(300).optional(),
    }).parse(req.body);

    const memRes = await query(
      `SELECT 1 FROM community_members WHERE community_id = $1 AND user_id = $2`,
      [communityId, userId],
    );
    if (memRes.rows.length === 0) {
      res.status(403).json({ success: false, error: { code: 'NOT_A_MEMBER', message: 'Join community to post a ride request' } });
      return;
    }

    const ins = await query(
      `INSERT INTO community_rides_needed (
         community_id, requester_id, origin_label, origin_lat, origin_lng,
         dest_label, dest_lat, dest_lng, depart_at, seats_needed, notes
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [
        communityId,
        userId,
        body.origin_label,
        body.origin_lat,
        body.origin_lng,
        body.dest_label,
        body.dest_lat,
        body.dest_lng,
        body.depart_at,
        body.seats_needed,
        body.notes?.trim() || null,
      ],
    );
    res.status(201).json({ success: true, data: ins.rows[0] });
  } catch (err) {
    next(err);
  }
});

// ── GET /communities/:id/leaderboard ───────────────────────────────────────
router.get('/:id/leaderboard', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const entries = await getCommunityLeaderboard(req.params['id']!);
    res.json({ success: true, data: entries });
  } catch (err) {
    next(err);
  }
});

export default router;
