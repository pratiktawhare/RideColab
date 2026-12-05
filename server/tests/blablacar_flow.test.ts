/**
 * BlaBlaCar Parity Flow Integration Tests
 *
 * Verifies:
 * 1. Realistic per-seat fare range & cap (Green zone + upper limit)
 * 2. Publishing trip with fare_per_seat, instant_book, max_two_in_back, prefs, and linked return trip
 * 3. Server-side Money Rule enforcement on fare_per_seat > per_seat_cap
 * 4. Search matching with instant_only filter, prefs, and pro-rata per-seat fare
 * 5. Instant booking immediately confirmed in 'accepted' status with 4-digit boarding_otp
 * 6. Trip start (POST /trips/:id/start -> in_progress)
 * 7. Boarding OTP verification transitions booking from 'accepted' -> 'started'
 * 8. Direct cash acknowledgement (POST /bookings/:id/cash-ack) and trip completion (POST /trips/:id/complete)
 */
import request from 'supertest';
import app from '../src/index';
import { query } from '../src/db/pool';

jest.setTimeout(30_000);

async function getOrCreateUser(email: string, name: string): Promise<{ token: string; id: string }> {
  let loginRes = await request(app).post('/api/v1/auth/login').send({ email, password: 'Demo@1234' });
  if (!loginRes.body.data?.access_token) {
    await request(app).post('/api/v1/auth/register').send({ email, password: 'Demo@1234', name, mode: 'rider' });
    loginRes = await request(app).post('/api/v1/auth/login').send({ email, password: 'Demo@1234' });
  }
  const token = loginRes.body.data.access_token;
  const meRes = await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${token}`);
  return { token, id: meRes.body.data.id };
}

let riderToken: string;
let riderId: string;
let passengerToken: string;
let vehicleId: string;

const HINJEWADI = { lat: 18.5912, lng: 73.7386 };
const KOTHRUD = { lat: 18.5074, lng: 73.8077 };

beforeAll(async () => {
  const rider = await getOrCreateUser('rider@demo.ridecolab.dev', 'Demo Rider');
  riderToken = rider.token;
  riderId = rider.id;

  const passenger = await getOrCreateUser('passenger@demo.ridecolab.dev', 'Demo Passenger');
  passengerToken = passenger.token;

  // Reset weekly limit for test determinism on shared demo rider
  await query(`UPDATE users SET weekly_trips_used = 0 WHERE id = $1`, [riderId]);

  // Ensure vehicle exists for rider
  const vRes = await query<{ id: string }>(`SELECT id FROM vehicles WHERE user_id = $1 LIMIT 1`, [riderId]);
  if (vRes.rows.length > 0) {
    vehicleId = vRes.rows[0]!.id;
  } else {
    const cRes = await query<{ id: string }>(`SELECT id FROM vehicle_catalog WHERE type = 'car' LIMIT 1`);
    const catalogId = cRes.rows[0]!.id;
    const newV = await query<{ id: string }>(
      `INSERT INTO vehicles (user_id, catalog_id, plate_number, seats_offered)
       VALUES ($1, $2, 'MH12BL0001', 3)
       RETURNING id`,
      [riderId, catalogId],
    );
    vehicleId = newV.rows[0]!.id;
  }
});

describe('BlaBlaCar End-to-End Parity Flow', () => {
  let tripId: string;
  let returnTripId: string | null = null;
  let bookingId: string;
  let boardingOtp: string;
  let perSeatDefault: number;
  let perSeatCap: number;

  it('1. GET /fare/estimate returns realistic per-seat Green range and upper cap', async () => {
    const res = await request(app)
      .get('/api/v1/fare/estimate')
      .query({ vehicle_id: vehicleId, distance_m: 18000, seats: 2 })
      .set('Authorization', `Bearer ${riderToken}`)
      .expect(200);

    const data = res.body.data;
    expect(data.per_seat_min).toBeGreaterThan(0);
    expect(data.per_seat_recommended_low).toBeGreaterThanOrEqual(data.per_seat_min);
    expect(data.per_seat_recommended_high).toBeGreaterThanOrEqual(data.per_seat_recommended_low);
    expect(data.per_seat_cap).toBeGreaterThanOrEqual(data.per_seat_recommended_high);
    expect(data.per_seat_default).toBeGreaterThanOrEqual(data.per_seat_recommended_low);
    expect(data.per_seat_default).toBeLessThanOrEqual(data.per_seat_cap);

    perSeatDefault = data.per_seat_default;
    perSeatCap = data.per_seat_cap;
  });

  it('2. POST /trips rejects fare_per_seat exceeding per_seat_cap (Money Rule)', async () => {
    const departsAt = new Date(Date.now() + 3 * 3600 * 1000).toISOString();
    const res = await request(app)
      .post('/api/v1/trips')
      .set('Authorization', `Bearer ${riderToken}`)
      .send({
        vehicle_id: vehicleId,
        origin_label: 'Hinjewadi Phase 1, Pune',
        origin_lat: HINJEWADI.lat,
        origin_lng: HINJEWADI.lng,
        dest_label: 'Kothrud Stand, Pune',
        dest_lat: KOTHRUD.lat,
        dest_lng: KOTHRUD.lng,
        depart_at: departsAt,
        seats_total: 2,
        fare_per_seat: Math.ceil(perSeatCap + 200),
      });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('FARE_CAP_EXCEEDED');
  });

  it('3. POST /trips publishes ride with instant_book, max_two_in_back, prefs, and linked return trip', async () => {
    const departsAt = new Date(Date.now() + 3 * 3600 * 1000).toISOString();
    const returnAt = new Date(Date.now() + 10 * 3600 * 1000).toISOString();

    const res = await request(app)
      .post('/api/v1/trips')
      .set('Authorization', `Bearer ${riderToken}`)
      .send({
        vehicle_id: vehicleId,
        origin_label: 'Hinjewadi Phase 1, Pune',
        origin_lat: HINJEWADI.lat,
        origin_lng: HINJEWADI.lng,
        dest_label: 'Kothrud Stand, Pune',
        dest_lat: KOTHRUD.lat,
        dest_lng: KOTHRUD.lng,
        depart_at: departsAt,
        return_depart_at: returnAt,
        seats_total: 2,
        fare_per_seat: perSeatDefault,
        instant_book: true,
        max_two_in_back: true,
        prefs: {
          chat: 'chatty',
          smoking: false,
          pets: false,
          music: true,
          luggage: 'medium',
          spare_helmet: false,
        },
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.instant_book).toBe(true);
    expect(res.body.data.max_two_in_back).toBe(true);
    expect(res.body.data.prefs.chat).toBe('chatty');
    expect(Number(res.body.data.fare_per_seat)).toBeCloseTo(perSeatDefault, 1);
    expect(res.body.data.return_trip_id).toBeTruthy();

    tripId = res.body.data.id;
    returnTripId = res.body.data.return_trip_id;
  });

  it('4. POST /search/rides returns instant_book, max_two_in_back, prefs & supports instant_only filter', async () => {
    const searchTime = new Date(Date.now() + 3 * 3600 * 1000).toISOString();
    const res = await request(app)
      .post('/api/v1/search/rides')
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({
        pickup_lat: HINJEWADI.lat,
        pickup_lng: HINJEWADI.lng,
        dropoff_lat: KOTHRUD.lat,
        dropoff_lng: KOTHRUD.lng,
        departure_time: searchTime,
        instant_only: true,
        seats: 1,
      });

    expect(res.status).toBe(200);
    const match = res.body.data.find((m: { trip_id: string }) => m.trip_id === tripId);
    expect(match).toBeDefined();
    expect(match.instant_book).toBe(true);
    expect(match.max_two_in_back).toBe(true);
    expect(match.prefs.chat).toBe('chatty');
  });

  it('5. POST /bookings auto-confirms Instant Book ride in accepted state with 4-digit boarding_otp', async () => {
    const res = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({
        trip_id: tripId,
        seats_booked: 1,
        pickup_label: 'Hinjewadi Phase 1, Pune',
        pickup_lat: HINJEWADI.lat,
        pickup_lng: HINJEWADI.lng,
        dropoff_label: 'Kothrud Stand, Pune',
        dropoff_lat: KOTHRUD.lat,
        dropoff_lng: KOTHRUD.lng,
        fare_share: perSeatDefault,
      });

    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('accepted');
    expect(res.body.data.boarding_otp).toMatch(/^\d{4}$/);

    bookingId = res.body.data.id;
    boardingOtp = res.body.data.boarding_otp;
  });

  it('6. POST /trips/:id/start moves trip to in_progress', async () => {
    const res = await request(app)
      .post(`/api/v1/trips/${tripId}/start`)
      .set('Authorization', `Bearer ${riderToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('in_progress');
  });

  it('7. POST /bookings/:id/board verifies 4-digit OTP and automatically starts booking', async () => {
    await request(app)
      .post(`/api/v1/bookings/${bookingId}/board`)
      .set('Authorization', `Bearer ${riderToken}`)
      .send({ otp: boardingOtp })
      .expect(200);

    const bRes = await request(app)
      .get(`/api/v1/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${passengerToken}`)
      .expect(200);

    expect(bRes.body.data.status).toBe('started');
    expect(bRes.body.data.boarded_at).toBeTruthy();
  });

  it('8. POST /bookings/:id/cash-ack and POST /trips/:id/complete finish the ride cleanly', async () => {
    const ackRes = await request(app)
      .post(`/api/v1/bookings/${bookingId}/cash-ack`)
      .set('Authorization', `Bearer ${passengerToken}`);

    expect(ackRes.status).toBe(200);
    expect(ackRes.body.data.acknowledged_at).toBeTruthy();

    const compRes = await request(app)
      .post(`/api/v1/trips/${tripId}/complete`)
      .set('Authorization', `Bearer ${riderToken}`);

    expect(compRes.status).toBe(200);
    expect(compRes.body.data.status).toBe('completed');

    const bRes = await request(app)
      .get(`/api/v1/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${passengerToken}`)
      .expect(200);

    expect(bRes.body.data.status).toBe('completed');
    expect(bRes.body.data.cash_acknowledged_at).toBeTruthy();
  });

  let liveTripId: string;
  let liveBookingId: string;

  it('9. En-route pickup mode toggle while driving & loop stopover matching (Zeal College -> Balaji Nagar -> Katraj)', async () => {
    const departsAt = new Date(Date.now() + 20 * 60_000).toISOString();
    const createRes = await request(app)
      .post('/api/v1/trips')
      .set('Authorization', `Bearer ${riderToken}`)
      .send({
        vehicle_id: vehicleId,
        origin_label: 'Zeal College, Narhe, Pune',
        origin_lat: 18.4478,
        origin_lng: 73.8260,
        dest_label: 'Katraj PMPML Bus Stand, Pune',
        dest_lat: 18.4575,
        dest_lng: 73.8677,
        depart_at: departsAt,
        seats_total: 2,
        fare_per_seat: 10,
        instant_book: true,
        allow_enroute_pickup: false,
        stopovers: [
          { order: 1, label: 'Balaji Nagar, Katraj, Pune', lat: 18.4532267, lng: 73.8583793 },
        ],
      });

    expect(createRes.status).toBe(201);
    liveTripId = createRes.body.data.id;

    // Start ride while in Pre-book Only mode (allow_enroute_pickup=false)
    const startRes = await request(app)
      .post(`/api/v1/trips/${liveTripId}/start`)
      .set('Authorization', `Bearer ${riderToken}`);
    expect(startRes.status).toBe(200);

    // Search Balaji Nagar -> Katraj: hidden while Pre-book Only
    const hiddenRes = await request(app)
      .post('/api/v1/search/rides')
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({
        pickup_lat: 18.4532267,
        pickup_lng: 73.8583793,
        dropoff_lat: 18.4575,
        dropoff_lng: 73.8677,
        departure_time: new Date().toISOString(),
        seats: 1,
      });
    expect(hiddenRes.status).toBe(200);
    expect(hiddenRes.body.data.find((m: { trip_id: string }) => m.trip_id === liveTripId)).toBeUndefined();

    // Toggle En-Route Live Pickups ON while already driving (in_progress)
    const toggleRes = await request(app)
      .patch(`/api/v1/trips/${liveTripId}`)
      .set('Authorization', `Bearer ${riderToken}`)
      .send({ allow_enroute_pickup: true });
    expect(toggleRes.status).toBe(200);
    expect(toggleRes.body.data.allow_enroute_pickup).toBe(true);

    // Search Balaji Nagar -> Katraj again: visible now & loop ordering works!
    const visibleRes = await request(app)
      .post('/api/v1/search/rides')
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({
        pickup_lat: 18.4532267,
        pickup_lng: 73.8583793,
        dropoff_lat: 18.4575,
        dropoff_lng: 73.8677,
        departure_time: new Date().toISOString(),
        seats: 1,
      });
    expect(visibleRes.status).toBe(200);
    const liveMatch = visibleRes.body.data.find((m: { trip_id: string }) => m.trip_id === liveTripId);
    expect(liveMatch).toBeDefined();
    expect(liveMatch.trip_status).toBe('in_progress');
    expect(liveMatch.allow_enroute_pickup).toBe(true);

    // Passenger books a seat mid-route
    const bookRes = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({
        trip_id: liveTripId,
        seats_booked: 1,
        pickup_label: 'Balaji Nagar, Katraj, Pune',
        pickup_lat: 18.4532267,
        pickup_lng: 73.8583793,
        dropoff_label: 'Katraj PMPML Bus Stand, Pune',
        dropoff_lat: 18.4575,
        dropoff_lng: 73.8677,
      });
    expect(bookRes.status).toBe(201);
    liveBookingId = bookRes.body.data.id;
  });

  afterAll(async () => {
    if (liveBookingId) {
      await query(`DELETE FROM bookings WHERE id = $1`, [liveBookingId]).catch(() => {});
    }
    if (liveTripId) {
      await query(`DELETE FROM trips WHERE id = $1`, [liveTripId]).catch(() => {});
    }
    if (bookingId) {
      await query(`DELETE FROM bookings WHERE id = $1`, [bookingId]).catch(() => {});
    }
    if (tripId) {
      await query(`DELETE FROM trips WHERE id = $1`, [tripId]).catch(() => {});
    }
    if (returnTripId) {
      await query(`DELETE FROM trips WHERE id = $1`, [returnTripId]).catch(() => {});
    }
  });
});
