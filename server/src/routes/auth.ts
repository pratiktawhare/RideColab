import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import passport from 'passport';
import { Strategy as GoogleStrategy, Profile } from 'passport-google-oauth20';
import {
  registerUser,
  loginUser,
  refreshTokens,
  logoutUser,
  upsertGoogleUser,
} from '~/services/auth';
import { authenticate } from '~/middleware/authenticate';
import { env } from '~/config/app';
import { logger } from '~/utils/logger';

const router = Router();

// ─── Brute-force rate limiters ────────────────────────────────

const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  keyGenerator: (req) => {
    const email = typeof (req.body as { email?: unknown })?.email === 'string'
      ? (req.body as { email: string }).email.toLowerCase().trim()
      : 'no-email';
    return `login:${req.ip ?? 'local'}:${email}`;
  },
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many failed login attempts. Please try again in 15 minutes.',
    },
  },
});

const registerRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many registration attempts from this IP. Please try again later.',
    },
  },
});

// ─── Zod schemas ─────────────────────────────────────────────

const RegisterSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  name: z.string().min(1).max(100),
  language: z.enum(['en', 'hi', 'mr']).optional(),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const RefreshSchema = z.object({
  refresh_token: z.string().min(1),
});

// ─── Google Strategy ─────────────────────────────────────────

const isGoogleOAuthConfigured = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

if (isGoogleOAuthConfigured) {
  passport.use(
    new GoogleStrategy(
      {
        clientID: env.GOOGLE_CLIENT_ID!,
        clientSecret: env.GOOGLE_CLIENT_SECRET!,
        callbackURL: env.GOOGLE_CALLBACK_URL ?? `http://localhost:${env.PORT}/api/v1/auth/google/callback`,
      },
      async (_accessToken, _refreshToken, profile: Profile, done) => {
        try {
          const email = profile.emails?.[0]?.value;
          const name = profile.displayName ?? profile.emails?.[0]?.value ?? 'Google User';
          if (!email) return done(new Error('No email from Google'), false);

          const result = await upsertGoogleUser({ googleId: profile.id, email, name });
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          done(null, result as any);
        } catch (err) {
          done(err as Error, false);
        }
      },
    ),
  );
} else {
  logger.warn('Google OAuth strategy skipped (GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET not set)');
}

// ─────────────────────────────────────────────────────────────
// POST /auth/register
// ─────────────────────────────────────────────────────────────

/**
 * @swagger
 * /auth/register:
 *   post:
 *     summary: Create a new account
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password, name]
 *             properties:
 *               email: { type: string, format: email }
 *               password: { type: string, minLength: 8 }
 *               name: { type: string }
 *               language: { type: string, enum: [en, hi, mr] }
 *     responses:
 *       201:
 *         description: Account created
 *       409:
 *         description: Email already registered
 */
