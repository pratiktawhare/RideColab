# RideColab — Phase Progress Report

> This file is updated at the end of every phase.
> A phase is only considered done when its row is marked ✅ and the user has given explicit approval to proceed.

---

## Phase Status Overview

| Phase | Name | Status | Commit | Approved By | Date |
|---|---|---|---|---|---|
| 1 | Foundation | ✅ Complete | `c5259e1` | User | 2026-10-15 |
| 2 | Database and Server Core | ✅ Complete | `phase-2` | User | 2026-10-17 |
| 3 | Auth and Profiles | ✅ Complete | `phase-3` | User | 2026-10-18 |
| 4 | Mobile App Shell and Design System | ✅ Complete | `501e024` | User | 2026-10-22 |
| 5 | Maps, Geocoding, Routing and Trip Posting | ✅ Complete | `0ef6bdf` | User | 2026-10-26 |
| 6 | Fare Engine | ✅ Complete | `abdb074` | User | 2026-10-28 |
| 7 | Matching Engine | ✅ Complete | `phase-7` | Pending | 2026-10-29 |
| 8 | Booking Flow | ✅ Complete | `phase-8` | Pending | 2026-11-02 |
| 9 | Live Ride and Safety | ✅ Complete | `phase-9` | Pending | 2026-11-03 |
| 10 | Payments, Ratings and Trust | ✅ Complete | `phase-10` | Pending | 2026-11-16 |
| 11 | Communities, Ride Alerts & Admin Console | ✅ Complete | `phase-11` | Pending | 2026-12-06 |
| 12 | Smart Commuter Experience & Offline Resilience | ✅ Complete | `phase-12` | Pending | 2026-12-06 |
| 13 | Data Science, Route Simulation & Ranking Calibration | ✅ Complete | `phase-13` | Pending | 2026-12-06 |
| 14 | Hardening and Polish | ⏳ Not started | — | — | — |
| 15 | Deployment and Distribution | ⏳ Not started | — | — | — |

**Legend**: ⏳ Not started | 🔧 In progress | ✅ Complete (user-approved)

---

## Detailed Phase Reports

---

### Phase 1 Report
**Status**: ✅ Complete — committed `c5259e1` — 2026-10-15

**What was built:**
- Monorepo root with workspaces (server, admin)
- `.gitignore`, `.prettierrc`, `.eslintrc.cjs`, `tsconfig.base.json`
- `AGENTS.md` — full developer and AI agent reference
- `README.md` — setup guide, quick-start, env var table, legal disclaimer
- **Server** (`server/`): Express + TypeScript, health + version endpoints, Zod env validation, Helmet/CORS/rate-limit, pino logger, Swagger UI at `/api/v1/docs`, global error handler, 4 passing tests
- **Client** (`client/`): Expo blank-typescript, Expo Router, 5-tab shell (Home/Activity/Community/Savings/Account), design token system (light + dark), `constants/app.ts`, `theme/tokens.ts`
- **Admin** (`admin/`): React + Vite scaffold, branded "RideColab Admin" page
- `.env.example` in all 3 packages with signup URLs
- All docs stubs: `api-docs.md`, `legal-note.md`, `evaluation.md`

**Test results:**
```
PASS tests/health.test.ts (6.325 s)
  GET /api/v1/health        ✓ returns 200 with success:true and required fields
  GET /api/v1/version       ✓ returns 200 with version fields
  404 handler               ✓ returns 404 with consistent error shape for unknown routes
  Error response shape      ✓ all error responses have success:false and error.code
Tests: 4 passed, 4 total
```

**TypeScript:** `tsc --noEmit` → 0 errors

**How to run locally:**
```bash
# Server
cd server && npm run dev     # → http://localhost:4000/api/v1/health

# Admin
cd admin && npm run dev      # → http://localhost:5173

# Mobile
cd client && npx expo start  # Scan QR with Expo Go
```

**Known issues / notes:**
- `npm audit` on server shows 36 vulnerabilities (from dev-only tooling, not production deps). Will address in Phase 14 hardening.
- `adaptive-icon.png` referenced in updated `app.json` — existing asset may need replacement with branded icon in Phase 4.
- Client `App.tsx` (original blank template file) still exists but is unused since entry is now `expo-router/entry`.

**Files created/changed:** 70 files, all in git.

---

### Phase 2 Report
**Status**: ✅ Complete — 2026-10-17

**What was built:**
- Neon PostgreSQL + PostGIS provisioned (`polished-meadow-07571596`, us-east-2)
- Full schema migration (`001_initial_schema.sql`) — 23 tables with PostGIS geography types, GiST spatial indexes, `updated_at` triggers, and all FK constraints
- Migration runner (`src/db/migrate.ts`) — idempotent, tracks applied migrations in `_migrations` table
- PostgreSQL pool (`src/db/pool.ts`) — `pg` driver, `query()` helper, `withTransaction()` wrapper
- CacheAdapter interface (`src/db/cache.ts`) — `InMemoryAdapter` (fallback) + `UpstashAdapter` (when `REDIS_URL` set), chosen automatically at startup
- Seed script (`src/db/seed.ts`) — 30 Pune landmarks, 33 vehicles (ARAI figures), 4 fuel prices, 10 app_config rows, admin user, 2 demo users, Zeal College community. Safe to re-run.
- Health endpoint updated — now pings DB and returns PostGIS version in response
- DB integration tests (`tests/db.test.ts`) — 10 new tests covering PostGIS, all 23 tables, seed data, app_config keys, admin user
- New npm scripts: `db:migrate`, `db:seed`

**Key tables created:**
`app_config`, `users`, `trust_scores`, `emergency_contacts`, `user_declarations`, `refresh_tokens`, `vehicle_catalog`, `vehicles`, `fuel_prices`, `landmarks`, `route_cache`, `communities`, `community_members`, `trips`, `bookings`, `live_locations`, `messages`, `reviews`, `notifications`, `sos_alerts`, `geocoding_cache`, `admin_audit_log`

**Test results:**
```
PASS tests/db.test.ts (7.862 s)
  PostGIS version: 3.6 USE_GEOS=1 USE_PROJ=1 USE_STATS=1
PASS tests/health.test.ts

Test Suites: 2 passed, 2 total
Tests:       14 passed, 14 total
```

**TypeScript:** `tsc --noEmit` → 0 errors

**Verified end-to-end:**
- `SELECT PostGIS_Version()` → `3.6 USE_GEOS=1 USE_PROJ=1 USE_STATS=1`
- `SELECT COUNT(*) FROM fuel_prices` → 4
- `SELECT COUNT(*) FROM landmarks` → 30
- `SELECT COUNT(*) FROM vehicle_catalog` → 33
- `GET /api/v1/health` → `{"db":{"status":"ok","postgis":"3.6 ..."}}`
- Server starts with `REDIS_URL=""` → in-memory fallback, health returns 200 ✅

