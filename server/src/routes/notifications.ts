import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '~/middleware/authenticate';
import { query } from '~/db/pool';

const router = Router();
router.use(authenticate);

// ── GET /notifications ────────────────────────────────────────
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.sub;
    const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit ?? '30'), 10)));

    const [itemsRes, countRes] = await Promise.all([
      query(
        `SELECT id, user_id, type, title, body, data, is_read, created_at
         FROM user_notifications
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT $2`,
        [userId, limit],
      ),
      query<{ count: string }>(
        `SELECT COUNT(*) AS count FROM user_notifications WHERE user_id = $1 AND is_read = FALSE`,
        [userId],
      ),
    ]);

    res.json({
      success: true,
      data: {
        items: itemsRes.rows,
        unread_count: parseInt(countRes.rows[0]?.count ?? '0', 10),
      },
    });
  } catch (err) {
    next(err);
  }
});

// ── PATCH /notifications/:id/read ─────────────────────────────
router.patch('/:id/read', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.sub;
    const updated = await query(
      `UPDATE user_notifications SET is_read = TRUE
       WHERE id = $1 AND user_id = $2
       RETURNING id, is_read`,
      [req.params['id'], userId],
    );
    if (updated.rows.length === 0) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Notification not found' } });
      return;
    }
    res.json({ success: true, data: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

// ── POST /notifications/read-all ──────────────────────────────
router.post('/read-all', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.sub;
    await query(
      `UPDATE user_notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE`,
      [userId],
    );
    res.json({ success: true, data: { updated: true } });
  } catch (err) {
    next(err);
  }
});

export default router;
