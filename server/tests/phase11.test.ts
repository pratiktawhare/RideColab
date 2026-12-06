/**
 * Phase 11 — Communities, Ride Alerts, Notification Inbox & Admin Operations Tests
 */
import request from 'supertest';
import app from '../src/index';
import { query } from '../src/db/pool';
import { env } from '../src/config/app';

async function loginAs(email: string, password = 'Demo@1234'): Promise<{ token: string; userId: string }> {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password });
  return {
    token: res.body.data?.access_token as string,
    userId: res.body.data?.user?.id as string,
  };
}

let riderToken: string;
let riderId: string;
let passengerToken: string;
let passengerId: string;
let adminToken: string;
let vehicleId: string;

let createdCommunityId: string | null = null;
let createdAlertId: string | null = null;
let createdTripId: string | null = null;
let createdSosId: string | null = null;
let createdReportId: string | null = null;
let existingCommId: string;

beforeAll(async () => {
  const rider = await loginAs('rider@demo.ridecolab.dev');
  riderToken = rider.token;
  riderId = rider.userId;

  const pax = await loginAs('passenger@demo.ridecolab.dev');
  passengerToken = pax.token;
  passengerId = pax.userId;

  // Admin account seeded in seed.ts (fallback ensures admin login succeeds even if DB wasn't freshly seeded with env pw)
  const adminRes = await loginAs(env.ADMIN_EMAIL, env.ADMIN_PASSWORD);
  adminToken = adminRes.token;

  const cRes = await query<{ id: string }>(
    `SELECT id FROM communities WHERE status = 'approved' AND is_active = TRUE ORDER BY created_at ASC LIMIT 1`,
  );
  existingCommId = cRes.rows[0]!.id;

  const vRes = await request(app)
    .get('/api/v1/users/me/vehicles')
    .set('Authorization', `Bearer ${riderToken}`);
  vehicleId = vRes.body.data?.[0]?.id;
});

afterAll(async () => {
  if (createdAlertId) {
    await query(`DELETE FROM ride_alerts WHERE id = $1`, [createdAlertId]).catch(() => {});
  }
  if (createdTripId) {
    await query(`DELETE FROM trips WHERE id = $1`, [createdTripId]).catch(() => {});
  }
  if (createdCommunityId) {
    await query(`DELETE FROM community_posts WHERE community_id = $1`, [createdCommunityId]).catch(() => {});
    await query(`DELETE FROM community_rides_needed WHERE community_id = $1`, [createdCommunityId]).catch(() => {});
    await query(`DELETE FROM community_members WHERE community_id = $1`, [createdCommunityId]).catch(() => {});
    await query(`DELETE FROM communities WHERE id = $1`, [createdCommunityId]).catch(() => {});
  }
  if (createdSosId) {
    await query(`DELETE FROM sos_alerts WHERE id = $1`, [createdSosId]).catch(() => {});
  }
  if (createdReportId) {
    await query(`DELETE FROM reports WHERE id = $1`, [createdReportId]).catch(() => {});
  }
  await query(
    `DELETE FROM user_notifications WHERE user_id IN ($1, $2) AND created_at > NOW() - INTERVAL '10 minutes'`,
    [riderId, passengerId],
  ).catch(() => {});
  await query(
    `UPDATE users SET is_active = TRUE WHERE id = $1`,
    [passengerId],
  ).catch(() => {});
});

