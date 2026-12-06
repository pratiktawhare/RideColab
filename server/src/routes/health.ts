import { Router, Request, Response } from 'express';
import { APP_NAME, env } from '~/config/app';
import { cache } from '~/db/cache';

const router = Router();

// Track server start time for cold-start measurement
const serverStartTime = Date.now();

/**
 * @swagger
 * /health:
 *   get:
 *     summary: Server liveness probe
 *     tags: [System]
 *     responses:
 *       200:
 *         description: Server is healthy
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: object
 *                   properties:
 *                     status:
 *                       type: string
 *                     app:
 *                       type: string
 *                     version:
 *                       type: string
 *                     ts:
 *                       type: string
 *                     uptime_s:
 *                       type: number
 *                     cold_start_ms:
 *                       type: number
 */
router.get('/health', async (_req: Request, res: Response) => {
  const now = Date.now();

  // DB connectivity check
  let db: { status: string; postgis?: string } = { status: 'unconfigured' };
  try {
    const { pool } = await import('~/db/pool');
    const result = await pool.query<{ version: string }>('SELECT PostGIS_Version() AS version');
    db = { status: 'ok', postgis: result.rows[0]?.version ?? 'unknown' };
  } catch (err) {
    db = { status: 'error' };
  }

  // Redis / cache connectivity check
  let redis: { status: string } = {
    status: env.REDIS_URL && env.REDIS_TOKEN ? 'configured' : 'in_memory',
  };
  try {
    await cache.exists('health:probe');
    if (env.REDIS_URL && env.REDIS_TOKEN) {
      redis = { status: 'connected' };
    }
  } catch {
    redis = { status: 'fallback_in_memory' };
  }

  res.json({
    success: true,
    data: {
      status: 'ok',
      app: APP_NAME,
      version: env.APP_VERSION,
      ts: new Date().toISOString(),
      uptime_s: Math.floor(process.uptime()),
      cold_start_ms: now - serverStartTime,
      db,
      redis,
    },
  });
});


/**
 * @swagger
 * /version:
 *   get:
 *     summary: Latest app version info
 *     tags: [System]
 *     responses:
 *       200:
 *         description: Version information
 */
router.get('/version', (_req: Request, res: Response) => {
  res.json({
    success: true,
    data: {
      version: env.LATEST_CLIENT_VERSION,
      minClientVersion: env.MIN_CLIENT_VERSION,
      apkUrl: env.APK_DOWNLOAD_URL || null,
      otaChannel: env.NODE_ENV === 'production' ? 'production' : 'preview',
    },
  });
});

export default router;
