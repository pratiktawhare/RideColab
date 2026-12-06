import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { authenticate, requireAdmin } from '~/middleware/authenticate';
import { query } from '~/db/pool';
import { env } from '~/config/app';
import { generateInviteCode } from '~/services/communities';
import { createInAppNotification } from '~/services/notifications';
import { runDailyStorageCleanup } from '~/services/maintenance';
import { logger } from '~/utils/logger';

const router = Router();

// ── POST /admin/maintenance/cleanup (Admin JWT OR x-cron-secret) ──
router.post('/maintenance/cleanup', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const providedSecret = req.header('x-cron-secret') ?? '';
    const configuredSecret = env.MAINTENANCE_CRON_SECRET ?? '';
    const hasValidCronSecret =
      configuredSecret.length >= 16 &&
      providedSecret.length === configuredSecret.length &&
      crypto.timingSafeEqual(Buffer.from(providedSecret), Buffer.from(configuredSecret));

    if (!hasValidCronSecret) {
      await new Promise<void>((resolve, reject) => {
        authenticate(req, res, (err?: unknown) => (err ? reject(err) : resolve()));
      });
      await new Promise<void>((resolve, reject) => {
        requireAdmin(req, res, (err?: unknown) => (err ? reject(err) : resolve()));
      });
    }

    const summary = await runDailyStorageCleanup();

    if (req.user?.sub) {
      await logAdminAction(
        req.user.sub,
        'MAINTENANCE_CLEANUP',
        'system',
        'storage_cleanup',
        null,
        summary,
      );
    }

    res.json({ success: true, data: summary });
  } catch (err) {
    next(err);
  }
});

router.use(authenticate, requireAdmin);