router.post('/register', registerRateLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = RegisterSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid input', details: body.error.flatten() } });
      return;
    }

    const result = await registerUser(body.data);
    res.status(201).json({
      success: true,
      data: {
        user: result.user,
        access_token: result.accessToken,
        refresh_token: result.refreshToken,
      },
    });
  } catch (err: unknown) {
    const e = err as { code?: string; status?: number; message?: string };
    if (e.code === 'AUTH_EMAIL_EXISTS') {
      res.status(409).json({ success: false, error: { code: e.code, message: e.message } });
      return;
    }
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────
// POST /auth/login
// ─────────────────────────────────────────────────────────────

/**
 * @swagger
 * /auth/login:
 *   post:
 *     summary: Login
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email: { type: string }
 *               password: { type: string }
 *     responses:
 *       200:
 *         description: Login successful
 *       401:
 *         description: Invalid credentials
 */
router.post('/login', loginRateLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = LoginSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid input', details: body.error.flatten() } });
      return;
    }

    const result = await loginUser(body.data.email, body.data.password);
    res.json({
      success: true,
      data: {
        user: result.user,
        access_token: result.accessToken,
        refresh_token: result.refreshToken,
      },
    });
  } catch (err: unknown) {
    const e = err as { code?: string; status?: number };
    if (e.code === 'AUTH_INVALID') {
      res.status(401).json({ success: false, error: { code: 'AUTH_INVALID', message: 'Invalid email or password' } });
      return;
    }
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────
// POST /auth/refresh
// ─────────────────────────────────────────────────────────────

/**
 * @swagger
 * /auth/refresh:
 *   post:
 *     summary: Rotate refresh token
 *     tags: [Auth]
 */
router.post('/refresh', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = RefreshSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'refresh_token required' } });
      return;
    }

    const tokens = await refreshTokens(body.data.refresh_token);
    res.json({ success: true, data: { access_token: tokens.accessToken, refresh_token: tokens.refreshToken } });
  } catch (err: unknown) {
    const e = err as { code?: string };
    if (e.code === 'AUTH_INVALID_TOKEN') {
      res.status(401).json({ success: false, error: { code: 'AUTH_INVALID_TOKEN', message: 'Invalid or expired refresh token' } });
      return;
    }
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────
// POST /auth/logout
// ─────────────────────────────────────────────────────────────

/**
 * @swagger
 * /auth/logout:
 *   post:
 *     summary: Logout (revoke refresh token)
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 */
router.post('/logout', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const refreshToken = req.body?.refresh_token as string | undefined;
    await logoutUser(req.user!.sub, refreshToken);
    res.json({ success: true, data: { message: 'Logged out' } });
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────
// POST /auth/consent
// ─────────────────────────────────────────────────────────────

/**
 * @swagger
 * /auth/consent:
 *   post:
 *     summary: Record user consent (required before any action)
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 */
router.post('/consent', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { query: dbQuery } = await import('~/db/pool');
    await dbQuery(
      'UPDATE users SET consent_given_at = NOW() WHERE id = $1 AND consent_given_at IS NULL',
      [req.user!.sub],
    );
    res.json({ success: true, data: { message: 'Consent recorded' } });
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────
// GET /auth/google  — initiate Google OAuth
// ─────────────────────────────────────────────────────────────

const requireGoogleOAuth = (_req: Request, res: Response, next: NextFunction): void => {
  if (!isGoogleOAuthConfigured) {
    res.status(503).json({
      success: false,
      error: { code: 'OAUTH_NOT_CONFIGURED', message: 'Google OAuth is not configured on this server' },
    });
    return;
  }
  next();
};

router.get(
  '/google',
  requireGoogleOAuth,
  passport.authenticate('google', { scope: ['profile', 'email'], session: false }),
);

// ─────────────────────────────────────────────────────────────
// GET /auth/google/callback
// ─────────────────────────────────────────────────────────────

router.get(
  '/google/callback',
  requireGoogleOAuth,
  passport.authenticate('google', { session: false, failureRedirect: '/auth/google/error' }),
  (req: Request, res: Response) => {
    const result = (req.user as unknown) as { accessToken: string; refreshToken: string };
    // In production: redirect to app deep link or admin URL with token
    // For now: return JSON (client picks it up via in-app browser)
    res.json({
      success: true,
      data: {
        access_token: result.accessToken,
        refresh_token: result.refreshToken,
      },
    });
  },
);

router.get('/google/error', (_req, res) => {
  res.status(401).json({ success: false, error: { code: 'GOOGLE_AUTH_FAILED', message: 'Google authentication failed' } });
});

// ─────────────────────────────────────────────────────────────
// POST /auth/google/id-token
// Mobile-friendly: client sends Google ID token; server verifies
// and returns RideColab JWT pair. No redirect URI needed.
// ─────────────────────────────────────────────────────────────

/**
 * @swagger
 * /auth/google/id-token:
 *   post:
 *     summary: Exchange a Google ID token for RideColab JWTs
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [id_token]
 *             properties:
 *               id_token: { type: string }
 *     responses:
 *       200:
 *         description: Login/register success
 *       401:
 *         description: Invalid Google token
 */
router.post('/google/id-token', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id_token } = req.body as { id_token?: string };
    if (!id_token) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'id_token is required' } });
      return;
    }

    // Verify with Google's tokeninfo endpoint
    const verifyRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(id_token)}`);
    if (!verifyRes.ok) {
      res.status(401).json({ success: false, error: { code: 'GOOGLE_AUTH_FAILED', message: 'Invalid Google token' } });
      return;
    }

    const payload = await verifyRes.json() as {
      sub?: string;
      email?: string;
      name?: string;
      aud?: string;
      error_description?: string;
    };

    if (payload.error_description || !payload.sub || !payload.email) {
      res.status(401).json({ success: false, error: { code: 'GOOGLE_AUTH_FAILED', message: 'Invalid Google token payload' } });
      return;
    }

    // Optional: verify the token is for our app
    if (env.GOOGLE_CLIENT_ID && payload.aud !== env.GOOGLE_CLIENT_ID) {
      logger.warn({ aud: payload.aud }, 'Google token audience mismatch');
      res.status(401).json({ success: false, error: { code: 'GOOGLE_AUTH_FAILED', message: 'Token audience mismatch' } });
      return;
    }

    const result = await upsertGoogleUser({
      googleId: payload.sub,
      email: payload.email,
      name: payload.name ?? payload.email!.split('@')[0] ?? 'Google User',
    });

    res.json({
      success: true,
      data: {
        user: result.user,
        access_token: result.accessToken,
        refresh_token: result.refreshToken,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
