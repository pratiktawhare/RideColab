// ─────────────────────────────────────────────────────────────
// Savings & Badges routes
//   GET /users/me/savings  — my savings summary (JWT)
//   GET /users/me/badges   — earned & progress badges (JWT)
// ─────────────────────────────────────────────────────────────
import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '~/middleware/authenticate';
import { getSavings } from '~/services/savings';
import { evaluateAndGetBadges } from '~/services/badges';

const router = Router();

// GET /users/me/savings
router.get('/users/me/savings', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const summary = await getSavings(req.user!.sub);
    res.json({ success: true, data: summary });
  } catch (err) {
    next(err);
  }
});

// GET /users/me/badges
router.get('/users/me/badges', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await evaluateAndGetBadges(req.user!.sub);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

export default router;