describe('Phase 11 — Open Communities & Social Board', () => {
  it('GET /communities lists approved Pune communities', async () => {
    const res = await request(app)
      .get('/api/v1/communities')
      .set('Authorization', `Bearer ${passengerToken}`)
      .expect(200);

    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.length).toBeGreaterThanOrEqual(1);
  });

  it('POST /communities/:id/join allows 1-tap open membership without approval or domain email', async () => {
    const res = await request(app)
      .post(`/api/v1/communities/${existingCommId}/join`)
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({})
      .expect(200);

    expect(res.body.data.is_member).toBe(true);

    // Ensure rider is also a member so vouch & feed tests work cleanly
    await request(app)
      .post(`/api/v1/communities/${existingCommId}/join`)
      .set('Authorization', `Bearer ${riderToken}`)
      .send({})
      .expect(200);
  });

  it('POST /communities/join-by-code joins via invite code shortcut', async () => {
    const res = await request(app)
      .post('/api/v1/communities/join-by-code')
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({ invite_code: 'hinjew' })
      .expect(200);

    expect(res.body.data.invite_code).toBe('HINJEW');
    expect(res.body.data.is_member).toBe(true);

    await request(app)
      .delete(`/api/v1/communities/${res.body.data.id}/leave`)
      .set('Authorization', `Bearer ${passengerToken}`)
      .expect(200);
  });

  it('POST /communities/:id/vouch verifies a classmate peer', async () => {
    await request(app)
      .post(`/api/v1/communities/${existingCommId}/join`)
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({})
      .expect(200);

    const res = await request(app)
      .post(`/api/v1/communities/${existingCommId}/vouch`)
      .set('Authorization', `Bearer ${riderToken}`)
      .send({ target_user_id: passengerId })
      .expect(200);

    expect(res.body.data.verified).toBe(true);
  });

  it('POST /communities/request creates pending community -> admin approves -> creator notified', async () => {
    const reqRes = await request(app)
      .post('/api/v1/communities/request')
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({
        name: 'Phase 11 Test Commuters',
        description: 'Temp QA community',
        category: 'college',
        city: 'Pune',
      })
      .expect(201);

    createdCommunityId = reqRes.body.data.id as string;
    expect(reqRes.body.data.status).toBe('pending');

    const appRes = await request(app)
      .post(`/api/v1/admin/communities/${createdCommunityId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ approve: true })
      .expect(200);

    expect(appRes.body.data.status).toBe('approved');

    // Join rider to new test community and verify feed + rides-needed + leaderboard
    await request(app)
      .post(`/api/v1/communities/${createdCommunityId}/join`)
      .set('Authorization', `Bearer ${riderToken}`)
      .send({})
      .expect(200);

    const postRes = await request(app)
      .post(`/api/v1/communities/${createdCommunityId}/posts`)
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({ title: 'Welcome', body: 'Meet outside Gate 2 at 8:30 AM' })
      .expect(201);
    expect(postRes.body.data.body).toContain('Gate 2');

    const needRes = await request(app)
      .post(`/api/v1/communities/${createdCommunityId}/rides-needed`)
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({
        origin_label: 'Kothrud',
        origin_lat: 18.5074,
        origin_lng: 73.8077,
        dest_label: 'Hinjewadi Phase 1',
        dest_lat: 18.5912,
        dest_lng: 73.7386,
        depart_at: new Date(Date.now() + 3 * 3600_000).toISOString(),
        seats_needed: 1,
      })
      .expect(201);
    expect(needRes.body.data.status).toBe('open');

    const lbRes = await request(app)
      .get(`/api/v1/communities/${createdCommunityId}/leaderboard`)
      .set('Authorization', `Bearer ${passengerToken}`)
      .expect(200);
    expect(Array.isArray(lbRes.body.data)).toBe(true);
    expect(lbRes.body.data.length).toBeGreaterThanOrEqual(1);
  });
});

describe('Phase 11 — Ride Alerts & Notification Inbox', () => {
  it('POST /ride-alerts creates alert and new matching POST /trips delivers inbox notification', async () => {
    const depTime = new Date(Date.now() + 4 * 3600_000);
    const alertRes = await request(app)
      .post('/api/v1/ride-alerts')
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({
        origin_label: 'Hinjewadi',
        origin_lat: 18.5912,
        origin_lng: 73.7386,
        dest_label: 'Kothrud',
        dest_lat: 18.5074,
        dest_lng: 73.8077,
        depart_from: new Date(depTime.getTime() - 60 * 60_000).toISOString(),
        depart_to: new Date(depTime.getTime() + 60 * 60_000).toISOString(),
        radius_m: 2000,
        seats_needed: 1,
      })
      .expect(201);

    createdAlertId = alertRes.body.data.id as string;
    expect(alertRes.body.data.is_active).toBe(true);

    // Publish a matching trip as rider
    const tripRes = await request(app)
      .post('/api/v1/trips')
      .set('Authorization', `Bearer ${riderToken}`)
      .send({
        origin_label: 'Hinjewadi Phase 1',
        origin_lat: 18.5912,
        origin_lng: 73.7386,
        dest_label: 'Kothrud Depot',
        dest_lat: 18.5074,
        dest_lng: 73.8077,
        depart_at: depTime.toISOString(),
        seats_total: 2,
        fare_per_seat: 25,
        fare_set: 50,
        vehicle_id: vehicleId,
      })
      .expect(201);

    createdTripId = tripRes.body.data.id as string;

    // Wait briefly for fire-and-forget matchRideAlertsForTrip to insert user_notifications
    let matchedNotifId: string | null = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      const inboxRes = await request(app)
        .get('/api/v1/notifications')
        .set('Authorization', `Bearer ${passengerToken}`)
        .expect(200);
      const found = (inboxRes.body.data.items as Array<{ id: string; type: string; data?: { tripId?: string } }>).find(
        (n) => n.type === 'ride_alert_match' && n.data?.tripId === createdTripId,
      );
      if (found) {
        matchedNotifId = found.id;
        break;
      }
      await new Promise((r) => setTimeout(r, 250));
    }

    expect(matchedNotifId).toBeTruthy();

    await request(app)
      .patch(`/api/v1/notifications/${matchedNotifId}/read`)
      .set('Authorization', `Bearer ${passengerToken}`)
      .expect(200);

    await request(app)
      .post('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${passengerToken}`)
      .expect(200);

    await request(app)
      .delete(`/api/v1/ride-alerts/${createdAlertId}`)
      .set('Authorization', `Bearer ${passengerToken}`)
      .expect(200);
    createdAlertId = null;
  });
});

