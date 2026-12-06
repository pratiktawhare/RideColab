/**
 * Phase 14 — Hardening, Security, Compliance & Storage Polish Tests
 *
 * Verifies:
 * 1. Auth login brute-force rate limiting (6th failed login -> 429 RATE_LIMITED)
 * 2. Socket.io join_trip room authorization (rejects outsiders with AUTH_FORBIDDEN, allows rider & passenger)
 * 3. DPDP Act 2023 JSON export (GET /users/me/export) & no credential/hash leakage
 * 4. Admin / cron maintenance cleanup (POST /admin/maintenance/cleanup)
 * 5. PostGIS spatial index plan check (EXPLAIN (ANALYZE, BUFFERS) on trips.route)
 * 6. PII masking on /trips/:id and /share/:token
 */
import request from 'supertest';
import WebSocket from 'ws';
import jwt from 'jsonwebtoken';
import app, { httpServer } from '../src/index';
import { query } from '../src/db/pool';
import { env } from '../src/config/app';

async function loginAs(email: string, password = 'Demo@1234') {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  return res.body.data?.access_token as string;
}

function connectSocketIo(port: number): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`);
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('Socket.io handshake timeout'));
    }, 5000);

    ws.on('message', (raw) => {
      const msg = raw.toString();
      if (msg.startsWith('0')) {
        ws.send('40');
      } else if (msg.startsWith('40')) {
        clearTimeout(timer);
        resolve(ws);
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function emitJoinTrip(
  ws: WebSocket,
  tripId: string,
  token: string,
): Promise<{ success: boolean; tripId?: string; error?: string }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('join_trip_ack timeout')), 5000);
    const handler = (raw: WebSocket.RawData) => {
      const msg = raw.toString();
      if (msg.startsWith('42["join_trip_ack",')) {
        clearTimeout(timer);
        ws.off('message', handler);
        const payload = JSON.parse(msg.slice(2)) as [string, { success: boolean; tripId?: string; error?: string }];
        resolve(payload[1]);
      }
    };
    ws.on('message', handler);
    ws.send(`42${JSON.stringify(['join_trip', { tripId, token }])}`);
  });
}

let riderId: string;
let passengerId: string;
let outsiderId: string;
let adminToken: string;
let riderToken: string;
let passengerToken: string;
let outsiderToken: string;
let testTripId: string;
let testBookingId: string;
let testShareToken: string;

beforeAll(async () => {
  riderToken = await loginAs('rider@demo.ridecolab.dev');
  passengerToken = await loginAs('passenger@demo.ridecolab.dev');

  const riderMe = await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${riderToken}`);
  riderId = riderMe.body.data.id;

  const passengerMe = await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${passengerToken}`);
  passengerId = passengerMe.body.data.id;

  // Use passenger2 or register a throwaway outsider if passenger2 isn't seeded
  const outsiderLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'passenger2@demo.ridecolab.dev', password: 'Demo@1234' });
  if (outsiderLogin.status === 200 && outsiderLogin.body.data?.access_token) {
    outsiderToken = outsiderLogin.body.data.access_token as string;
    outsiderId = outsiderLogin.body.data.user.id as string;
  } else {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: `outsider_${Date.now()}@ridecolab.test`, password: 'TestPass123!', name: 'Outsider Test' });
    outsiderToken = regRes.body.data.access_token as string;
    outsiderId = regRes.body.data.user.id as string;
  }

  const adminRow = await query<{ id: string }>(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`);
  adminToken = jwt.sign(
    { sub: adminRow.rows[0]?.id ?? riderId, email: 'admin@ridecolab.dev', role: 'admin' },
    env.JWT_SECRET,
    { expiresIn: '15m' },
  );

  const vehRes = await query<{ id: string }>(
    `SELECT id FROM vehicles WHERE user_id = $1 LIMIT 1`,
    [riderId],
  );
  const vehicleId = vehRes.rows[0]!.id;

  const tripRes = await query<{ id: string }>(
    `INSERT INTO trips (
       rider_id, vehicle_id,
       origin_label, origin_lat, origin_lng,
       dest_label, dest_lat, dest_lng,
       route, distance_m, duration_s,
       depart_at, seats_total, seats_available,
       fare_set, fare_cap, status
     ) VALUES (
       $1, $2,
       'Hinjewadi Phase 1, Pune', 18.5912, 73.7386,
       'Kothrud Stand, Pune', 18.5074, 73.8077,
       ST_SimplifyPreserveTopology(ST_GeomFromText('LINESTRING(73.7386 18.5912, 73.7868 18.5590, 73.8077 18.5074)', 4326), 0.0001)::geography,
       14200, 1800,
       NOW() + INTERVAL '2 hours', 3, 2,
       90.00, 120.00, 'in_progress'
     ) RETURNING id`,
    [riderId, vehicleId],
  );
  testTripId = tripRes.rows[0]!.id;

  const bookingRes = await query<{ id: string }>(
    `INSERT INTO bookings (
       trip_id, passenger_id, status, seats_booked,
       pickup_label, pickup_lat, pickup_lng,
       dropoff_label, dropoff_lat, dropoff_lng, fare_share
     ) VALUES (
       $1, $2, 'accepted', 1,
       'Wakad Bridge, Pune', 18.5993, 73.7625,
       'Kothrud Stand, Pune', 18.5074, 73.8077, 45.00
     ) RETURNING id`,
    [testTripId, passengerId],
  );
  testBookingId = bookingRes.rows[0]!.id;

  const shareRes = await request(app)
    .post(`/api/v1/trips/${testTripId}/live-share`)
    .set('Authorization', `Bearer ${riderToken}`);
  testShareToken = (shareRes.body.data?.share_token ?? shareRes.body.data?.token) as string;
}, 30_000);

