import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticate } from '~/middleware/authenticate';
import { query, withTransaction } from '~/db/pool';
import { getRoute, getRouteDirections } from '~/services/routing';
import { calculateFareCap, checkWeeklyLimit, incrementWeeklyTrips, getSuggestedStopovers } from '~/services/trips';
import { checkPostingSuspended } from '~/services/bookings';
import { sendPushToUser } from '~/services/notifications';
import { matchRideAlertsForTrip } from '~/services/rideAlerts';
import { clearTripLocations } from '~/services/live';
import { evaluateAndGetBadges } from '~/services/badges';
import { logger } from '~/utils/logger';

const router = Router();

// ── Validation schemas ─────────────────────────────────────────
const StopoverSchema = z.object({
  order:           z.number().int().min(1),
  label:           z.string().min(1),
  lat:             z.number().min(-90).max(90),
  lng:             z.number().min(-180).max(180),
  est_offset_mins: z.number().optional(),
});

const PrefsSchema = z.object({
  chat:         z.enum(['quiet', 'friendly', 'chatty']).default('friendly'),
  smoking:      z.boolean().default(false),
  pets:         z.boolean().default(false),
  music:        z.boolean().default(true),
  luggage:      z.enum(['small', 'medium', 'large']).default('medium'),
  spare_helmet: z.boolean().default(false),
});

const CreateTripSchema = z.object({
  origin_label:      z.string().min(1),
  origin_lat:        z.number().min(-90).max(90),
  origin_lng:        z.number().min(-180).max(180),
  dest_label:        z.string().min(1),
  dest_lat:          z.number().min(-90).max(90),
  dest_lng:          z.number().min(-180).max(180),
  depart_at:         z.string().datetime({ offset: true }).or(z.string().min(1)),
  seats_total:       z.number().int().min(1).max(6),
  fare_set:          z.number().min(0).optional(),
  fare_per_seat:     z.number().min(0).optional(),
  vehicle_id:        z.string().uuid(),
  community_id:      z.string().uuid().optional(),
  is_recurring:      z.boolean().default(false),
  rrule:             z.string().optional(),
  notes:             z.string().max(500).optional(),
  is_women_only:     z.boolean().default(false),
  stopovers:         z.array(StopoverSchema).optional().default([]),
  corridor_radius_m: z.number().int().min(500).max(5000).optional().default(1500),
  instant_book:         z.boolean().default(false),
  allow_enroute_pickup: z.boolean().default(false),
  max_two_in_back:      z.boolean().default(false),
  prefs:             PrefsSchema.optional(),
  return_depart_at:  z.string().datetime({ offset: true }).or(z.string().min(1)).optional(),
}).refine((d) => d.fare_per_seat !== undefined || d.fare_set !== undefined, {
  message: 'Either fare_per_seat or fare_set must be provided',
});

const UpdateTripSchema = z.object({
  depart_at:       z.string().optional(),
  seats_total:     z.number().int().min(1).max(6).optional(),
  fare_set:        z.number().min(0).optional(),
  fare_per_seat:   z.number().min(0).optional(),
  notes:           z.string().max(500).optional(),
  instant_book:         z.boolean().optional(),
  allow_enroute_pickup: z.boolean().optional(),
  max_two_in_back:      z.boolean().optional(),
  prefs:           PrefsSchema.optional(),
}).refine((d) => Object.keys(d).length > 0, { message: 'At least one field required' });

// ── Helper: fetch trip with auth check ────────────────────────
async function fetchTripForRider(tripId: string, riderId: string) {
  const res = await query<{
    id: string;
    rider_id: string;
    status: string;
    vehicle_id: string;
    origin_lat: number;
    origin_lng: number;
    dest_lat: number;
    dest_lng: number;
    distance_m: number;
    seats_total: number;
    fare_set: number;
    fare_per_seat: number | null;
    fare_cap: number;
  }>(
    `SELECT * FROM trips WHERE id = $1`,
    [tripId],
  );

  if (res.rows.length === 0) return null;
  const trip = res.rows[0]!;
  if (trip.rider_id !== riderId) return null;
  return trip;
}