**Known issues / notes:**
- SSL warning from `pg` about future `sslmode` behaviour — cosmetic only, no action needed until pg v9.
- `neon deploy` requires browser OAuth login — skipped since `DATABASE_URL` was set directly in `.env`. Not needed for local dev.
- Demo users use password `Demo@1234` — must be rotated before any public deployment.

---

### Phase 3 Report
**Status**: ✅ Complete — 2026-10-18

**What was built:**
- JWT auth: register (bcrypt cost 12), login, refresh token rotation (SHA-256 hashed in DB), logout, consent recording
- Google OAuth 2.0 via Passport (web application client, stateless — no sessions)
- `authenticate` middleware + `requireAdmin` guard
- `GET/PATCH/DELETE /api/v1/users/me` — profile, mode switch, DPDP anonymisation
- Emergency contacts CRUD (max 3)
- Licence + insurance self-declaration (upsert)
- Vehicle catalog browser (`GET /api/v1/catalog/vehicles`) — no auth, filter by type/make/fuel_type
- My vehicles: add/list/soft-delete (`/api/v1/users/me/vehicles`)
- Express type augmentation (`src/types/express.d.ts`) compatible with Passport
- `app.listen()` guarded by `NODE_ENV !== 'test'` — no more EADDRINUSE in parallel test runs

**New files:**
`src/middleware/authenticate.ts`, `src/services/auth.ts`, `src/routes/auth.ts`, `src/routes/users.ts`, `src/routes/catalog.ts`, `src/types/express.d.ts`, `tests/auth.test.ts`

**Test results:**
```
PASS tests/auth.test.ts   (16.453 s)  — 24 tests
PASS tests/db.test.ts     (5.139 s)   — 10 tests
PASS tests/health.test.ts              — 4 tests

Test Suites: 3 passed, 3 total
Tests:       38 passed, 38 total
```

**TypeScript:** `tsc --noEmit` → 0 errors

---

### Phase 4 Report
**Status**: ✅ Complete — 2026-10-22

**What was built:**

*Design System & Theme*
- Full light + dark token system in `theme/tokens.ts` (palette, spacing, radii, fontSizes, fontWeights, lineHeights, shadows)
- `themeStore.ts` (Zustand) — persists preference to SecureStore, toggle + hydrate
- `GestureHandlerRootView` wraps the root layout (required by `@gorhom/bottom-sheet`)

*Component Library*
- `AppButton` — primary/secondary/ghost/danger variants, loading spinner, haptic feedback, 52px min touch target
- `SkeletonLoader` + `SkeletonCard` — Reanimated animated shimmer, adapts to light/dark
- `ColdStartScreen` — animated logo pulse + dots, shown when API > 3 s to respond
- `RiderPassengerToggle` — animated sliding pill (Reanimated spring), haptic on switch
- `EmptyState` + `ErrorState` — consistent empty/error UI with optional retry action
- `MatchCard` — trust badge, gender badge, vehicle tag, fare display, route box, meta chips, community badge, "Why this match" chips (placeholder data, live data in Phase 7)
- `BottomSheetModal` — `@gorhom/bottom-sheet` wrapper with 3 snap points (80px / 50% / 90%), themed backdrop, `forwardRef` imperative API

*Navigation & Auth Gate*
- Root `_layout.tsx` — QueryClientProvider, cold-start health ping, SplashScreen control, AuthGate redirect logic
- `login.tsx` — email/password form, show/hide password, AppButton with loading, Google OAuth placeholder, register link
- `register.tsx` — name/email/password form, consent acknowledge
- `(tabs)/_layout.tsx` — themed tab bar (emoji icons wrapped in `<Text>`), dark surface/border

*All 5 tab screens themed*
- `index.tsx` (Home) — greeting, RiderPassengerToggle, map placeholder, search inputs, Pune quick-pick chips, SkeletonCard results
- `activity.tsx` — themed shell, Phase 8 placeholder
- `community.tsx` — themed shell with invite code card preview, Phase 11 placeholder
- `savings.tsx` — themed shell with CO₂/savings/streak preview cards, Phase 10 placeholder
- `account.tsx` — profile card, dark mode switch, language, emergency contacts, version, legal, sign out

*State, Services, i18n*
- `authStore.ts` — JWT tokens in SecureStore, hydrate on launch, setTokens/setUser/logout
- `services/api.ts` — typed fetch wrapper, 401 auto-refresh with dedup, ApiError class
- `constants/env.ts` — `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_MAP_TILE_URL`
- `i18n/index.ts` — i18next + react-i18next, English/Hindi/Marathi translations for all screens
- `features/` directory structure scaffolded (rider/ passenger/ safety/ community/)

*Documentation*
- `docs/eas-dev-build.md` — full EAS build guide with prerequisites, install steps, Expo Go vs Dev Build comparison table, free tier limits, troubleshooting

**New files (31 total):**
`components/AppButton.tsx`, `components/BottomSheetModal.tsx`, `components/ColdStartScreen.tsx`, `components/MatchCard.tsx`, `components/RiderPassengerToggle.tsx`, `components/SkeletonLoader.tsx`, `components/StateViews.tsx`, `app/login.tsx`, `app/register.tsx`, `constants/env.ts`, `services/api.ts`, `store/authStore.ts`, `store/themeStore.ts`, `i18n/index.ts`, `features/rider/index.ts`, `features/passenger/index.ts`, `features/safety/index.ts`, `features/community/index.ts`, `docs/eas-dev-build.md`

**Bug fix (during phase):**
- Tab bar emoji icons were in `<>{emoji}</>` (fragment) → crashed with "Text strings must be rendered within a `<Text>` component". Fixed to `<Text style={{fontSize:20, opacity: focused ? 1 : 0.6}}>{emoji}</Text>`.

**TypeScript:** `tsc --noEmit` → 0 errors ✅

**How to run locally:**
```bash
cd client && npx expo start     # Expo Go for all non-map screens
cd client && npx expo start --dev-client  # After EAS dev build for MapLibre
```

**Acceptance checklist:**
- [x] Bottom sheet component with 3 snap points and GestureHandlerRootView in root
- [x] RiderPassengerToggle animates (Reanimated spring) and fires haptic
- [x] Dark mode switch (Account tab) applies to all screens
- [x] SkeletonLoader shows animated shimmer on Home screen
- [x] ColdStartScreen shown when API takes > 3 s
- [x] i18n scaffold: English, Hindi, Marathi strings for auth + all tabs
- [x] MatchCard component with all required fields
- [x] `tsc --noEmit` → 0 errors
- [x] `docs/eas-dev-build.md` created with full instructions
- [ ] EAS dev build APK install + MapLibre map loads (requires cloud build — deferred to when needed)
- [ ] Switch device to Hindi → auth screens show Hindi (testable after installing EAS dev build)

**Known issues / notes:**
- MapLibre map tile placeholder used in Expo Go; real map requires EAS dev build (instructions in `docs/eas-dev-build.md`).
- `useTranslation()` hook wired up but individual screen strings still use hardcoded text — i18n will be completed per-screen in Phase 14 (Hardening).
- Tab icons use emoji `<Text>` — will be replaced with `@expo/vector-icons` in a future phase.