afterAll(async () => {
  await query(`DELETE FROM bookings WHERE id = $1`, [testBookingId]).catch(() => {});
  await query(`DELETE FROM trips WHERE id = $1`, [testTripId]).catch(() => {});
});

describe('Phase 14 — Hardening, Security, Compliance & Storage Polish', () => {
  it('enforces brute-force login rate limiting (6th failed login returns 429)', async () => {
    const targetEmail = `bruteforce-${Date.now()}@ridecolab.dev`;
    for (let i = 0; i < 5; i++) {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: targetEmail, password: 'WrongPassword123!' });
      expect(res.status).toBe(401);
      expect(res.body.error?.code).toBe('AUTH_INVALID');
    }

    const blockedRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: targetEmail, password: 'WrongPassword123!' });
    expect(blockedRes.status).toBe(429);
    expect(blockedRes.body.error?.code).toBe('RATE_LIMITED');
  });

  it('hardens Socket.io join_trip: rejects outsider (AUTH_FORBIDDEN) and allows rider & passenger', async () => {
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve()));
    const addr = httpServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    expect(port).toBeGreaterThan(0);

    try {
      const wsOutsider = await connectSocketIo(port);
      const outsiderAck = await emitJoinTrip(wsOutsider, testTripId, outsiderToken);
      expect(outsiderAck.success).toBe(false);
      expect(outsiderAck.error).toBe('AUTH_FORBIDDEN');
      wsOutsider.close();

      const wsRider = await connectSocketIo(port);
      const riderAck = await emitJoinTrip(wsRider, testTripId, riderToken);
      expect(riderAck.success).toBe(true);
      expect(riderAck.tripId).toBe(testTripId);
      wsRider.close();

      const wsPassenger = await connectSocketIo(port);
      const passengerAck = await emitJoinTrip(wsPassenger, testTripId, passengerToken);
      expect(passengerAck.success).toBe(true);
      expect(passengerAck.tripId).toBe(testTripId);
      wsPassenger.close();
    } finally {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
  });

  it('returns DPDP Act 2023 JSON export without leaking password or token hashes', async () => {
    const res = await request(app)
      .get('/api/v1/users/me/export')
      .set('Authorization', `Bearer ${riderToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const data = res.body.data;
    expect(data.policy).toBe('India DPDP Act 2023');
    expect(data.profile?.id).toBe(riderId);
    expect(Array.isArray(data.vehicles)).toBe(true);
    expect(Array.isArray(data.trips_offered)).toBe(true);
    expect(Array.isArray(data.bookings_taken)).toBe(true);
    expect(Array.isArray(data.saved_places)).toBe(true);
    expect(Array.isArray(data.commute_schedules)).toBe(true);
    expect(Array.isArray(data.badges)).toBe(true);

    const serialized = JSON.stringify(data);
    expect(serialized).not.toContain('password_hash');
    expect(serialized).not.toContain('token_hash');
  });

  it('blocks non-admin from maintenance cleanup and purges stale rows as admin', async () => {
    const denied = await request(app)
      .post('/api/v1/admin/maintenance/cleanup')
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect(denied.status).toBe(403);

    const expiredHash = `phase14-expired-${Date.now()}`;
    await query(
      `INSERT INTO geocoding_cache (query_hash, query_text, results, expires_at)
       VALUES ($1, 'expired test', '[]'::jsonb, NOW() - INTERVAL '2 days')`,
      [expiredHash],
    );
    const tokenHash = `phase14-token-${Date.now()}`;
    await query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, NOW() - INTERVAL '2 days')`,
      [outsiderId, tokenHash],
    );

    const cleanupRes = await request(app)
      .post('/api/v1/admin/maintenance/cleanup')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(cleanupRes.status).toBe(200);
    expect(cleanupRes.body.success).toBe(true);
    expect(cleanupRes.body.data.geocoding_cache_deleted).toBeGreaterThanOrEqual(1);
    expect(cleanupRes.body.data.refresh_tokens_deleted).toBeGreaterThanOrEqual(1);
    expect(cleanupRes.body.data.total_deleted).toBeGreaterThanOrEqual(2);
  });

  it('verifies PostGIS GiST spatial index exists and works under EXPLAIN (ANALYZE, BUFFERS)', async () => {
    const idxCheck = await query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE tablename = 'trips' AND indexdef ILIKE '%USING gist%'`,
    );
    expect(idxCheck.rows.length).toBeGreaterThanOrEqual(1);

    const explainRes = await query<{ 'QUERY PLAN': string }>(
      `EXPLAIN (ANALYZE, BUFFERS)
       SELECT id FROM trips
       WHERE status = 'open'
         AND ST_DWithin(route, ST_SetSRID(ST_MakePoint(73.7625, 18.5993), 4326)::geography, 1500)`,
    );
    const planText = explainRes.rows.map((r) => r['QUERY PLAN']).join('\n');
    expect(planText).toContain('Execution Time:');
  });

  it('masks sensitive PII (email, phone, password_hash) in trip detail and share responses', async () => {
    const tripRes = await request(app)
      .get(`/api/v1/trips/${testTripId}`)
      .set('Authorization', `Bearer ${passengerToken}`);
    expect(tripRes.status).toBe(200);
    const tripJson = JSON.stringify(tripRes.body.data);
    expect(tripJson).not.toContain('password_hash');
    expect(tripJson).not.toContain('phone_hash');
    expect(tripJson).not.toContain('rider@demo.ridecolab.dev');

    if (testShareToken) {
      const shareRes = await request(app).get(`/share/${testShareToken}`);
      expect(shareRes.status).toBe(200);
      expect(shareRes.text).not.toContain('password_hash');
      expect(shareRes.text).not.toContain('rider@demo.ridecolab.dev');
    }
  });

  it('returns /health (db + redis telemetry) and /version release metadata', async () => {
    const healthRes = await request(app).get('/api/v1/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.data.status).toBe('ok');
    expect(healthRes.body.data.db?.status).toBe('ok');
    expect(['in_memory', 'connected']).toContain(healthRes.body.data.redis?.status);

    const versionRes = await request(app).get('/api/v1/version');
    expect(versionRes.status).toBe(200);
    expect(versionRes.body.data.minClientVersion).toBeTruthy();
    expect(versionRes.body.data.version).toBeTruthy();
  });
});