/**
 * @openapi
 * /trips:
 *   post:
 *     summary: Post a new trip
 *     tags: [Trips]
 *     security:
 *       - bearerAuth: []
 */
router.post('/', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = CreateTripSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid trip data',
          details: parsed.error.flatten().fieldErrors,
        },
      });
      return;
    }

    const riderId = req.user!.sub;
    const data = parsed.data;

    // 0. Check if rider is suspended due to cancellation streak
    const suspended = await checkPostingSuspended(riderId);
    if (suspended) {
      res.status(403).json({
        success: false,
        error: {
          code: 'POSTING_SUSPENDED',
          message: 'Your trip posting has been suspended due to excessive cancellations. Contact support.',
          details: null,
        },
      });
      return;
    }

    // 1. Check weekly limit (also resets counter if cron missed)
    try {
      await checkWeeklyLimit(riderId);
    } catch (err) {
      if ((err as Error).name === 'WEEKLY_LIMIT_EXCEEDED') {
        const limitVal = (err as { limit?: number }).limit ?? 14;
        res.status(403).json({
          success: false,
          error: {
            code: 'WEEKLY_LIMIT_EXCEEDED',
            message: `You have reached the maximum number of trips for this week (${limitVal}). Resets every Monday.`,
          },
        });
        return;
      }
      throw err;
    }

    // 2. Verify vehicle belongs to rider
    const vehicleCheck = await query<{ id: string }>(
      `SELECT id FROM vehicles WHERE id = $1 AND user_id = $2 AND is_active = true`,
      [data.vehicle_id, riderId],
    );
    if (vehicleCheck.rows.length === 0) {
      res.status(400).json({
        success: false,
        error: { code: 'VEHICLE_NOT_FOUND', message: 'Vehicle not found or does not belong to you' },
      });
      return;
    }

    // 3. Get route (cache-first; accepts intermediate stopovers)
    const route = await getRoute(
      data.origin_lat,
      data.origin_lng,
      data.dest_lat,
      data.dest_lng,
      data.stopovers,
    );
    if (!route) {
      res.status(422).json({
        success: false,
        error: { code: 'ROUTE_UNAVAILABLE', message: 'Could not compute route. ORS key may be missing or invalid.' },
      });
      return;
    }

    // 4. Calculate fare cap — THE MONEY RULE
    const fareData = await calculateFareCap(data.vehicle_id, route.distance_m, data.seats_total);

    const effectiveFarePerSeat =
      data.fare_per_seat !== undefined
        ? Math.round(data.fare_per_seat * 100) / 100
        : Math.round(((data.fare_set ?? 0) / Math.max(1, data.seats_total)) * 100) / 100;

    const effectiveFareSet =
      data.fare_per_seat !== undefined
        ? Math.round(effectiveFarePerSeat * data.seats_total * 100) / 100
        : Math.round((data.fare_set ?? 0) * 100) / 100;

    if (effectiveFarePerSeat > fareData.per_seat_cap + 0.01 || effectiveFareSet > fareData.cap + 0.01) {
      res.status(422).json({
        success: false,
        error: {
          code: 'FARE_CAP_EXCEEDED',
          message: `Fare per seat (₹${effectiveFarePerSeat}) exceeds the calculated limit (₹${fareData.per_seat_cap.toFixed(0)}/seat, trip cap ₹${fareData.cap.toFixed(0)}). Riders cannot charge more than real trip cost.`,
          details: {
            fare_set: effectiveFareSet,
            fare_per_seat: effectiveFarePerSeat,
            fare_cap: fareData.cap,
            per_seat_cap: fareData.per_seat_cap,
            distance_km: (route.distance_m / 1000).toFixed(1),
          },
        },
      });
      return;
    }

    const prefsObj = data.prefs ?? {
      chat: 'friendly',
      smoking: false,
      pets: false,
      music: true,
      luggage: 'medium',
      spare_helmet: false,
    };

    // Optional return route computation if return_depart_at is supplied
    let returnRoute = null;
    let returnFareData = null;
    if (data.return_depart_at) {
      const reversedStops = [...data.stopovers]
        .reverse()
        .map((s, idx) => ({ ...s, order: idx + 1 }));
      returnRoute = await getRoute(
        data.dest_lat,
        data.dest_lng,
        data.origin_lat,
        data.origin_lng,
        reversedStops,
      );
      if (returnRoute) {
        returnFareData = await calculateFareCap(data.vehicle_id, returnRoute.distance_m, data.seats_total);
      }
    }

    // 5. Create trip (and optional return trip) + increment counter in a transaction
    const { tripId, returnTripId } = await withTransaction(async (client) => {
      const insertRes = await client.query<{ id: string }>(
        `INSERT INTO trips (
          rider_id, vehicle_id,
          origin_label, origin_lat, origin_lng,
          dest_label, dest_lat, dest_lng,
          route, distance_m, duration_s,
          depart_at, seats_total, seats_available,
          fare_set, fare_per_seat, fare_recommended_low, fare_recommended_high, fare_cap,
          status, community_id, is_recurring, rrule, notes, is_women_only,
          stopovers, corridor_radius_m, instant_book, allow_enroute_pickup, max_two_in_back, prefs
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,
          ST_SimplifyPreserveTopology(ST_GeomFromText($9, 4326), 0.0001)::geography,$10,$11,
          $12,$13,$13,
          $14,$15,$16,$17,$18,
          'open',$19,$20,$21,$22,$23,
          $24,$25,$26,$27,$28,$29
        ) RETURNING id`,
        [
          riderId,
          data.vehicle_id,
          data.origin_label,
          data.origin_lat,
          data.origin_lng,
          data.dest_label,
          data.dest_lat,
          data.dest_lng,
          route.route_wkt,
          route.distance_m,
          route.duration_s,
          data.depart_at,
          data.seats_total,
          effectiveFareSet,
          effectiveFarePerSeat,
          fareData.per_seat_recommended_low,
          fareData.per_seat_recommended_high,
          fareData.cap,
          data.community_id ?? null,
          data.is_recurring,
          data.rrule ?? null,
          data.notes ?? null,
          data.is_women_only,
          JSON.stringify(data.stopovers),
          data.corridor_radius_m,
          data.instant_book,
          data.allow_enroute_pickup,
          data.max_two_in_back,
          JSON.stringify(prefsObj),
        ],
      );

      const newTripId = insertRes.rows[0]!.id;
      await incrementWeeklyTrips(riderId, client);

      let newReturnTripId: string | null = null;
      if (data.return_depart_at && returnRoute && returnFareData) {
        const reversedStops = [...data.stopovers]
          .reverse()
          .map((s, idx) => ({ ...s, order: idx + 1 }));
        const retPerSeat = Math.min(effectiveFarePerSeat, returnFareData.per_seat_cap);
        const retFareSet = Math.round(retPerSeat * data.seats_total * 100) / 100;

        const retRes = await client.query<{ id: string }>(
          `INSERT INTO trips (
            rider_id, vehicle_id,
            origin_label, origin_lat, origin_lng,
            dest_label, dest_lat, dest_lng,
            route, distance_m, duration_s,
            depart_at, seats_total, seats_available,
            fare_set, fare_per_seat, fare_recommended_low, fare_recommended_high, fare_cap,
            status, community_id, is_recurring, rrule, notes, is_women_only,
            stopovers, corridor_radius_m, instant_book, allow_enroute_pickup, max_two_in_back, prefs, return_trip_id
          ) VALUES (
            $1,$2,$3,$4,$5,$6,$7,$8,
            ST_SimplifyPreserveTopology(ST_GeomFromText($9, 4326), 0.0001)::geography,$10,$11,
            $12,$13,$13,
            $14,$15,$16,$17,$18,
            'open',$19,$20,$21,$22,$23,
            $24,$25,$26,$27,$28,$29,$30
          ) RETURNING id`,
          [
            riderId,
            data.vehicle_id,
            data.dest_label,
            data.dest_lat,
            data.dest_lng,
            data.origin_label,
            data.origin_lat,
            data.origin_lng,
            returnRoute.route_wkt,
            returnRoute.distance_m,
            returnRoute.duration_s,
            data.return_depart_at,
            data.seats_total,
            retFareSet,
            retPerSeat,
            returnFareData.per_seat_recommended_low,
            returnFareData.per_seat_recommended_high,
            returnFareData.cap,
            data.community_id ?? null,
            data.is_recurring,
            data.rrule ?? null,
            data.notes ?? null,
            data.is_women_only,
            JSON.stringify(reversedStops),
            data.corridor_radius_m,
            data.instant_book,
            data.allow_enroute_pickup,
            data.max_two_in_back,
            JSON.stringify(prefsObj),
            newTripId,
          ],
        );

        newReturnTripId = retRes.rows[0]!.id;
        await client.query(`UPDATE trips SET return_trip_id = $1 WHERE id = $2`, [newReturnTripId, newTripId]);
        await incrementWeeklyTrips(riderId, client);
      }

      return { tripId: newTripId, returnTripId: newReturnTripId };
    });

    logger.info({ tripId, returnTripId, riderId, fare_per_seat: effectiveFarePerSeat, fare_cap: fareData.cap }, 'trip created');

    // Phase 11: match waiting ride alerts asynchronously
    void matchRideAlertsForTrip(tripId).catch((err) =>
      logger.warn({ err, tripId }, 'ride alert matching failed for trip'),
    );
    if (returnTripId) {
      void matchRideAlertsForTrip(returnTripId).catch((err) =>
        logger.warn({ err, returnTripId }, 'ride alert matching failed for return trip'),
      );
    }

    const tripRes = await query(`SELECT * FROM trips WHERE id = $1`, [tripId]);

    res.status(201).json({
      success: true,
      data: {
        ...tripRes.rows[0],
        fare_estimate: fareData,
        route_source: route.source,
        return_trip_id: returnTripId,
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /trips/suggest-stopovers:
 *   get:
 *     summary: Suggest popular landmarks along route as stopovers
 *     tags: [Trips]
 *     security:
 *       - bearerAuth: []
 */
router.get('/suggest-stopovers', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const schema = z.object({
      origin_lat: z.coerce.number().min(-90).max(90),
      origin_lng: z.coerce.number().min(-180).max(180),
      dest_lat:   z.coerce.number().min(-90).max(90),
      dest_lng:   z.coerce.number().min(-180).max(180),
    });

    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid coordinates', details: parsed.error.flatten() },
      });
      return;
    }

    const { origin_lat, origin_lng, dest_lat, dest_lng } = parsed.data;
    const stopovers = await getSuggestedStopovers(origin_lat, origin_lng, dest_lat, dest_lng);

    res.json({
      success: true,
      data: stopovers,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /trips/mine:
 *   get:
 *     summary: Get the authenticated rider's trips
 *     tags: [Trips]
 *     security:
 *       - bearerAuth: []
 */
router.get('/mine', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const riderId = req.user!.sub;
    const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10));
    const limit = 20;
    const offset = (page - 1) * limit;

    const trips = await query(
      `SELECT t.*,
              vc.make || ' ' || vc.model AS vehicle_name,
              vc.type AS vehicle_type,
              COALESCE(t.stopovers, '[]'::jsonb) AS stopovers,
              (SELECT COUNT(*) FROM bookings b WHERE b.trip_id = t.id AND b.status != 'cancelled') AS bookings_count
       FROM trips t
       LEFT JOIN vehicles v  ON v.id = t.vehicle_id
       LEFT JOIN vehicle_catalog vc ON vc.id = v.catalog_id
       WHERE t.rider_id = $1
       ORDER BY t.depart_at DESC
       LIMIT $2 OFFSET $3`,
      [riderId, limit, offset],
    );

    const total = await query<{ count: string }>(
      `SELECT COUNT(*) FROM trips WHERE rider_id = $1`,
      [riderId],
    );

    res.json({
      success: true,
      data: trips.rows,
      meta: { page, limit, total: parseInt(total.rows[0]!.count, 10) },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /trips/{id}:
 *   get:
 *     summary: Get a trip by ID
 *     tags: [Trips]
 *     security:
 *       - bearerAuth: []
 */
router.get('/:id', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const res2 = await query(
      `SELECT t.*,
              ST_AsGeoJSON(t.route) AS route_geojson,
              COALESCE(t.stopovers, '[]'::jsonb) AS stopovers,
              vc.make || ' ' || vc.model AS vehicle_name,
              vc.type AS vehicle_type,
              vc.fuel_type,
              u.name AS rider_name,
              u.gender AS rider_gender,
              COALESCE(ts.score, 50) AS rider_trust,
              COALESCE(ts.avg_rating, 0) AS rider_avg_rating,
              COALESCE(ts.total_trips, 0) AS rider_total_trips,
              (SELECT COUNT(*) FROM bookings b WHERE b.trip_id = t.id AND b.status != 'cancelled') AS bookings_count
       FROM trips t
       LEFT JOIN vehicles v  ON v.id = t.vehicle_id
       LEFT JOIN vehicle_catalog vc ON vc.id = v.catalog_id
       LEFT JOIN users u ON u.id = t.rider_id
       LEFT JOIN trust_scores ts ON ts.user_id = t.rider_id
       WHERE t.id = $1`,
      [req.params.id],
    );

    if (res2.rows.length === 0) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Trip not found' },
      });
      return;
    }

    const tripRow = res2.rows[0] as Record<string, unknown>;

    // If requester is the driver, include passenger bookings for full BlaBlaCar trip management
    if (tripRow.rider_id === req.user!.sub) {
      const bRes = await query(
        `SELECT b.*,
                t.origin_label, t.dest_label, t.depart_at,
                u.name AS passenger_name,
                COALESCE(pts.score, 50) AS passenger_trust
         FROM bookings b
         JOIN trips t ON t.id = b.trip_id
         LEFT JOIN users u ON u.id = b.passenger_id
         LEFT JOIN trust_scores pts ON pts.user_id = b.passenger_id
         WHERE b.trip_id = $1
         ORDER BY b.created_at DESC`,
        [req.params.id],
      );
      tripRow.bookings = bRes.rows;
    }

    res.json({ success: true, data: tripRow });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /trips/:id/directions — In-app turn-by-turn navigation & leg summary across stopovers
 */
router.get('/:id/directions', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const tripRes = await query<{
      origin_label: string;
      origin_lat: number;
      origin_lng: number;
      dest_label: string;
      dest_lat: number;
      dest_lng: number;
      stopovers: Array<{ order?: number; label?: string; lat: number; lng: number }>;
    }>(
      `SELECT origin_label, origin_lat, origin_lng, dest_label, dest_lat, dest_lng,
              COALESCE(stopovers, '[]'::jsonb) AS stopovers
       FROM trips WHERE id = $1`,
      [req.params.id],
    );

    if (tripRes.rows.length === 0) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
      return;
    }

    const t = tripRes.rows[0]!;
    const directions = await getRouteDirections(
      Number(t.origin_lat),
      Number(t.origin_lng),
      Number(t.dest_lat),
      Number(t.dest_lng),
      t.stopovers ?? [],
      t.origin_label,
      t.dest_label,
    );

    res.json({ success: true, data: directions });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /trips/:id/start — Driver marks the trip as started (in_progress)
 */
router.post('/:id/start', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const riderId = req.user!.sub;
    const tripId = req.params['id'] ?? '';
    const trip = await fetchTripForRider(tripId, riderId);

    if (!trip) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
      return;
    }

    if (trip.status === 'in_progress') {
      res.json({ success: true, data: trip });
      return;
    }

    if (!['open', 'full'].includes(trip.status)) {
      res.status(409).json({
        success: false,
        error: { code: 'INVALID_STATUS', message: `Cannot start trip in '${trip.status}' status` },
      });
      return;
    }

    const updatedRes = await query(
      `UPDATE trips SET status = 'in_progress', started_at = NOW(), updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [tripId],
    );

    // Notify accepted passengers that driver has started the journey
    const paxRes = await query<{ passenger_id: string; id: string; dest_label: string }>(
      `SELECT b.passenger_id, b.id, t.dest_label
       FROM bookings b JOIN trips t ON t.id = b.trip_id
       WHERE b.trip_id = $1 AND b.status = 'accepted'`,
      [tripId],
    );
    for (const pax of paxRes.rows) {
      sendPushToUser(
        pax.passenger_id,
        '🚗 Driver is on the way!',
        `Your ride to ${pax.dest_label} has started. Open Live Ride to track location and view your Boarding OTP.`,
        { bookingId: pax.id, screen: 'live-ride' },
      ).catch(() => {});
    }

    res.json({ success: true, data: updatedRes.rows[0] });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /trips/:id/complete — Driver completes entire trip & all active passenger bookings
 */
router.post('/:id/complete', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const riderId = req.user!.sub;
    const tripId = req.params['id'] ?? '';
    const trip = await fetchTripForRider(tripId, riderId);

    if (!trip) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
      return;
    }

    if (trip.status === 'completed') {
      res.json({ success: true, data: trip });
      return;
    }

    if (!['open', 'full', 'in_progress'].includes(trip.status)) {
      res.status(409).json({
        success: false,
        error: { code: 'INVALID_STATUS', message: `Cannot complete trip in '${trip.status}' status` },
      });
      return;
    }

    const { updatedTrip, completedBookings } = await withTransaction(async (client) => {
      const tRes = await client.query(
        `UPDATE trips SET status = 'completed', completed_at = NOW(), updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [tripId],
      );

      const bRes = await client.query<{ id: string; passenger_id: string }>(
        `UPDATE bookings
         SET status = 'completed', completed_at = NOW(), updated_at = NOW()
         WHERE trip_id = $1 AND status IN ('accepted', 'started')
         RETURNING id, passenger_id`,
        [tripId],
      );

      return { updatedTrip: tRes.rows[0], completedBookings: bRes.rows };
    });

    // DPDP compliance: delete live location points after trip ends
    clearTripLocations(tripId).catch((err) =>
      logger.error({ err, tripId }, 'Failed to clear live locations on trip complete'),
    );

    for (const b of completedBookings) {
      sendPushToUser(
        b.passenger_id,
        '🏁 Ride Completed!',
        'You have arrived. Please settle your shared contribution directly with your driver and leave a rating.',
        { bookingId: b.id, screen: 'booking-detail' },
      ).catch(() => {});
      void evaluateAndGetBadges(b.passenger_id).catch(() => {});
    }
    void evaluateAndGetBadges(riderId).catch(() => {});

    res.json({ success: true, data: updatedTrip });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /trips/{id}:
 *   patch:
 *     summary: Update a trip (only while status=open)
 *     tags: [Trips]
 *     security:
 *       - bearerAuth: []
 */