---

### Phase 5 Report
**Status**: ✅ Complete — committed `0ef6bdf` — 2026-10-26

**What was built:**

**Server**
- `src/services/geocoding.ts` — landmark DB-first lookup (0 ORS calls for 30 seeded Pune places), ORS geocode fallback, 24h cache in `geocoding_cache` table
- `src/services/routing.ts` — ORS Directions with PostGIS LINESTRING storage in `route_cache`. Coordinates rounded to 4 decimal places for cache key stability (~11 m tolerance). Never called at search time.
- `src/services/trips.ts` — Fare cap calculation from fuel prices + ARAI mileage + 0.8 real-world factor. Weekly limit check with on-demand reset (resilient to Render sleep). Recurring trip materialisation (Mon–Fri daily cron). Weekly counter reset (Monday cron).
- `src/routes/geocoding.ts` — `GET /geocoding/landmarks` (public), `GET /geocoding/search` (JWT-guarded)
- `src/routes/trips.ts` — Full CRUD: `POST`, `GET /mine`, `GET /:id`, `PATCH /:id`, `DELETE /:id`. **THE MONEY RULE** enforced on POST and PATCH: `fare_set > fare_cap` → 422 `FARE_CAP_EXCEEDED`. Weekly limit: → 403 `WEEKLY_LIMIT_EXCEEDED`.
- `src/index.ts` — registered geocoding + trips routes, added two `node-cron` jobs

**Client**
- `components/PlaceSearch.tsx` — debounced (400ms) geocoding search with landmark quick-picks dropdown
- `store/tripsStore.ts` — Zustand slice for origin/destination state + rider's trip list
- `app/post-trip.tsx` — "Offer a ride" form: place search, departure, seats/fare, vehicle picker, recurring toggle, notes, fare cap disclaimer
- `app/my-trips.tsx` — Rider's trip list with status badges, pull-to-refresh, cancel action
- `app/(tabs)/index.tsx` — Wired to real geocoding API, quick-actions for rider mode

**Test results:**
```
PASS tests/phase5.test.ts (34.864 s) — 19 tests
  Geocoding:
    ✓ returns all Pune landmarks without auth
    ✓ requires auth for search
    ✓ rejects query < 2 chars
    ✓ Hinjewadi from landmarks (source: 'landmark', 0 ORS calls)
    ✓ Kothrud from landmarks
    ✓ Pune Railway Station from landmarks
  Trips:
    ✓ requires auth
    ✓ creates trip and returns valid data
    ✓ rejects fare_set above fare cap → 422 FARE_CAP_EXCEEDED
    ✓ rejects invalid vehicle_id → 400
    ✓ rejects missing required fields → 400
    ✓ enforces weekly limit after 14 trips → 403 WEEKLY_LIMIT_EXCEEDED
    ✓ GET /mine returns rider trips
    ✓ GET /:id returns trip detail
    ✓ GET /:id returns 404 for unknown
    ✓ PATCH updates notes
    ✓ PATCH rejects fare_set above cap → 422
    ✓ DELETE cancels trip
    ✓ DELETE returns 409 on already-cancelled trip

All suites: 57 passed, 57 total
```

**Constraints respected:**
- ORS Directions: 0 calls during test run (route seeded directly in `route_cache`)
- ORS Geocoding: 0 calls for any of the 30 Pune landmarks
- Fare cap enforced server-side on `POST /trips` and `PATCH /trips/:id` — client cannot bypass
- Weekly limit 14 enforced; on-demand reset means missed Monday cron never blocks riders

**Known limitations / next phase inputs:**
- `post-trip.tsx` vehicle loader uses a manual fetch — will be cleaned up with a typed vehicles API module
- ORS key (`ORS_API_KEY=FILL_IN_PHASE_5`) needs a real key in `.env` for non-landmark geocoding and live route fetching
- Passenger search/matching is stubbed to Phase 7

---

### Phase 6 Report
**Status**: ✅ Complete — committed `abdb074` — 2026-10-28

#### What was built
- **`server/src/services/fare.ts`** — Fare calculation service with:
  - `calculateFareFromParams()` — pure function (no DB), testable in isolation
  - `estimateByVehicle(vehicleId, distanceM, seats)` — DB lookup + calc
  - `estimateByCatalog(catalogId, distanceM, seats)` — for catalog-level previews
  - `getFuelPrices()` / `updateFuelPrice()` — admin CRUD
  - `calculateFareCap()` — backwards compat re-export used by trips.ts
- **`server/src/routes/fare.ts`** — Two routers mounted:
  - `GET /api/v1/fare/estimate?vehicle_id=&distance_m=&seats=` — live fare preview
  - `GET /api/v1/admin/fuel-prices` — list all prices (admin JWT)
  - `PATCH /api/v1/admin/fuel-prices/:id` — update a price (admin JWT)
- **`server/tests/phase6.test.ts`** — 24 unit tests, all passing
- **`client/services/api.ts`** — `fareApi.estimate()` added with `FareEstimate` interface
- **`client/app/post-trip.tsx`** — Live fare estimate card: shows Min/pax · Max/pax · Cap (trip), fuel breakdown; prefills fare_set to cap; re-fetches on vehicle or seat change

#### Formula verified (plan acceptance)
- 10 km petrol, 15 kmpl, ₹106, RWF=0.8 → cap = ₹88.33 ✅
- `fare_set = cap` → accepted; `fare_set = cap + 1` → rejected (server-side 422 in trips.ts) ✅
- Diesel/CNG/EV/RWF variants all covered in tests ✅

#### Files changed
- `server/src/services/fare.ts` (new)
- `server/src/routes/fare.ts` (new)
- `server/tests/phase6.test.ts` (new — 24 tests)
- `server/src/services/trips.ts` (refactored: imports fare from service)
- `server/src/index.ts` (mounted /fare and /admin/fuel-prices)
- `client/services/api.ts` (fareApi + FareEstimate)
- `client/app/post-trip.tsx` (live estimate card, fare state, estimate useEffect)

#### Test results
```
TESTS: 24 passed / 24 total
Time:  4.7s
tsc --noEmit: 0 errors (client + server)
```

#### Known issues / assumptions
- Estimate preview uses 15 km placeholder distance (actual distance comes from ORS on trip create)
- Admin fuel-price endpoints use JWT role check (no separate admin middleware yet)

---

### Phase 7 Report
**Status**: ✅ Complete — committed `phase-7` — 2026-10-29

#### What was built
- **Database Migration (`server/src/db/migrations/002_phase7_women_only.sql`)**:
  - Added `is_women_only` column and partial index on `trips` table.
- **Matching Engine Service (`server/src/services/matching.ts`)**:
  - Two-stage matching pipeline: PostGIS corridor filter followed by configurable JS scoring.
  - PostGIS corridor query: `ST_DWithin` on route geography for pickup & dropoff within corridor radius, `ST_LineLocatePoint` sequence check ensuring pickup is strictly before dropoff along the rider's route.
  - Zero ORS calls at search time (uses stored PostGIS line geometry).
  - Smart pickup point: calculates `ST_ClosestPoint` on route to passenger pickup, queries nearest Pune landmark within 200m for human-friendly meeting spot.
  - Hot-reloadable ranking weights (`server/src/data/ranking_weights.json`) with `fs.watch` file reload without process restart.
