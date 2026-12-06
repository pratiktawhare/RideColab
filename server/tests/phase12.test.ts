/**
 * Phase 12 — Saved Places, Commute Schedules, Buddy Pools & Eco Badges Tests
 */
import request from 'supertest';
import app from '../src/index';
import { query } from '../src/db/pool';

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
let vehicleId: string;

let createdPlaceId: string | null = null;
let createdScheduleId: string | null = null;
let createdTripId: string | null = null;
let createdPoolId: string | null = null;
let createdCustomVehicleId: string | null = null;

beforeAll(async () => {
  const rider = await loginAs('rider@demo.ridecolab.dev');
  riderToken = rider.token;
  riderId = rider.userId;

  const pax = await loginAs('passenger@demo.ridecolab.dev');
  passengerToken = pax.token;
  passengerId = pax.userId;

  const vRes = await request(app)
    .get('/api/v1/users/me/vehicles')
    .set('Authorization', `Bearer ${riderToken}`);
  vehicleId = vRes.body.data?.[0]?.id;
});

afterAll(async () => {
  if (createdPlaceId) {
    await query(`DELETE FROM user_saved_places WHERE id = $1`, [createdPlaceId]).catch(() => {});
  }
  if (createdScheduleId) {
    await query(`DELETE FROM commute_schedules WHERE id = $1`, [createdScheduleId]).catch(() => {});
  }
  if (createdTripId) {
    await query(`DELETE FROM trips WHERE id = $1`, [createdTripId]).catch(() => {});
  }
  if (createdPoolId) {
    await query(`DELETE FROM pool_turn_logs WHERE pool_id = $1`, [createdPoolId]).catch(() => {});
    await query(`DELETE FROM carpool_pool_members WHERE pool_id = $1`, [createdPoolId]).catch(() => {});
    await query(`DELETE FROM carpool_pools WHERE id = $1`, [createdPoolId]).catch(() => {});
  }
  if (createdCustomVehicleId) {
    await query(`DELETE FROM vehicles WHERE id = $1`, [createdCustomVehicleId]).catch(() => {});
  }
});

describe('Phase 12 — Saved Places', () => {
  it('creates, lists, and deletes a Saved Place pin', async () => {
    const createRes = await request(app)
      .post('/api/v1/users/me/saved-places')
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({
        label: 'College',
        place_type: 'college',
        address_label: 'Zeal College, Narhe, Pune',
        lat: 18.4488,
        lng: 73.8256,
      })
      .expect(201);

    createdPlaceId = createRes.body.data.id as string;
    expect(createRes.body.data.label).toBe('College');
    expect(typeof createRes.body.data.lat).toBe('number');

    const listRes = await request(app)
      .get('/api/v1/users/me/saved-places')
      .set('Authorization', `Bearer ${passengerToken}`)
      .expect(200);

    expect(Array.isArray(listRes.body.data)).toBe(true);
    expect(listRes.body.data.some((p: { id: string }) => p.id === createdPlaceId)).toBe(true);

    await request(app)
      .delete(`/api/v1/users/me/saved-places/${createdPlaceId}`)
      .set('Authorization', `Bearer ${passengerToken}`)
      .expect(200);
    createdPlaceId = null;
  });
});

describe('Phase 12 — Smart Commute Schedules & Suggestions', () => {
  it('creates schedule and matches today open corridor trips via PostGIS', async () => {
    const istNow = new Date(Date.now() + 330 * 60_000);
    const istDow = istNow.getUTCDay();

    const schedRes = await request(app)
      .post('/api/v1/users/me/schedules')
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({
        label: 'Morning IT Park',
        role: 'passenger',
        origin_label: 'Hinjewadi Phase 1',
        origin_lat: 18.5912,
        origin_lng: 73.7386,
        dest_label: 'Kothrud Depot',
        dest_lat: 18.5074,
        dest_lng: 73.8077,
        depart_time: '08:30',
        days_of_week: [istDow],
        radius_m: 2000,
      })
      .expect(201);

    createdScheduleId = schedRes.body.data.id as string;

    const depTime = new Date(Date.now() + 2 * 3600_000).toISOString();
    const tripIns = await query<{ id: string }>(
      `INSERT INTO trips (
         rider_id, vehicle_id, origin_label, origin_lat, origin_lng,
         dest_label, dest_lat, dest_lng, route, depart_at,
         seats_total, seats_available, fare_cap, fare_set, fare_per_seat, status
       ) VALUES (
         $1, $2, 'Hinjewadi', 18.5912, 73.7386,
         'Kothrud', 18.5074, 73.8077,
         ST_GeomFromText('LINESTRING(73.7386 18.5912, 73.7868 18.5590, 73.8077 18.5074)', 4326)::geography,
         $3, 2, 2, 80, 50, 25, 'open'
       ) RETURNING id`,
      [riderId, vehicleId, depTime],
    );
    createdTripId = tripIns.rows[0]!.id;

    const sugRes = await request(app)
      .get('/api/v1/users/me/schedule-suggestions')
      .set('Authorization', `Bearer ${passengerToken}`)
      .expect(200);

    expect(Array.isArray(sugRes.body.data)).toBe(true);
    const foundSched = sugRes.body.data.find((s: { schedule_id: string }) => s.schedule_id === createdScheduleId);
    expect(foundSched).toBeTruthy();
    expect(foundSched.matching_trips.some((t: { trip_id: string }) => t.trip_id === createdTripId)).toBe(true);

    await request(app)
      .delete(`/api/v1/users/me/schedules/${createdScheduleId}`)
      .set('Authorization', `Bearer ${passengerToken}`)
      .expect(200);
    createdScheduleId = null;
  });
});