router.patch('/:id', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const riderId = req.user!.sub;
    const trip = await fetchTripForRider(req.params['id'] ?? '', riderId);

    if (!trip) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
      return;
    }

    const parsed = UpdateTripSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid update data',
          details: parsed.error.flatten().fieldErrors,
        },
      });
      return;
    }

    const updates = parsed.data;
    const isLiveModeToggleOnly =
      Object.keys(updates).length === 1 && updates.allow_enroute_pickup !== undefined;

    if (trip.status !== 'open' && !(trip.status === 'in_progress' && isLiveModeToggleOnly)) {
      res.status(409).json({
        success: false,
        error: { code: 'TRIP_NOT_EDITABLE', message: `Trip cannot be edited in status: ${trip.status}` },
      });
      return;
    }

    // Re-verify fare cap if fare or seats_total changes
    const newSeats = updates.seats_total ?? Number(trip.seats_total);
    let newFarePerSeat =
      updates.fare_per_seat ??
      (updates.fare_set !== undefined
        ? Math.round((updates.fare_set / Math.max(1, newSeats)) * 100) / 100
        : trip.fare_per_seat != null
        ? Number(trip.fare_per_seat)
        : Math.round((Number(trip.fare_set) / Math.max(1, newSeats)) * 100) / 100);

    let newFareSet =
      updates.fare_per_seat !== undefined
        ? Math.round(newFarePerSeat * newSeats * 100) / 100
        : (updates.fare_set ?? Math.round(newFarePerSeat * newSeats * 100) / 100);

    if (updates.fare_set !== undefined || updates.fare_per_seat !== undefined || updates.seats_total !== undefined) {
      const fareData = await calculateFareCap(trip.vehicle_id, Number(trip.distance_m), newSeats);
      if (newFarePerSeat > fareData.per_seat_cap + 0.01 || newFareSet > fareData.cap + 0.01) {
        res.status(422).json({
          success: false,
          error: {
            code: 'FARE_CAP_EXCEEDED',
            message: `fare_per_seat (₹${newFarePerSeat}) exceeds per-seat cap (₹${fareData.per_seat_cap.toFixed(0)})`,
          },
        });
        return;
      }
    }

    const setClauses: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (updates.depart_at !== undefined) {
      setClauses.push(`depart_at = $${idx++}`);
      params.push(updates.depart_at);
    }
    if (updates.seats_total !== undefined) {
      setClauses.push(`seats_total = $${idx++}`);
      params.push(updates.seats_total);
    }
    if (updates.fare_set !== undefined || updates.fare_per_seat !== undefined) {
      setClauses.push(`fare_set = $${idx++}`);
      params.push(newFareSet);
      setClauses.push(`fare_per_seat = $${idx++}`);
      params.push(newFarePerSeat);
    }
    if (updates.notes !== undefined) {
      setClauses.push(`notes = $${idx++}`);
      params.push(updates.notes);
    }
    if (updates.instant_book !== undefined) {
      setClauses.push(`instant_book = $${idx++}`);
      params.push(updates.instant_book);
    }
    if (updates.allow_enroute_pickup !== undefined) {
      setClauses.push(`allow_enroute_pickup = $${idx++}`);
      params.push(updates.allow_enroute_pickup);
    }
    if (updates.max_two_in_back !== undefined) {
      setClauses.push(`max_two_in_back = $${idx++}`);
      params.push(updates.max_two_in_back);
    }
    if (updates.prefs !== undefined) {
      setClauses.push(`prefs = $${idx++}`);
      params.push(JSON.stringify(updates.prefs));
    }

    params.push(req.params['id'] ?? '');
    const updatedRes = await query(
      `UPDATE trips SET ${setClauses.join(', ')} WHERE id = $${idx} RETURNING *`,
      params,
    );

    res.json({ success: true, data: updatedRes.rows[0] });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /trips/{id}:
 *   delete:
 *     summary: Cancel a trip
 *     tags: [Trips]
 *     security:
 *       - bearerAuth: []
 */