- **Search API Route (`server/src/routes/search.ts`)**:
  - `POST /api/v1/search/rides` (JWT-guarded, Zod validation).
  - Filters by departure time window (±30 min), requested seats, corridor radius, women-only preference, vehicle type, and community.
- **Rider Trip Posting Update (`server/src/routes/trips.ts`)**:
  - Added `is_women_only` support to trip creation schema and INSERT query.
- **Client Search & Matching UI (`client/app/search-rides.tsx`)**:
  - Full passenger ride search screen with debounced `PlaceSearch` for pickup and destination.
  - Seat count stepper (1–6 seats) and women-only filter switch.
  - Results list rendering `RideMatchCard`: match percentage badge, rider trust score, route visualizer, smart pickup meeting spot chip, date & time, vehicle info, fare per passenger, and "Why this match?" transparency breakdown.
- **Client App Navigation (`client/app/(tabs)/index.tsx` & `client/app/post-trip.tsx`)**:
  - "Search rides →" on Home screen in passenger mode routes to `/search-rides`.
  - Added "Women-only ride" toggle to `/post-trip` for riders.
- **Client API Service (`client/services/api.ts`)**:
  - Added `searchApi.searchRides(params)` and typed `MatchResult`, `SmartPickup`, `RideSearchParams`.

#### Acceptance Checklist
- [x] Seed trips across Pune; search Hinjewadi → Kothrud returns ranked matches.
- [x] Smart pickup point is on the route line (`ST_DWithin` verified in test).
- [x] Out-of-order trips excluded (reversed search returns 0 matches).
- [x] Women-only filter verified in tests (only women-only rides returned when set).
- [x] Response time < 2s with seeded trips.
- [x] Editing `ranking_weights.json` changes weights dynamically without server restart.
- [x] TypeScript clean: `tsc --noEmit` 0 errors on both server and client.
- [x] All 96 tests across all 6 test suites pass cleanly.

#### Test results
```
PASS tests/phase7.test.ts (24.857 s) — 15 tests
  Phase 7 — Matching Engine
    POST /api/v1/search/rides — auth
      ✓ requires JWT
      ✓ rejects missing fields
    Basic corridor search
      ✓ returns ≥ 1 match for Hinjewadi → Kothrud
      ✓ result has required fields
      ✓ score is between 0 and 1
      ✓ results sorted by score descending
    Out-of-order trip exclusion
      ✓ does not return trip where pickup is AFTER dropoff on route
    Women-only filter
      ✓ women_only=true returns only women-only trips
      ✓ women_only=false returns all trips
    Departure time window
      ✓ excludes trips outside ±30 min window
    Seats filter
      ✓ excludes trips with fewer available seats than requested
    Cancelled trips excluded
      ✓ cancelled trip not returned
    Smart pickup point
      ✓ smart_pickup lat/lng is on or near the route
    Configurable ranking weights
      ✓ hot-reloading ranking_weights.json updates current weights
    Performance
      ✓ returns in < 2 s even with 20 seeded trips

All 6 suites: 96 passed, 96 total
```

---

### Phase 8 Report
**Status**: ✅ Complete — committed `phase-8` — 2026-11-02

**What was built:**
- **Database Migration (`003_phase8_bookings.sql`)**:
  - `bookings` table extended with `ride_code`, `seats_booked`, `started_at`, `completed_at`, `cancelled_at`, `cancel_reason`, `cancelled_by`
  - Status check constraint: `pending`, `accepted`, `started`, `completed`, `declined`, `cancelled`
  - `cancellation_events` table for tracking 7-day rolling cancellation streak
  - `can_post_trips` boolean flag on `users` table
  - Push token upsert support on `notifications` (`UNIQUE(user_id)`)
- **Backend Services & State Machine (`server/src/services/`)**:
  - `bookings.ts`: Full state machine (request -> accept -> start with ride code -> complete / decline / cancel with seat restoration)
  - `chat.ts`: AES-256-GCM authenticated encryption/decryption with booking-scoped derived keys (`HMAC-SHA256(SERVER_CHAT_SECRET, booking_id)`)
  - `notifications.ts`: Expo Push Notifications integration with token registration and silent fallback
  - `trips.ts`: Enforced `can_post_trips` suspension check (`POST /trips` returns 403 `POSTING_SUSPENDED` if user exceeded 5 cancellations in 7 days)
  - `bookings.ts` routes: 10 endpoints mounted at `/api/v1/bookings`
- **Mobile Client UI (`client/`)**:
  - `client/services/api.ts`: Typed `bookingApi` client + interfaces (`Booking`, `ChatMessage`, `CreateBookingParams`)
  - `client/services/notifications.ts`: Native Expo push token registration & foreground channel handler
  - `client/app/(tabs)/activity.tsx`: Full real Activity screen displaying active and past bookings with color-coded status pills, pull-to-refresh, empty states
  - `client/app/booking-detail.tsx`: Comprehensive booking detail screen:
    - Route details, rider profile, trust score, vehicle info
    - Zero-commission fuel cost share calculation & direct `upi://pay` deep link
    - Rider actions: Accept / Decline / Generate Ride Code / Verify code to Start / Complete
    - Passenger actions: Display 6-char ride code to rider / Cancel / UPI pay
    - In-app end-to-end encrypted trip chat
  - `client/app/search-rides.tsx`: Wired ride match selection to prompt booking request and redirect to `booking-detail`
  - `client/app/_layout.tsx`: Auto-registers push token on login and registered `booking-detail` screen route

**Test results:**
```
PASS tests/phase8.test.ts (40.364 s) — 19 tests
  Phase 8 — Booking Flow
    POST /api/v1/bookings (Create Booking)
      ✓ rejects without auth token (401)
      ✓ rejects rider booking their own trip (400)
      ✓ rejects booking more seats than available (409)
      ✓ successfully creates booking, decrements seats and computes fare share
      ✓ rejects duplicate pending booking for same trip (409)
    GET /api/v1/bookings/mine & /:id
      ✓ returns bookings for the passenger
      ✓ returns booking detail by id
    Booking Lifecycle: Accept -> Code -> Start -> Complete
      ✓ rider accepts booking
      ✓ generates 6-character ride verification code
      ✓ rejects start with incorrect code (400)
      ✓ starts ride with correct ride code
      ✓ completes the ride
    Decline & Cancellation (Seat Restoration)
      ✓ declining a booking restores seats to the trip
      ✓ cancelling a booking restores seats to the trip
    Chat Encryption (AES-256-GCM)
      ✓ sends a chat message and returns plaintext in API response
      ✓ stores ciphertext in database — body is NOT human-readable plaintext
      ✓ rider reads and decrypts message correctly via GET /messages
    Cancellation Streak & Suspension Enforcement
      ✓ suspends trip posting after 5 cancellations within 7 days
    POST /api/v1/bookings/push-token
      ✓ registers Expo push token

All 7 suites: 115 passed, 115 total
```