async function logAdminAction(
  adminId: string,
  action: string,
  targetTable: string,
  targetId: string,
  oldValue: unknown,
  newValue: unknown,
) {
  await query(
    `INSERT INTO admin_audit_log (admin_id, action, target_table, target_id, old_value, new_value)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      adminId,
      action,
      targetTable,
      targetId,
      oldValue ? JSON.stringify(oldValue) : null,
      newValue ? JSON.stringify(newValue) : null,
    ],
  ).catch((err) => logger.warn({ err, action }, 'Failed to write admin_audit_log'));
}

// ── GET /admin/stats — Overview KPIs + 7-day daily trips + cache/DB telemetry ──
router.get('/stats', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const [countsRes, dailyRes, telemetryRes] = await Promise.all([
      query<{
        users_total: number;
        users_suspended: number;
        trips_active: number;
        trips_completed: number;
        trips_today: number;
        bookings_total: number;
        communities_approved: number;
        communities_pending: number;
        reports_pending: number;
        sos_open: number;
      }>(
        `SELECT
           (SELECT COUNT(*)::int FROM users WHERE is_anonymised = FALSE) AS users_total,
           (SELECT COUNT(*)::int FROM users WHERE is_active = FALSE AND is_anonymised = FALSE) AS users_suspended,
           (SELECT COUNT(*)::int FROM trips WHERE status IN ('open','full','in_progress')) AS trips_active,
           (SELECT COUNT(*)::int FROM trips WHERE status = 'completed') AS trips_completed,
           (SELECT COUNT(*)::int FROM trips WHERE created_at >= date_trunc('day', NOW())) AS trips_today,
           (SELECT COUNT(*)::int FROM bookings) AS bookings_total,
           (SELECT COUNT(*)::int FROM communities WHERE status = 'approved') AS communities_approved,
           (SELECT COUNT(*)::int FROM communities WHERE status = 'pending') AS communities_pending,
           (SELECT COUNT(*)::int FROM reports WHERE status IN ('pending','investigating')) AS reports_pending,
           (SELECT COUNT(*)::int FROM sos_alerts WHERE resolved = FALSE) AS sos_open`,
      ),
      query<{ day: string; trips: number }>(
        `SELECT to_char(d::date, 'Dy') AS day,
                COUNT(t.id)::int AS trips
         FROM generate_series(CURRENT_DATE - INTERVAL '6 days', CURRENT_DATE, INTERVAL '1 day') AS d
         LEFT JOIN trips t ON date_trunc('day', t.created_at) = d::date
         GROUP BY d
         ORDER BY d ASC`,
      ),
      query<{
        db_size_mb: number;
        route_cache_count: number;
        geocoding_cache_count: number;
        live_locations_count: number;
      }>(
        `SELECT
           ROUND((pg_database_size(current_database()) / 1048576.0)::numeric, 2)::float AS db_size_mb,
           (SELECT COUNT(*)::int FROM route_cache) AS route_cache_count,
           (SELECT COUNT(*)::int FROM geocoding_cache) AS geocoding_cache_count,
           (SELECT COUNT(*)::int FROM live_locations) AS live_locations_count`,
      ),
    ]);

    res.json({
      success: true,
      data: {
        ...countsRes.rows[0],
        daily_trips: dailyRes.rows,
        telemetry: telemetryRes.rows[0],
      },
    });
  } catch (err) {
    next(err);
  }
});

// ── GET /admin/users ──────────────────────────────────────────
router.get('/users', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const qStr = String(req.query.q ?? '').trim();
    const statusFilter = String(req.query.status ?? 'all');
    const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10));
    const limit = 25;
    const offset = (page - 1) * limit;

    const resUsers = await query(
      `SELECT u.id, u.email, u.name, u.gender, u.mode, u.role, u.is_active,
              u.can_post_trips, u.weekly_trips_used, u.created_at,
              COALESCE(ts.score, 50) AS trust_score,
              COALESCE(ts.total_trips, 0) AS total_trips
       FROM users u
       LEFT JOIN trust_scores ts ON ts.user_id = u.id
       WHERE u.is_anonymised = FALSE
         AND ($1 = '' OR u.name ILIKE '%' || $1 || '%' OR u.email ILIKE '%' || $1 || '%')
         AND ($2 = 'all' OR ($2 = 'suspended' AND u.is_active = FALSE) OR ($2 = 'active' AND u.is_active = TRUE))
       ORDER BY u.created_at DESC
       LIMIT $3 OFFSET $4`,
      [qStr, statusFilter, limit, offset],
    );

    res.json({ success: true, data: resUsers.rows });
  } catch (err) {
    next(err);
  }
});

// ── PATCH /admin/users/:id/suspend ────────────────────────────
router.patch('/users/:id/suspend', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const targetId = req.params['id']!;
    const { suspended, reason } = z.object({
      suspended: z.boolean(),
      reason: z.string().max(300).optional(),
    }).parse(req.body);

    const prevRes = await query<{ is_active: boolean; role: string }>(
      `SELECT is_active, role FROM users WHERE id = $1`,
      [targetId],
    );
    if (prevRes.rows.length === 0) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'User not found' } });
      return;
    }
    if (targetId === req.user!.sub) {
      res.status(400).json({ success: false, error: { code: 'INVALID_TARGET', message: 'Cannot suspend yourself' } });
      return;
    }

    const updated = await query(
      `UPDATE users SET is_active = $2, updated_at = NOW() WHERE id = $1 RETURNING id, email, name, is_active`,
      [targetId, !suspended],
    );

    if (suspended) {
      await query(`UPDATE refresh_tokens SET revoked = TRUE WHERE user_id = $1`, [targetId]);
    }

    await logAdminAction(
      req.user!.sub,
      suspended ? 'SUSPEND_USER' : 'UNSUSPEND_USER',
      'users',
      targetId,
      { is_active: prevRes.rows[0]!.is_active },
      { is_active: !suspended, reason: reason ?? null },
    );

    res.json({ success: true, data: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

// ── PATCH /admin/users/:id/reset-streak ───────────────────────
router.patch('/users/:id/reset-streak', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const targetId = req.params['id']!;
    await query(`DELETE FROM cancellation_events WHERE user_id = $1`, [targetId]);
    await query(`UPDATE users SET can_post_trips = TRUE, updated_at = NOW() WHERE id = $1`, [targetId]);

    await logAdminAction(
      req.user!.sub,
      'RESET_CANCELLATION_STREAK',
      'users',
      targetId,
      null,
      { can_post_trips: true },
    );

    res.json({ success: true, data: { reset: true } });
  } catch (err) {
    next(err);
  }
});

// ── GET /admin/communities ────────────────────────────────────
router.get('/communities', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const resComm = await query(
      `SELECT c.*, u.name AS creator_name, u.email AS creator_email,
              (SELECT COUNT(*)::int FROM community_members cm WHERE cm.community_id = c.id) AS member_count
       FROM communities c
       LEFT JOIN users u ON u.id = c.created_by
       ORDER BY CASE WHEN c.status = 'pending' THEN 0 ELSE 1 END, c.created_at DESC`,
    );
    res.json({ success: true, data: resComm.rows });
  } catch (err) {
    next(err);
  }
});

// ── POST /admin/communities — admin creates community directly ─
router.post('/communities', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = z.object({
      name: z.string().min(3).max(80),
      description: z.string().max(400).optional(),
      category: z.enum(['college', 'workplace', 'neighborhood', 'general']).optional().default('college'),
      city: z.string().max(60).optional().default('Pune'),
      invite_code: z.string().min(4).max(16).optional(),
    }).parse(req.body);

    const code = (body.invite_code?.trim().toUpperCase()) || generateInviteCode(6);
    const ins = await query<{ id: string } & Record<string, unknown>>(
      `INSERT INTO communities (name, description, invite_code, created_by, status, category, city, is_active)
       VALUES ($1, $2, $3, $4, 'approved', $5, $6, TRUE)
       RETURNING *`,
      [body.name.trim(), body.description?.trim() || null, code, req.user!.sub, body.category, body.city],
    );

    await logAdminAction(req.user!.sub, 'CREATE_COMMUNITY', 'communities', ins.rows[0]!.id, null, ins.rows[0]);
    res.status(201).json({ success: true, data: ins.rows[0] });
  } catch (err) {
    next(err);
  }
});

// ── POST /admin/communities/:id/approve ───────────────────────
router.post('/communities/:id/approve', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const commId = req.params['id']!;
    const { approve } = z.object({ approve: z.boolean().optional().default(true) }).parse(req.body ?? {});

    const existing = await query<{ id: string; name: string; status: string; created_by: string | null; invite_code: string }>(
      `SELECT id, name, status, created_by, invite_code FROM communities WHERE id = $1`,
      [commId],
    );
    if (existing.rows.length === 0) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Community not found' } });
      return;
    }

    const row = existing.rows[0]!;
    const newStatus = approve ? 'approved' : 'rejected';
    const finalCode = row.invite_code || generateInviteCode(6);

    const updated = await query(
      `UPDATE communities
       SET status = $2, is_active = $3, invite_code = $4, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [commId, newStatus, approve, finalCode],
    );

    if (row.created_by) {
      await createInAppNotification(
        row.created_by,
        'community_status',
        approve ? `🎉 "${row.name}" Approved!` : `Community Request Update`,
        approve
          ? `Your community "${row.name}" is now live! Invite code: ${finalCode}. Anyone can now join.`
          : `Your community request "${row.name}" was not approved by moderators.`,
        { screen: 'community', communityId: commId },
      );
    }

    await logAdminAction(
      req.user!.sub,
      approve ? 'APPROVE_COMMUNITY' : 'REJECT_COMMUNITY',
      'communities',
      commId,
      { status: row.status },
      { status: newStatus },
    );

    res.json({ success: true, data: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

// ── POST /admin/communities/:id/rotate-code ───────────────────
router.post('/communities/:id/rotate-code', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const commId = req.params['id']!;
    const newCode = generateInviteCode(6);
    const updated = await query(
      `UPDATE communities SET invite_code = $2, updated_at = NOW() WHERE id = $1 RETURNING *`,
      [commId, newCode],
    );
    if (updated.rows.length === 0) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Community not found' } });
      return;
    }
    await logAdminAction(req.user!.sub, 'ROTATE_COMMUNITY_CODE', 'communities', commId, null, { invite_code: newCode });
    res.json({ success: true, data: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

// ── GET /admin/reports & PATCH /admin/reports/:id ─────────────
router.get('/reports', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const resRep = await query(
      `SELECT r.*,
              rep.name AS reporter_name, rep.email AS reporter_email,
              tgt.name AS reported_name, tgt.email AS reported_email, tgt.is_active AS reported_is_active
       FROM reports r
       JOIN users rep ON rep.id = r.reporter_id
       JOIN users tgt ON tgt.id = r.reported_id
       ORDER BY CASE WHEN r.status IN ('pending','investigating') THEN 0 ELSE 1 END, r.created_at DESC
       LIMIT 100`,
    );
    res.json({ success: true, data: resRep.rows });
  } catch (err) {
    next(err);
  }
});

router.patch('/reports/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const repId = req.params['id']!;
    const { status, resolution_note } = z.object({
      status: z.enum(['pending', 'investigating', 'reviewed', 'resolved', 'dismissed']),
      resolution_note: z.string().max(500).optional(),
    }).parse(req.body);

    const updated = await query(
      `UPDATE reports
       SET status = $2, resolution_note = $3, resolved_by = $4, resolved_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [repId, status, resolution_note?.trim() || null, req.user!.sub],
    );
    if (updated.rows.length === 0) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Report not found' } });
      return;
    }

    await logAdminAction(req.user!.sub, 'UPDATE_REPORT', 'reports', repId, null, { status, resolution_note });
    res.json({ success: true, data: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

// ── GET /admin/sos-log & PATCH /admin/sos-log/:id/resolve ──────
router.get('/sos-log', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const resSos = await query(
      `SELECT s.id, s.user_id, s.trip_id, s.resolved, s.resolved_at, s.created_at,
              ST_Y(s.location::geometry) AS lat,
              ST_X(s.location::geometry) AS lng,
              u.name AS user_name, u.email AS user_email,
              t.origin_label, t.dest_label, t.status AS trip_status,
              (SELECT json_agg(json_build_object('name', ec.name, 'phone', ec.phone, 'relation', ec.relation))
               FROM emergency_contacts ec WHERE ec.user_id = s.user_id) AS emergency_contacts
       FROM sos_alerts s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN trips t ON t.id = s.trip_id
       ORDER BY s.resolved ASC, s.created_at DESC
       LIMIT 100`,
    );
    res.json({ success: true, data: resSos.rows });
  } catch (err) {
    next(err);
  }
});

router.patch('/sos-log/:id/resolve', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const sosId = req.params['id']!;
    const updated = await query(
      `UPDATE sos_alerts SET resolved = TRUE, resolved_at = NOW() WHERE id = $1 RETURNING *`,
      [sosId],
    );
    if (updated.rows.length === 0) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'SOS alert not found' } });
      return;
    }

    await logAdminAction(req.user!.sub, 'RESOLVE_SOS', 'sos_alerts', sosId, { resolved: false }, { resolved: true });
    res.json({ success: true, data: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

// ── GET /admin/config & PATCH /admin/config ───────────────────
router.get('/config', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const cfgRes = await query(`SELECT key, value, description, updated_at FROM app_config ORDER BY key ASC`);
    res.json({ success: true, data: cfgRes.rows });
  } catch (err) {
    next(err);
  }
});

router.patch('/config', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { key, value } = z.object({
      key: z.string().min(1).max(100),
      value: z.string().max(200),
    }).parse(req.body);

    const prevRes = await query<{ value: string }>(`SELECT value FROM app_config WHERE key = $1`, [key]);
    const updated = await query(
      `INSERT INTO app_config (key, value)
       VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()
       RETURNING *`,
      [key, value],
    );

    await logAdminAction(
      req.user!.sub,
      'UPDATE_CONFIG',
      'app_config',
      key,
      { value: prevRes.rows[0]?.value ?? null },
      { value },
    );
    res.json({ success: true, data: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

// ── GET /admin/audit-log ──────────────────────────────────────
router.get('/audit-log', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const resAudit = await query(
      `SELECT a.*, u.name AS admin_name, u.email AS admin_email
       FROM admin_audit_log a
       LEFT JOIN users u ON u.id = a.admin_id
       ORDER BY a.created_at DESC
       LIMIT 60`,
    );
    res.json({ success: true, data: resAudit.rows });
  } catch (err) {
    next(err);
  }
});

export default router;