router.delete('/:id', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const riderId = req.user!.sub;
    const trip = await fetchTripForRider(req.params['id'] ?? '', riderId);

    if (!trip) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Trip not found' } });
      return;
    }

    if (!['open', 'full'].includes(trip.status)) {
      res.status(409).json({
        success: false,
        error: { code: 'TRIP_NOT_CANCELLABLE', message: `Cannot cancel a trip with status: ${trip.status}` },
      });
      return;
    }

    const bodyReason = (req.body as { reason?: string } | undefined)?.reason;
    const cancelReason = bodyReason?.trim() || 'Cancelled by driver';

    const cancelledBookings = await withTransaction(async (client) => {
      await client.query(
        `UPDATE trips SET status = 'cancelled', updated_at = NOW() WHERE id = $1`,
        [req.params['id'] ?? ''],
      );

      const bRes = await client.query<{ id: string; passenger_id: string }>(
        `UPDATE bookings
         SET status = 'cancelled', cancelled_at = NOW(), cancel_reason = $2, updated_at = NOW()
         WHERE trip_id = $1 AND status IN ('pending', 'accepted')
         RETURNING id, passenger_id`,
        [req.params['id'] ?? '', cancelReason],
      );
      return bRes.rows;
    });

    for (const b of cancelledBookings) {
      sendPushToUser(
        b.passenger_id,
        '🚫 Ride Cancelled by Driver',
        `Your booked ride was cancelled (${cancelReason}). Search for another ride anytime.`,
        { bookingId: b.id, screen: 'booking-detail' },
      ).catch(() => {});
    }

    res.json({
      success: true,
      data: { message: 'Trip cancelled successfully', cancelled_bookings: cancelledBookings.length },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