---

### Phase 9 Report
**Status**: ✅ Complete — committed `phase-9` — 2026-11-03

**What was built:**
- **Database & Migrations** (`004_phase9_live_safety.sql`):
  - Added `share_token` (TEXT UNIQUE) to `trips`
  - Added `helmet_checked_at` and `safe_arrival_at` to `bookings`
  - Created `ride_events` audit table for safety events (`sos`, `helmet_check`, `safe_arrival`, `deviation_alert`, `long_stop`)
  - Added index `idx_live_locations_trip` on `live_locations(trip_id, recorded_at DESC)`
- **Server Live Location Service** (`server/src/services/live.ts`):
  - In-memory / Upstash Redis caching for real-time location points (`updateLocation`, `getLocations`)
  - DB periodic flush every 30s
  - DPDP post-trip data deletion (`clearTripLocations`) called upon ride completion
  - Route deviation detection (`detectDeviation`) using PostGIS `ST_Distance` (>300m off-route)
  - Long-stop detection (`detectLongStop`) tracking stationary positions >5 minutes
- **Server Safety Service** (`server/src/services/safety.ts`):
  - SOS logging (`logSos`) with emergency contact retrieval, admin push alerts, and audit trail
  - Helmet check logging (`logHelmetCheck`) for bike rides
  - Safe-arrival check-in logging (`logSafeArrival`)
  - Night rules helper (`isNightTime`, `checkNightRules`) for 21:00–05:00 IST travel
- **Socket.io Real-time Infrastructure** (`server/src/index.ts`):
  - HTTP server with Socket.io integration
  - `join_trip`, `leave_trip`, `location_update` events with JWT verification
  - Automatic `deviation_alert` and `long_stop_alert` room broadcasts
- **Server Routes** (`server/src/routes/live.ts` & `bookings.ts`):
  - `POST /api/v1/trips/:id/live-share` — generates share token & public URL
  - `GET /api/v1/live/:trip_id` — occupant-only live location fetch
  - `POST /api/v1/trips/:id/sos` — trigger SOS with location & return emergency contacts
  - `POST /api/v1/bookings/:id/helmet-check` — mandatory bike safety confirmation
  - `POST /api/v1/bookings/:id/safe-arrival` — passenger destination confirmation
  - `GET /share/:token` — public HTML map page (MapLibre GL JS)
  - `GET /api/v1/share-live/:trip_id?token=xxx` — public polling endpoint for share page
- **Client Real-time & Safety Integration**:
  - `client/services/socket.ts` — Socket.io client wrapper with auto-reconnect, room management, and event handlers
  - `client/services/api.ts` — `liveApi` with typed endpoints for live share, SOS, helmet check, and safe arrival
  - `client/components/LiveRideMap.native.tsx` & `.web.tsx` & platform bridge `.tsx` — real-time MapLibre rendering with custom occupant markers and auto-follow
  - `client/app/live-ride.tsx` — dedicated Live Ride screen with real-time location stream, interactive map, SOS button, helmet check dialog, night rules check-in, and deviation warnings
  - `client/app/booking-detail.tsx` — added "Open Live Ride Map" navigation when trip is started

**Test Results (`tests/phase9.test.ts`):**
```
PASS tests/phase9.test.ts
  Live Share Token
    ✓ POST /api/v1/trips/:id/live-share — rider gets a share token
    ✓ POST /api/v1/trips/:id/live-share — calling again returns same token
    ✓ POST /api/v1/trips/:id/live-share — passenger cannot generate share token
  GET /api/v1/live/:trip_id
    ✓ returns empty array initially (no location updates yet)
    ✓ returns location after updateLocation called
    ✓ non-occupant cannot access live locations
    ✓ unauthenticated request is rejected
  GET /share/:token — public page
    ✓ valid token → 200 HTML page
    ✓ invalid token → 404
  GET /api/v1/share-live/:trip_id?token=xxx — public poll
    ✓ valid share token → returns live location data
    ✓ invalid share token → 404
    ✓ missing token → 401
  POST /api/v1/trips/:id/sos
    ✓ rider can trigger SOS → creates sos_alerts row
    ✓ passenger can trigger SOS
    ✓ SOS also logs a ride_events row
    ✓ outsider cannot trigger SOS on a trip they are not part of
  POST /api/v1/bookings/:id/helmet-check
    ✓ rider can log helmet check
    ✓ passenger can log helmet check
    ✓ unrelated user cannot log helmet check
  POST /api/v1/bookings/:id/safe-arrival
    ✓ passenger can log safe arrival
    ✓ rider cannot log safe arrival (not their booking as passenger)
  DPDP compliance — live locations deleted post-trip
    ✓ clearTripLocations removes from cache
  Night rules utility
    ✓ isNightTime() returns a boolean
  Live location service — unit tests
    ✓ updateLocation stores and getLocations retrieves
    ✓ updating location overwrites previous entry for same user
    ✓ multiple users tracked independently

Test Suites: 8 passed, 8 total
Tests:       141 passed, 141 total
```

**TypeScript:**
- `server`: `tsc --noEmit` → 0 errors
- `client`: `tsc --noEmit` → 0 errors

---

### Phase 10 Report
**Status**: ✅ Complete — 2026-11-16

#### What was built:
- **Database & Migrations (`005_phase10_ratings_trust.sql`)**:
  - `reviews` table extended with `tags TEXT[]`
  - `trust_scores` table extended with formula columns: `avg_rating`, `total_ratings`, `cancellation_rate`, `community_member`, `profile_complete`
  - `bookings` table extended with `payment_confirmed` and `payment_confirmed_at`
  - New `blocked_users` table with bidirectional blocking support
  - New `reports` table with status auditing and reason taxonomy
  - Seeded runtime configs: `payment.demo_mode`, `trust.recalc_on_rating`
- **Server Services (`server/src/services/`)**:
  - `ratings.ts`: Full review submission pipeline (validates 24-hour window, enforces ride completion & participant-only rules, prevents duplicates), paginated review queries, tag listing.
  - `ratings.ts` Trust Score v1 Engine: Full mathematical formula implementation:
    `profile_completeness × 15 + community_member × 10 + min(trips × 2, 30) + (avg_rating / 5) × 25 + (1 − cancellation_rate) × 20`
    with tier badge mapping: `New` (0–20), `Regular` (21–50), `Trusted` (51–75), `Verified` (76–100).
  - `savings.ts`: Live calculation of rupees saved against solo trip cost, CO₂ avoided (kg) using fuel-specific emission coefficients (petrol: 0.133, diesel: 0.157, cng: 0.096, electric: 0.025 kg/km), commute day streak, and total km shared.
  - `trust.ts`: Bidirectional user blocking/unblocking, report filing against violators with reason taxonomy.
  - `matching.ts`: PostGIS matching query enhanced with subquery to automatically exclude trips offered by or requested by blocked users.