describe('Phase 12 — Carpool Buddy Pools & Ride-Turn Tally', () => {
  it('creates pool, allows buddy join via code, and logs non-monetary driving turn', async () => {
    const createRes = await request(app)
      .post('/api/v1/pools')
      .set('Authorization', `Bearer ${riderToken}`)
      .send({ name: 'Narhe Hostel Carpool', description: 'Weekday 8:30 AM group' })
      .expect(201);

    createdPoolId = createRes.body.data.id as string;
    const inviteCode = createRes.body.data.invite_code as string;

    const joinRes = await request(app)
      .post('/api/v1/pools/join-by-code')
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({ invite_code: inviteCode })
      .expect(200);

    expect(joinRes.body.data.id).toBe(createdPoolId);
    expect(joinRes.body.data.member_count).toBe(2);

    const turnRes = await request(app)
      .post(`/api/v1/pools/${createdPoolId}/turns`)
      .set('Authorization', `Bearer ${riderToken}`)
      .send({ notes: 'Morning round trip, settled cash in vehicle' })
      .expect(201);

    expect(turnRes.body.data.driver_id).toBe(riderId);
    expect(turnRes.body.data.settled_in_person).toBe(true);

    const detailRes = await request(app)
      .get(`/api/v1/pools/${createdPoolId}`)
      .set('Authorization', `Bearer ${passengerToken}`)
      .expect(200);

    const riderTally = detailRes.body.data.members.find((m: { user_id: string }) => m.user_id === riderId);
    expect(riderTally.turns_driven).toBe(1);

    await request(app)
      .delete(`/api/v1/pools/${createdPoolId}/leave`)
      .set('Authorization', `Bearer ${passengerToken}`)
      .expect(200);
  });
});

describe('Phase 12 — Eco Badges', () => {
  it('GET /users/me/badges evaluates and returns full badge catalog & earned state', async () => {
    const res = await request(app)
      .get('/api/v1/users/me/badges')
      .set('Authorization', `Bearer ${passengerToken}`)
      .expect(200);

    expect(Array.isArray(res.body.data.badges)).toBe(true);
    expect(res.body.data.total_count).toBe(5);
    const keys = res.body.data.badges.map((b: { key: string }) => b.key);
    expect(keys).toEqual(
      expect.arrayContaining(['first_ride', 'ten_trips', 'eco_warrior', 'reliable_host', 'trusted_commuter']),
    );
  });
});

describe('Phase 12 — Real-World Vehicle Registration & Custom Models', () => {
  it('validates Indian RTO plates and supports custom vehicle creation + fare estimation + color edit', async () => {
    // Reject invalid plate format
    const badRes = await request(app)
      .post('/api/v1/users/me/vehicles')
      .set('Authorization', `Bearer ${riderToken}`)
      .send({
        custom: { type: 'car', make: 'Tata', model: 'Curvv Test', fuel_type: 'petrol' },
        plate_number: 'INVALID1',
        color: 'White',
      })
      .expect(400);
    expect(badRes.body.error.code).toBe('INVALID_PLATE_FORMAT');

    // Reject commercial yellow-plate vehicles
    const commRes = await request(app)
      .post('/api/v1/users/me/vehicles')
      .set('Authorization', `Bearer ${riderToken}`)
      .send({
        custom: { type: 'car', make: 'Tata', model: 'Curvv Test', fuel_type: 'petrol' },
        plate_number: 'MH12XY9988',
        is_private_plate: false,
      })
      .expect(400);
    expect(commRes.body.error.code).toBe('PRIVATE_VEHICLE_ONLY');

    // Create custom vehicle with spaces/lowercase normalized cleanly
    const okRes = await request(app)
      .post('/api/v1/users/me/vehicles')
      .set('Authorization', `Bearer ${riderToken}`)
      .send({
        custom: { type: 'car', make: 'Tata', model: 'Curvv Test', fuel_type: 'petrol', seats: 4 },
        plate_number: 'mh 14 ab 4321',
        color: 'Blue',
        is_private_plate: true,
      })
      .expect(201);

    createdCustomVehicleId = okRes.body.data.id as string;
    expect(okRes.body.data.plate_number).toBe('MH14AB4321');
    expect(okRes.body.data.color).toBe('Blue');

    // Ensure fare engine works seamlessly with custom vehicle
    const fareRes = await request(app)
      .get(`/api/v1/fare/estimate?vehicle_id=${createdCustomVehicleId}&distance_m=15000&seats=3`)
      .set('Authorization', `Bearer ${riderToken}`)
      .expect(200);
    expect(fareRes.body.data.cap).toBeGreaterThan(0);

    // Update color and seats
    const patchRes = await request(app)
      .patch(`/api/v1/users/me/vehicles/${createdCustomVehicleId}`)
      .set('Authorization', `Bearer ${riderToken}`)
      .send({ color: 'Silver', seats_offered: 3 })
      .expect(200);
    expect(patchRes.body.data.color).toBe('Silver');
    expect(patchRes.body.data.seats_offered).toBe(3);

    // Custom catalog entry must not pollute official GET /catalog/vehicles dropdown
    const catRes = await request(app)
      .get('/api/v1/catalog/vehicles?q=Curvv+Test')
      .expect(200);
    expect(catRes.body.data.length).toBe(0);
  });
});