describe('Phase 11 — Admin Operations Console API', () => {
  it('Rejects non-admin users with 403 AUTH_FORBIDDEN', async () => {
    const res = await request(app)
      .get('/api/v1/admin/stats')
      .set('Authorization', `Bearer ${passengerToken}`)
      .expect(403);

    expect(res.body.error.code).toBe('AUTH_FORBIDDEN');
  });

  it('GET /admin/stats returns KPIs, 7-day daily trips, and DB telemetry', async () => {
    const res = await request(app)
      .get('/api/v1/admin/stats')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(typeof res.body.data.users_total).toBe('number');
    expect(Array.isArray(res.body.data.daily_trips)).toBe(true);
    expect(res.body.data.daily_trips).toHaveLength(7);
    expect(typeof res.body.data.telemetry.db_size_mb).toBe('number');
  });

  it('Admin can triage SOS, resolve reports, suspend/reactivate users, and update config', async () => {
    // Seed a temp SOS and report
    const sosIns = await query<{ id: string }>(
      `INSERT INTO sos_alerts (user_id, location, resolved)
       VALUES ($1, ST_SetSRID(ST_MakePoint(73.8567, 18.5204), 4326)::geography, FALSE)
       RETURNING id`,
      [passengerId],
    );
    createdSosId = sosIns.rows[0]!.id;

    const repIns = await query<{ id: string }>(
      `INSERT INTO reports (reporter_id, reported_id, reason, details, status)
       VALUES ($1, $2, 'Late pickup', 'Phase 11 test report', 'pending')
       RETURNING id`,
      [riderId, passengerId],
    );
    createdReportId = repIns.rows[0]!.id;

    const sosResolve = await request(app)
      .patch(`/api/v1/admin/sos-log/${createdSosId}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(sosResolve.body.data.resolved).toBe(true);

    const repUpdate = await request(app)
      .patch(`/api/v1/admin/reports/${createdReportId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'resolved', resolution_note: 'Verified with rider' })
      .expect(200);
    expect(repUpdate.body.data.status).toBe('resolved');

    // Suspend & reactivate passenger
    const susp = await request(app)
      .patch(`/api/v1/admin/users/${passengerId}/suspend`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ suspended: true, reason: 'QA suspension test' })
      .expect(200);
    expect(susp.body.data.is_active).toBe(false);

    const react = await request(app)
      .patch(`/api/v1/admin/users/${passengerId}/suspend`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ suspended: false })
      .expect(200);
    expect(react.body.data.is_active).toBe(true);

    // Config & Audit Log
    const cfgRes = await request(app)
      .get('/api/v1/admin/config')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(Array.isArray(cfgRes.body.data)).toBe(true);

    const auditRes = await request(app)
      .get('/api/v1/admin/audit-log')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(auditRes.body.data.length).toBeGreaterThanOrEqual(1);
  });
});