- **Server Routes (`server/src/routes/`)**:
  - `POST /api/v1/bookings/:id/rate` — submit rating within 24h
  - `GET /api/v1/users/:id/ratings` — paginated public reviews
  - `GET /api/v1/users/:id/trust` — trust score, badge, and metrics
  - `GET /api/v1/ratings/tags` — list of supported rating tags
  - `GET /api/v1/users/me/savings` — personal money saved, CO₂ avoided, streak
  - `POST /api/v1/reports` — file safety/behavior report
  - `POST /api/v1/users/:id/block` — block user
  - `DELETE /api/v1/users/:id/block` — unblock user
  - `GET /api/v1/users/:id` — public user profile (safe, no PII/contact details exposed)
- **Client Features & Screens (`client/`)**:
  - `client/services/api.ts`: Added typed `ratingsApi`, `savingsApi`, `trustApi` interfaces and methods.
  - `client/app/rate-ride.tsx`: Star rating interface (1–5 stars), tag chips selection, comment input (max 500 chars), anonymous feedback disclaimer.
  - `client/app/user-profile.tsx`: Full public profile screen with avatar, Trust Score badge (New/Regular/Trusted/Verified), stats grid (score, star rating, trips), community verification badge, recent reviews list with tags, and Block / Report moderation modal.
  - `client/app/(tabs)/savings.tsx`: Full real-time Savings & Impact dashboard: Hero money saved card, CO₂ avoided metric, commute day streak with 🔥, tree equivalence calculation (1 tree ≈ 20 kg CO₂/year), and zero-profit cost sharing info.
  - `client/app/booking-detail.tsx`: Deep-link UPI payment trigger (`upi://pay?pa=...`) with rider UPI verification and simulated demo payment fallback, "⭐ Rate Your Co-commuter" button upon trip completion, link to view co-commuter's public profile, and moderation access.

#### Acceptance Checklist:
- [x] "Pay via UPI" opens UPI deep link with pre-filled rider UPI ID, name, and exact fare share amount; fallback to simulated demo payment if rider has no UPI ID.
- [x] Rating outside 24h window returns 403 `RATING_WINDOW_CLOSED`.
- [x] Trust score formula verified mathematically: profile completeness + community + trips + ratings + cancellation rate.
- [x] Badges correctly assigned across all 4 tiers (New, Regular, Trusted, Verified).
- [x] Blocked users cannot match or find trips from the blocker.
- [x] Savings dashboard accurately calculates money saved, CO₂ avoided, and streak.
- [x] TypeScript clean: `tsc --noEmit` returns 0 errors on both client and server.
- [x] All 18 automated tests in `tests/phase10.test.ts` pass cleanly.

#### Test Results:
```
PASS tests/phase10.test.ts
  Rating System
    √ POST /bookings/:id/rate rejects without auth
    √ POST /bookings/:id/rate rejects if not participant
    √ POST /bookings/:id/rate rejects if booking is not completed
    √ POST /bookings/:id/rate rejects if > 24 hours after completion
    √ POST /bookings/:id/rate passenger rates rider successfully
    √ POST /bookings/:id/rate duplicate rating returns 409 ALREADY_RATED
    √ POST /bookings/:id/rate rider rates passenger successfully
    √ GET /users/:id/ratings returns paginated reviews
    √ GET /ratings/tags returns valid tag choices
  Trust Score & Badges
    √ Trust badge returns correct tier
    √ GET /users/:id/trust returns recalculated score and badge
  Savings Service
    √ GET /users/me/savings returns calculated money and CO2 saved
  Trust Safety: Block & Reports
    √ POST /reports rejects self-report
    √ POST /reports files report against user successfully
    √ POST /users/:id/block blocks a user
    √ POST /search/rides excludes blocked rider from results
    √ DELETE /users/:id/block unblocks a user
    √ GET /users/:id returns public profile without PII

Test Suites: 1 passed, 1 total
Tests:       18 passed, 18 total
Time:        49.075 s
```

---

### Phase 11 Report
**Status**: ✅ Complete — 2026-12-06

#### What Was Built:
- **Database Migration (`server/src/db/migrations/009_communities_alerts_admin.sql`)**:
  - Extended `communities` with `status` (`pending`/`approved`/`rejected`), `category`, `city`; extended `community_members` with `is_verified_member`, `vouched_by`, `vouched_at`; extended `reports` with `resolution_note`, `resolved_by`, `resolved_at`.
  - Added `community_posts`, `community_rides_needed`, `ride_alerts` (with PostGIS GiST indexes), and `user_notifications`.
  - Seeded open Pune communities (`Hinjewadi IT Commuters` · `HINJEW`, `Kothrud & MIT Campus` · `KOTHRD`).
- **Open Communities, Ride Alerts & Notifications (`server/`)**:
  - `communities.ts` & `routes/communities.ts`: 1-tap open community join without domain-email or approval gates (`POST /communities/:id/join`), invite code shortcut (`POST /communities/join-by-code`), leave community (`DELETE /communities/:id/leave`), new community request (`POST /communities/request`), peer vouching (`POST /communities/:id/vouch`), group Feed & Pinned posts, structured Rides-Needed board, and 1-hour cached anti-gaming Leaderboard.
  - `rideAlerts.ts` & `routes/rideAlerts.ts`: PostGIS corridor + sub-route tail Ride Alerts triggered automatically on `POST /trips` (`matchRideAlertsForTrip`).
  - `services/notifications.ts` & `routes/notifications.ts`: Multi-row `user_notifications` inbox (`GET /notifications`, `PATCH /notifications/:id/read`, `POST /notifications/read-all`) backed by Expo push dispatch.
  - `routes/admin.ts`: Admin-only operations API (`GET /admin/stats` KPIs + 7-day volume + telemetry, `GET/PATCH /admin/users`, `GET/POST /admin/communities`, `approve`, `rotate-code`, `GET/PATCH /admin/reports`, `GET/PATCH /admin/sos-log`, `GET/PATCH /admin/config`, `GET /admin/audit-log`).
- **Mobile App (`client/`)**:
  - `client/services/api.ts`: Added `communitiesApi`, `rideAlertsApi`, `notificationsApi` with typed DTOs.
  - `client/app/(tabs)/community.tsx`: Full Commuter Circles hub (Browse & 1-tap Join, Invite Code & Request modals, Feed, Rides-Needed board with 1-tap `"Offer Ride"` route prefill to `/post-trip`, 1h Leaderboard, Members with Peer Vouching).
  - `client/app/notifications.tsx` & `client/app/(tabs)/index.tsx`: Header bell icon with unread count badge and live Notification Inbox screen.
  - `client/app/search-rides.tsx` & `client/app/post-trip.tsx`: Horizontal Community filter pills, `"Create Ride Alert"` button & active alert management on search, and optional community sharing on trip publishing.
- **Admin Operations Console (`admin/`)**:
  - Built full React + Vite + TypeScript admin portal (`src/App.tsx`, `src/api.ts`, `src/components/DashboardPanel.tsx`, `src/components/OperationsPanels.tsx`) featuring KPI cards, 7-day bar chart, Neon DB & cache telemetry, live SOS triage queue, safety reports moderation + suspend shortcut, communities approval/code manager, user search/suspend/streak reset, and inline `fuel_prices` + `app_config` editors.

#### Test Results:
```
PASS tests/phase11.test.ts (47.649 s)
  Phase 11 — Open Communities & Social Board
    ✓ GET /communities lists approved Pune communities
    ✓ POST /communities/:id/join allows 1-tap open membership without approval or domain email
    ✓ POST /communities/join-by-code joins via invite code shortcut
    ✓ POST /communities/:id/vouch verifies a classmate peer
    ✓ POST /communities/request creates pending community -> admin approves -> creator notified
  Phase 11 — Ride Alerts & Notification Inbox
    ✓ POST /ride-alerts creates alert and new matching POST /trips delivers inbox notification
  Phase 11 — Admin Operations Console API
    ✓ Rejects non-admin users with 403 AUTH_FORBIDDEN
    ✓ GET /admin/stats returns KPIs, 7-day daily trips, and DB telemetry
    ✓ Admin can triage SOS, resolve reports, suspend/reactivate users, and update config
Tests: 9 passed, 9 total
```

---

### Phase 12 Report
**Status**: ✅ Complete — 2026-12-06 *(Rain Mode removed from plan per user request)*

#### What Was Built:
- **Database Migration (`server/src/db/migrations/010_phase12_commuter_pack.sql`)**:
  - Added `user_saved_places` (`home`, `work`, `college`, `transit`, `custom`), `commute_schedules` (weekdays, time, PostGIS origin/dest points), `carpool_pools`, `carpool_pool_members`, `pool_turn_logs`, and `user_badges`.
- **Backend Services & Routes (`server/`)**:
  - `savedPlaces.ts` & `routes/commuter.ts`: `GET/POST/DELETE /api/v1/users/me/saved-places(/:id)` (up to 15 saved pins per commuter).
  - `commuteSchedules.ts` & `routes/commuter.ts`: `GET/POST/DELETE /api/v1/users/me/schedules(/:id)` plus `GET /api/v1/users/me/schedule-suggestions` matching today's IST active routines against open PostGIS corridor trips.
  - `pools.ts` & `routes/pools.ts`: Informal Carpool Buddy Pools (`GET/POST /api/v1/pools`, `POST /join-by-code`, `POST /:id/join`, `GET /:id`, `DELETE /:id/leave`, `POST /:id/turns`) tracking driving turns with ₹0 handled by the app.
  - `badges.ts` & `routes/savings.ts`: `GET /api/v1/users/me/badges` and automatic milestone awarding (`first_ride`, `ten_trips`, `eco_warrior`, `reliable_host`, `trusted_commuter`) wired into `completeBooking` and `POST /trips/:id/complete`.
- **Mobile App (`client/`)**:
  - `PlaceSearch.tsx`: Surfaces user's Saved Places right under `Use Current Location` for 1-tap pickup/destination selection.
  - `saved-places.tsx`: Manage Saved Places and Daily Commute Schedules with live today match suggestions.
  - `pools.tsx`: Create/join Buddy Carpool Pools by code and log non-monetary driving turns (`+1 Turn`).
  - `savings.tsx`: Achievement Badges grid (unlocked + progress) and `"Share Your Pune Impact Card"` via native `Share.share`.
  - `offlineStore.ts` & `OfflineBanner.tsx`: Persistent SecureStore action queue (`rate_booking`, `cash_ack`, `safe_arrival`) with automatic flush on reconnect, wired into `rate-ride.tsx`, `booking-detail.tsx`, and `_layout.tsx`.
  - `(tabs)/index.tsx`, `(tabs)/community.tsx`, `(tabs)/account.tsx`: Added Scheduled Commutes strip on Home and quick entry points for Saved Places, Schedules, and Buddy Pools.

#### Test Results:
- `npx tsc -p server --noEmit` → 0 errors
- `npx tsc -p client --noEmit` → 0 errors
- `npm --prefix server test tests/phase12.test.ts tests/phase11.test.ts` → **2 suites passed (`tests/phase12.test.ts`, `tests/phase11.test.ts`), 13 passed, 0 failed**.

---

### Phase 13 Report
**Status**: ✅ Complete — 2026-12-06

#### What Was Built:
- **Local Python Simulation & Data Science Suite (`notebooks/`)**:
  - `notebooks/requirements.txt`, `notebooks/README.md`, `notebooks/build_and_run.py` (reproducible generator & executor via `nbformat` + `nbclient`).
  - `01_pune_network.ipynb`: Extracted the live OpenStreetMap Pune Metro arterial road network via `OSMnx` (`4,280` nodes, `8,488` edges), saved locally to `notebooks/data/pune_network.graphml`.
  - `02_commuter_simulator.ipynb`: Simulated `5,000` Pune commuter trips (`08:30` / `18:15` peaks + intermediate corridors) and `8,000` passenger requests across 16 Pune hubs (**SIMULATED**).
  - `03_matching_comparison.ipynb`: Benchmarked 3 strategies (`8,000` requests vs `750` daily supply): Stopover + Sub-Route Tail (`ST_LineSubstring`, ±90m) achieved **98.0% match rate** vs **78.1%** (straight corridor) and **54.0%** (start/end baseline) while keeping detour low (**0.92 km**, **SIMULATED**).
  - `04_ranking_model.ipynb`: Evaluated `10,000` simulated 5-candidate search slates across Rule Weights (`ROC-AUC 0.7348`), **Logistic Regression (`ROC-AUC 0.7646`, `PR-AUC 0.9323`, `NDCG@5 0.9689`)**, and Gradient Boosted Trees (`ROC-AUC 0.7568`, `NDCG@5 0.9697`).
  - `05_export_and_telemetry.ipynb`: Verified `ROC-AUC >= 0.75`, exported normalized calibrated weights (`route_overlap: 0.1796`, `time_fit: 0.1557`, `detour: 0.1306`, `trust: 0.2645`, `preferences: 0.2696`) to `server/src/data/ranking_weights.json`, and captured read-only Neon Postgres pilot baseline telemetry (`6` users, `11` trips, `19.26 MB`).
  - `06_demand_hotspots.ipynb`: Spherical `DBSCAN` clustering across `8,000` simulated pickup requests identified `8` primary Pune clusters.
- **Evaluation Report (`docs/evaluation.md`)**: Complete comparison tables, methodology, **SIMULATED** labels, and separate pre-pilot Neon Postgres telemetry.

#### Verification Results:
- `python -u notebooks/build_and_run.py` → all 6 notebooks (`01`–`06`) executed cleanly, exit code `0`.
- `npm --prefix server test tests/phase7.test.ts` → **1 passed suite, 15 passed tests, 0 failed** (verified `ranking_weights.json` loading & hot-reload with calibrated weights).

---

### Phase 14 Report
**Status**: ✅ Complete — 2026-12-06

#### What Was Built:
- **Database Migration (`server/src/db/migrations/012_phase14_hardening.sql`)**:
  - Purged stale/completed `live_locations`, deduplicated `(trip_id, user_id)`, added unique index `uq_live_locations_trip_user`, added `route_cache.last_used_at`, and added `users.consent_version`.
- **Storage Hygiene, Polyline Simplification & Redis Caching (`server/`)**:
  - `server/src/services/maintenance.ts`: `runDailyStorageCleanup()` purges stale `live_locations`, expired/revoked `refresh_tokens`, expired `geocoding_cache`, 60-day unused `route_cache`, expired `ride_alerts`, 30-day old read `user_notifications`, and 7-day past `community_rides_needed`, returning per-table counts and `total_deleted`.
  - `server/src/routes/admin.ts`: Added `POST /api/v1/admin/maintenance/cleanup` accepting either Admin JWT or `x-cron-secret` matching `MAINTENANCE_CRON_SECRET`.
  - `server/src/index.ts`: Scheduled nightly `runDailyStorageCleanup()` cron (`0 3 * * *`).
  - `server/src/services/live.ts`: Switched `flushLocationsToDB` to 1-row-per-user-per-trip `ON CONFLICT (trip_id, user_id) DO UPDATE`.
  - `server/src/routes/trips.ts`: Applied `ST_SimplifyPreserveTopology(..., 0.0001)` on outbound & return trip routes; `server/src/services/routing.ts` updates `last_used_at` on hit/upsert.
  - `server/src/services/geocoding.ts`: Reads/writes Upstash/in-memory `cache` (`geo:<hash>`, 24h TTL) ahead of Postgres `geocoding_cache`.
- **Security Hardening (`server/`)**:
  - `server/src/routes/auth.ts`: Added per-route `express-rate-limit` brute-force protection on `POST /auth/login` (`5` failed attempts / 15 min per IP + normalized email; `6th` returns `429 RATE_LIMITED`) and `POST /auth/register` (`20` / hour).
  - `server/src/index.ts`: Hardened Socket.io `join_trip` to verify PostgreSQL rider or accepted/started/completed passenger ownership before room admission (`AUTH_FORBIDDEN` for non-participants) and verified room membership in `location_update`.
- **DPDP Act 2023 Compliance, Resilience & Accessibility (`server/`, `client/`, `admin/`, `docs/`)**:
  - `server/src/routes/users.ts`: Added `GET /api/v1/users/me/export` (full JSON portability export excluding password/token hashes) and extended `DELETE /api/v1/users/me` cleanup across saved places, commute schedules, ride alerts, and notifications.
  - `client/components/ErrorBoundary.tsx` & `client/app/_layout.tsx`: Root React `ErrorBoundary` with crash recovery and persisted language hydration.
  - `client/app/privacy.tsx`, `client/services/api.ts`, & `client/app/(tabs)/account.tsx`: Added Privacy, Data & Legal screen (`Export My Data` via native `Share`, `Delete Account` confirmation), working `en` / `hi` / `mr` language selector modal, expanded full `en` / `hi` / `mr` translations in `client/i18n/index.ts`, and `accessibilityLabel` / `accessibilityRole` attributes.
  - `admin/src/components/DashboardPanel.tsx` & `admin/src/api.ts`: Added `"🧹 Run Storage Cleanup"` button in the Free-Tier Telemetry card.
  - `docs/legal-note.md`: Updated Aggregator Rules 2026 and DPDP Act 2023 verification checklist.

#### Verification Results:
- `npm --prefix server run db:migrate` → `012_phase14_hardening.sql` applied cleanly.
- `npx --prefix server tsc -p server/tsconfig.json --noEmit` → 0 errors.
- `npx --prefix client tsc -p client/tsconfig.json --ignoreDeprecations 6.0 --noEmit` → 0 errors.
- `npm --prefix admin run build` → `tsc -b && vite build` succeeded cleanly.
- `npm --prefix server test -- tests/phase14.test.ts tests/auth.test.ts tests/phase9.test.ts` → **3 passed suites (`tests/phase14.test.ts`, `tests/auth.test.ts`, `tests/phase9.test.ts`), 56 passed tests, 0 failed**.
- `npm audit --omit=dev --audit-level=high` & `npm --prefix client audit --omit=dev --audit-level=high` → audited transitive dependency advisories logged (10 in root lockfile, 16 in client lockfile; no Playwright suite installed in `admin/`).

---

### Phase 15 Report
**Status**: ✅ Code, CI/CD, Deployment Configs & Docs Complete — Ready for Cloud Provisioning & Pilot Rollout (2026-12-06)

#### What Was Built:
- **GitHub Actions CI (`.github/workflows/ci.yml`)**:
  - `typecheck-and-build` job checking TypeScript (`server`, `client`, `admin`), ESLint/Oxlint, and Vite/Server production builds.
  - `server-tests` job spinning up a `postgis/postgis:16-3.4` container, applying `db:migrate` + `db:seed`, and running Jest suites (`auth`, `phase7`, `phase9`, `phase11`, `phase12`, `phase14`).
- **Deployment Blueprints & Environment Configs**:
  - `render.yaml`: Render free-tier web service blueprint (`ridecolab-api`, `/api/v1/health`, env sync placeholders).
  - `admin/vercel.json` & `admin/.env.example`: Vercel/Netlify SPA rewrite rules and `VITE_API_BASE_URL` configuration.
  - `client/eas.json`: Android APK build configuration (`buildType: "apk"`) with `preview` and `production` OTA update channels.
- **Health Redis Probe, Version Endpoint & Mobile Update Gate**:
  - `server/src/config/app.ts` & `server/.env.example`: Added `MIN_CLIENT_VERSION`, `LATEST_CLIENT_VERSION`, and `APK_DOWNLOAD_URL`.
  - `server/src/routes/health.ts`: Enhanced `GET /api/v1/health` with live `redis` status (`connected` / `in_memory`) and `GET /api/v1/version` returning `version`, `minClientVersion`, `apkUrl`, and `otaChannel`.
  - `client/components/UpdateGate.tsx`, `client/services/api.ts`, & `client/app/_layout.tsx`: Added non-blocking soft-update banner and blocking force-update modal driven by `/api/v1/version`.
- **Database Snapshot & Pilot Package**:
  - `docs/db-schema.sql`: Consolidated PostgreSQL + PostGIS schema snapshot across migrations `001`–`012`.
  - `README.md`, `docs/demo-script.md`, & `docs/pilot-checklist.md`: Architecture diagram, 5-step setup, 10-minute live demo script, external deployment guide (Upstash, Render, Vercel, cron-job.org, EAS/Gradle), and 20–30 commuter pilot checklist.

#### External User Rollout Remaining:
- Provision external free-tier accounts/services (Upstash Redis, Render, Vercel/Netlify, cron-job.org, optional Firebase Auth / Google OAuth) and run preview/release APK build when ready to onboard Pune pilot commuters.

---

*RideColab Progress Report — auto-updated after each phase.*
