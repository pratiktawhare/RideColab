# RideColab — Complete Implementation Plan
### "Share the road. Split the cost. Nobody profits."

> **App name constant**: `APP_NAME = "RideColab"` in `server/src/config/app.ts` and `client/constants/app.ts`
> **This document wins** over `docs/project-brief.pdf` wherever they conflict.

---

## ⚠️ CRITICAL PROCESS RULES — READ BEFORE STARTING

**You MUST complete each phase fully before moving to the next.**

At the end of every phase you must:
1. Run linting, type-checks and automated tests.
2. Actually run and verify the functionality (start the server, call endpoints, check screens).
3. Produce a **Phase Report** in `docs/progress-report.md` covering: what was built, files changed, how to run and test it, test results, screenshots/recordings where possible, known issues, and assumptions made.
4. Make a **git commit** with message: `phase-N: <short description>`.
5. Update `docs/progress-report.md` to mark the phase ✅ Complete.
6. **STOP and ask the user: "Phase N is complete. Approve and continue to Phase N+1?"**

**Never start the next phase until the user replies with explicit approval.**

### 🔑 API Keys and Secrets Rule (MANDATORY)

**Whenever a phase requires an API key, database URL, or any secret value:**
1. **STOP immediately** — do not proceed or use placeholder values in real config.
2. Create or update the `.env.example` file with the variable name and a clear description.
3. **Tell the user exactly what is needed**, where to get it (with the signup/settings URL), and which file to put it in.
4. Wait for the user to confirm they have filled in the `.env` file before continuing.

**Examples of when to stop and ask:**
- `DATABASE_URL` — Neon PostgreSQL connection string (Phase 2)
- `REDIS_URL` — Upstash Redis REST URL (Phase 2, optional)
- `ORS_API_KEY` — OpenRouteService API key (Phase 5)
- `MAP_TILE_URL` — OpenFreeMap or MapTiler tile style URL (Phase 4)
- `EXPO_PUBLIC_API_URL` — Your server's URL (Phase 4)
- `SERVER_CHAT_SECRET` — Secret for chat encryption key derivation (Phase 8)
- `EXPO_PUSH_ACCESS_TOKEN` — Expo push notification token (Phase 8)
- `GOOGLE_CLIENT_ID` — Google OAuth client ID (Phase 3, optional)
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` — Seed admin user credentials (Phase 2)

**Never hardcode a secret. Never skip asking. Never assume the user has already set it.**

---

## Decisions & Clarifications Log

| # | Decision | Detail |
|---|---|---|
| 1 | App name | **RideColab** everywhere (not PoolRide). |
| 2 | Photo uploads | **Removed** — no vehicle or profile photo uploads anywhere in the app. |
| 3 | Chat encryption | **Added** — AES-256-GCM; key derived per booking via HKDF; stored as encrypted body + IV. |
| 4 | E2E testing | **Supertest** for server, **Playwright** for admin panel. No Detox. |
| 5 | Live location DB writes | Batch writes — hot state in Redis/in-memory; async DB flush every 30 s. |

---

## Project-Brief Reconciliation Notes

The brief (docs/project-brief.pdf) mentions OTP/phone login and a Python FastAPI ML service.
This plan replaces those with email+password JWT auth (optional free Google OAuth) and Node.js-based
ranking with JSON weights exported from local notebooks. All other brief content is preserved.

---

## Repository Layout

```
RideColab/
├── client/                  # React Native · Expo · TypeScript · Expo Router
│   ├── app/                 # Expo Router screens
│   ├── components/
│   ├── features/            # rider/ passenger/ community/ safety/
│   ├── services/            # api/ location/ notifications/ socket/
│   ├── store/               # Zustand slices
│   ├── theme/               # design tokens (light/dark)
│   ├── i18n/                # en/ hi/ mr/
│   └── assets/
├── server/                  # Express · TypeScript
│   └── src/
│       ├── routes/
│       ├── controllers/
│       ├── services/        # matching/ fare/ routing/ live/ trust/ notifications/
│       ├── db/              # migrations/ queries/
│       ├── middleware/
│       ├── data/            # vehicle_mileage.csv  ranking_weights.json
│       ├── utils/
│       └── index.ts
├── admin/                   # React · Vite · TypeScript
├── notebooks/               # Python — local only
├── docs/                    # PDFs, plans, API docs, legal note, progress report
├── README.md
├── AGENTS.md
└── .gitignore
```

---

## Global Tech Stack

| Layer | Choice |
|---|---|
| Mobile | Expo SDK 51+, React Native, Expo Router, TypeScript |
| Maps | @maplibre/maplibre-react-native (EAS dev build required) |
| State | Zustand + TanStack React Query |
| Backend | Node.js 20 LTS, Express 5, TypeScript, Socket.io |
| DB | PostgreSQL 16 + PostGIS on Neon free tier |
| Cache | Upstash Redis free (in-memory fallback behind CacheAdapter interface) |
| Routing | OpenRouteService free (2K directions/day) — cached aggressively |
| Geocoding | ORS geocoding (1K/day) + built-in Pune landmarks table |
| Map Tiles | OpenFreeMap (config URL, switchable) |
| Push | Expo Push Service (free) |
| Build | EAS Build (preview APK) + EAS Update (OTA) |
| Admin | React + Vite on Vercel/Netlify free |
| Auth | bcrypt + JWT access (15 min) + refresh (7 days), optional Google OAuth |
| Payments | UPI deep link (upi://pay) — no money handled by us |
| Weather | Open-Meteo (free, no key) |
| Testing | Jest + Supertest (server), Jest + RNTL (client), Playwright (admin) |
| Lint | ESLint + Prettier |
| API Docs | swagger-jsdoc + swagger-ui-express |

---

## Local Dev Quick Reference

```
Terminal 1: cd server && npm run dev       → http://localhost:4000
Terminal 2: cd admin  && npm run dev       → http://localhost:5173
Terminal 3: cd client && npx expo start    → Scan QR in Expo Go (or EAS dev build for maps)
API Docs:   http://localhost:4000/api/v1/docs
```

Mobile testing options:
- **Expo Go** (Play Store) — instant; works for all non-map screens.
- **Android Emulator** (Android Studio) — same capability as Expo Go.
- **EAS Dev Build** (one-time, recommended for maps):
  `eas build --profile development --platform android`

---

---

# PHASE 1 — Foundation

## Goals
Bootstrap the monorepo with all tooling, a minimal Expo app that boots, an Express health endpoint,
an admin scaffold, AGENTS.md, README, and a clean git history.

## Detailed Tasks
1. **Monorepo init**: `git init`, root `package.json` (workspaces: client, server, admin),
   `.gitignore` (node_modules, .env, dist, *.apk, __pycache__, .DS_Store).
2. **Root tooling**: ESLint v9 (flat config), Prettier, TypeScript 5 `tsconfig.base.json`,
   Husky + lint-staged pre-commit hook.
3. **AGENTS.md**: Stack, folder map, money rule, free-tier constraints, coding conventions.
4. **README.md**: Overview, one-command setup, links to AGENTS.md and this plan.
5. **`server/`**: Express + TypeScript; `GET /api/v1/health` returns `{ status, version, ts, cold_start_ms }`;
   `GET /api/v1/version` returns `{ version, minClientVersion, apkUrl }`;
   `src/config/app.ts` exports `APP_NAME = "RideColab"` and all Zod-validated env vars;
   pino logger; helmet, cors, express-rate-limit; one passing health-check test.
6. **`client/`**: `create-expo-app` TypeScript template; Expo Router; path aliases;
   `constants/app.ts` with `APP_NAME`; placeholder five-tab navigator
   (Home, Activity, Community, Savings, Account); `theme/tokens.ts` (palette, spacing, radii, typography);
   app boots to five-tab shell.
7. **`admin/`**: `create vite` React+TypeScript; bare "RideColab Admin" heading; Vite dev server runs.
8. **`.env.example`** in server/, client/, admin/ with all env vars and comments. No secrets committed.
9. **`docs/`**: This file (implementation-plan.md), progress-report.md, api-docs.md stub,
   legal-note.md stub, evaluation.md stub.
10. **Git commit**: `phase-1: foundation — monorepo, tooling, health endpoint, Expo shell, admin scaffold`.

## Key Files Created
```
RideColab/
├── package.json, .gitignore, .eslintrc, .prettierrc, tsconfig.base.json
├── README.md, AGENTS.md
├── server/src/index.ts, config/app.ts, routes/health.ts, tests/health.test.ts
├── client/app/_layout.tsx, app/(tabs)/*, constants/app.ts, theme/tokens.ts
├── admin/src/main.tsx, src/App.tsx
└── docs/implementation-plan.md, progress-report.md, api-docs.md, legal-note.md, evaluation.md
```

## API Endpoints
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | /api/v1/health | none | Liveness probe |
| GET | /api/v1/version | none | Latest version + APK URL |

## Acceptance Checklist
- [ ] `npm run lint` at root passes with zero errors.
- [ ] `npm test` in server/ passes (health check test).
- [ ] `npx expo start` in client/ shows QR; Expo Go loads the 5-tab shell.
- [ ] `npm run dev` in admin/ serves the scaffold page.
- [ ] `curl http://localhost:4000/api/v1/health` returns `{"status":"ok",...}`.
- [ ] No `.env` file committed; `.env.example` exists in all three packages.
- [ ] `AGENTS.md` present and complete.
- [ ] `docs/progress-report.md` Phase 1 row marked ✅.

---

# PHASE 2 — Database and Server Core

## Goals
Neon PostgreSQL + PostGIS, all migrations, seed data, config module, global error handling,
structured logging, rate limiting, API-docs skeleton.

## Detailed Tasks
1. **Neon setup**: `CREATE EXTENSION IF NOT EXISTS postgis;` — verify with `SELECT PostGIS_Version();`.
   `DATABASE_URL` in env.
2. **Migrations**: Raw SQL in `server/src/db/migrations/` numbered `001_…`. Run via `migrate.ts`.
3. **Full schema** (~28 tables) with PostGIS geometry types, GiST spatial indexes,
   B-tree indexes on common filters, TIMESTAMPTZ everywhere, `updated_at` triggers.
4. **Seed script** (`src/db/seed.ts`):
   - ~30 Pune landmarks.
   - Vehicle catalog from vehicle_mileage.csv (~80–100 rows, ARAI figures, clearly marked placeholder).
   - Fuel prices: petrol ₹106, diesel ₹92, CNG ₹85/kg, electricity ₹8/kWh.
   - Demo admin user (from env), demo community "PICT Pune" with invite code.
   - Two demo users + vehicles. `app_config` rows for all runtime flags.
5. **Config module**: `db.ts` (pg pool + PostGIS helpers), `redis.ts` (CacheAdapter interface:
   UpstashRedisAdapter + InMemoryAdapter chosen by env), `app.ts` (Zod-validated env vars).
6. **Middleware**: helmet, cors, rate-limit, pino-http, `errorHandler.ts`, `validate.ts` (Zod middleware).
7. **API docs**: swagger-jsdoc + swagger-ui-express at `/api/v1/docs`.
8. **Tests**: PostGIS extension present, seed data queryable, error handler shape correct.

## Key Tables (abbreviated)
| Table | Purpose |
|---|---|
| users | Accounts, trust score, consent, weekly trip count |
| vehicle_catalog | Make/model/fuel lookup with mileage figures |
| vehicles | User's registered vehicles (ref catalog, plate only) |
| fuel_prices | Admin-editable, used by fare engine |
| trips | Posted trips with PostGIS route geometry |
| bookings | Trip reservations with state machine |
| live_locations | GPS points during active trips (deleted post-trip) |
| messages | Encrypted chat (body_encrypted + iv) |
| communities | Invite-code based groups |
| app_config | Runtime feature flags and config values |

## Acceptance Checklist
- [ ] `SELECT PostGIS_Version()` returns version string from Neon.
- [ ] All 28+ tables present in public schema.
- [ ] `SELECT * FROM fuel_prices` returns 4 rows.
- [ ] `GET /api/v1/docs` loads Swagger UI.
- [ ] Unknown endpoint returns `{"success":false,"error":{...}}`.
- [ ] DB integration tests pass.
- [ ] Server starts with `REDIS_URL=""` — health returns 200 (in-memory fallback).

---

# PHASE 3 — Auth and Profiles

## Goals
Full JWT auth, consent screen, profile CRUD, emergency contacts, Rider/Passenger mode,
vehicle selection from catalog, insurance/licence self-declaration.

## Detailed Tasks
1. **Auth endpoints**: register (bcrypt cost 12), login, refresh (token rotation), logout,
   optional Google OAuth (free GCP OAuth project).
2. **authenticate middleware**: Verify JWT; attach `req.user`.
3. **Consent**: `POST /auth/consent` — records `consent_given_at`; required before any action.
4. **Profile**: `GET/PATCH /users/me` (name, gender optional, upi_id, language),
   `DELETE /users/me` (DPDP anonymise).
5. **Emergency contacts**: CRUD up to 3 (`/users/me/emergency-contacts`).
6. **Mode switch**: `PATCH /users/me/settings` — `mode: "rider" | "passenger"`.
7. **Vehicle routes**: Browse catalog, add vehicle (catalog_id + plate_number only), delete.
8. **Self-declaration**: `POST /users/me/declarations` — `has_valid_licence`, `has_insurance`;
   required before posting first trip.
9. **Trust score init**: `trust_scores` row inserted on registration with score=10.
10. **Client**: Login, Register, Consent screens; Profile edit; Vehicle selection (cascading dropdowns:
    Type→Make→Model→Variant→Fuel); Emergency contacts screen.
11. **Client state**: `authStore` (tokens in expo-secure-store), `userStore` (profile).
12. **API client** (`services/api/client.ts`): auto-refresh interceptor, error normaliser,
    cold-start retry with back-off (show "Waking up the server…" toast if > 3 s).

## API Endpoints (new)
| Method | Path | Auth | Description |
|---|---|---|---|
| POST | /auth/register | none | Create account |
| POST | /auth/login | none | Login |
| POST | /auth/refresh | none | Rotate refresh token |
| POST | /auth/logout | JWT | Invalidate refresh token |
| POST | /auth/consent | JWT | Record consent |
| GET | /users/me | JWT | Get profile |
| PATCH | /users/me | JWT | Update profile |
| DELETE | /users/me | JWT | Delete/anonymise account |
| GET/POST/DELETE | /users/me/emergency-contacts(/:id) | JWT | Emergency contacts CRUD |
| PATCH | /users/me/settings | JWT | Mode switch + preferences |
| GET | /catalog/vehicles | none | Browse vehicle catalog |
| GET/POST/DELETE | /users/me/vehicles(/:id) | JWT | My vehicles |
| POST | /users/me/declarations | JWT | Licence + insurance declaration |

## Acceptance Checklist
- [ ] `POST /auth/register` → 201 with tokens.
- [ ] Wrong password login → 401.
- [ ] Token refresh works; old refresh token invalidated.
- [ ] `DELETE /users/me` anonymises the row.
- [ ] Vehicle cascading selector works end-to-end.
- [ ] Cold-start toast appears when API is slow.
- [ ] All tests pass.

---

# PHASE 4 — Mobile App Shell and Design System

## Goals
Complete navigation, polished design system (light + dark), reusable component library,
map screen with animated bottom sheet, skeleton loaders, cold-start screen, i18n scaffold,
EAS dev build instructions.

## Design Palette
| Token | Value | Use |
|---|---|---|
| Primary | #0F1B33 (deep navy) | Text, primary buttons |
| Accent | #0E9384 (teal) | Savings, active tab, positive |
| Warning | #F59E0B (amber) | Warnings, rain |
| Danger | #EF4444 (red) | SOS, destructive |
| Surface | #FFFFFF | Cards |
| Background | #F3F4F6 | Screen background |

## Key Components
- `AppButton` — primary/secondary/ghost/danger, loading state, haptic, 44px+ touch target.
- `MatchCard` — name, trust badge, gender badge, vehicle, pickup, walk distance, detour,
  time, fare share, seats, community badge, "Why this match" chips.
- `SkeletonLoader` — animated shimmer (Reanimated).
- `EmptyState`, `ErrorState`.
- `ColdStartScreen` — animated logo + "Waking up the server…" (triggered when API > 3 s).
- `BottomSheetModal` — `@gorhom/bottom-sheet`, 3 snap points (80px / 50% / 90%).
- `RiderPassengerToggle` — animated, prominent, floating on Home screen.

## EAS Dev Build Note
`@maplibre/maplibre-react-native` requires native code — does not work in Expo Go.
Use a placeholder image in Expo Go. For map testing, build once:
`eas build --profile development --platform android`
Document in `docs/eas-dev-build.md`.

## Acceptance Checklist
- [ ] EAS dev build installs on Android; MapLibre map loads centred on Pune.
- [ ] Bottom sheet snaps at 3 points with smooth Reanimated animation.
- [ ] RiderPassengerToggle animates and fires haptic.
- [ ] Dark mode switch (Account) applies to all screens.
- [ ] SkeletonLoader shows then fades on data load.
- [ ] ColdStartScreen appears when API takes > 3 s.
- [ ] Switch device language to Hindi → Auth screens show Hindi strings.

---

# PHASE 5 — Maps, Geocoding, Routing and Trip Posting

## Goals
Place search (ORS + Pune landmarks), route fetch (once, cached), post-a-trip flow,
recurring trips, weekly trip counter enforcement.

## Key Design Choices
- **Geocoding**: Check `landmarks` table first → then ORS (cache 24 h by query hash).
  Rate limit: 40 calls/min, 1,000/day counter in Redis/memory.
- **Route cache**: ORS Directions called once per corridor; stored as PostGIS LINESTRING
  in `route_cache` table. Zero ORS calls at search time.
- **Weekly counter**: Configurable limit (default 14) from `app_config`; resets every Monday
  midnight via `node-cron`. Also materialise on demand if cron missed (Render sleep mitigation).
- **Recurring trips**: iCal RRULE; materialised daily for next 7 days by cron.

## API Endpoints (new)
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | /geocoding/search | JWT | Search places (landmarks first, then ORS) |
| GET | /geocoding/landmarks | none | Built-in Pune quick-picks |
| POST | /trips | JWT | Post a trip |
| GET | /trips/mine | JWT | Rider's own trips |
| GET | /trips/:id | JWT | Trip detail |
| PATCH | /trips/:id | JWT | Edit trip (while status=open) |
| DELETE | /trips/:id | JWT | Cancel trip |

## Acceptance Checklist
- [ ] Search "Hinjewadi" → from landmarks (0 ORS calls confirmed by log).
- [ ] Posted trip has valid PostGIS LINESTRING: `SELECT ST_IsValid(route) FROM trips`.
- [ ] `POST /trips` when weekly_trips_used = 14 → 403.
- [ ] Recurring trip → 5 rows materialised for next 5 weekdays.
- [ ] Route polyline appears on map in client.

---

# PHASE 6 — Fare Engine

## Goals
Complete fare calculation (low/high/cap), partial-route segment splitting,
server-side cap enforcement, "Why this price" receipt, admin fuel-price editor.
Exhaustive unit tests (≥ 20 cases).

## Core Formula
```
REAL_WORLD_FACTOR = app_config['fare.real_world_factor']  (default 0.8)

cost_per_km_low  = fuel_price / claimed_kmpl
cost_per_km_high = fuel_price / (claimed_kmpl × REAL_WORLD_FACTOR)   ← CAP

EVs: cost_per_km = (kwh_per_100km / 100) × electricity_price_per_kwh

fare_share (full)    = fare_set / (1 + num_passengers)
fare_share (partial) = fare_set × segment_fraction / occupants_on_segment
  segment_fraction   = ST_Length(ST_LineSubstring(route, loc_A, loc_B))
                     / ST_Length(route)
```
Server rejects `fare_set > cap` with 422. Receipt shows all inputs + legal note.

## API Endpoints (new)
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | /fare/estimate | JWT | Fare range for origin, dest, vehicle, passengers |
| GET | /bookings/:id/receipt | JWT | "Why this price" receipt |
| GET | /admin/fuel-prices | admin JWT | List fuel prices |
| PATCH | /admin/fuel-prices/:id | admin JWT | Update a fuel price |

## Acceptance Checklist
- [ ] ≥ 20 unit tests — all pass.
- [ ] 10 km petrol trip (15 kmpl, ₹106, RWF=0.8) → low ≈ ₹70.67, high ≈ ₹88.33.
- [ ] `fare_set = cap` → accepted; `fare_set = cap + 1` → 422.
- [ ] Partial booking fare_share correct (PostGIS ST_LineSubstring verified).
- [ ] Admin updates fuel price → next estimate uses new value.

---

# PHASE 7 — Matching Engine

## Goals
PostGIS corridor search (zero ORS calls at search time), match scoring with configurable weights,
all filters, smart pickup points, match cards UI, passenger search screen.

## Stage 1 — PostGIS SQL Filter
```sql
WHERE status = 'open'
  AND seats_available > 0
  AND ST_DWithin(route::geography, pickup_geog, $radius_m)
  AND ST_DWithin(route::geography, dropoff_geog, $radius_m)
  AND ST_LineLocatePoint(route, pickup_pt) < ST_LineLocatePoint(route, dropoff_pt)
  AND departure_time BETWEEN $earliest AND $latest
  AND ($community_id IS NULL OR community_id = $community_id)
  AND ($women_only = false OR is_women_only = true)
  AND ($vehicle_type IS NULL OR catalog.type = $vehicle_type)
```

## Stage 2 — JS/TS Scoring
Weights from `server/src/data/ranking_weights.json` (replaced by Phase 13 learned weights):
```json
{ "route_overlap": 0.30, "time_fit": 0.25, "detour": 0.20, "trust": 0.15, "preferences": 0.10 }
```
All detour estimates use stored geometry — no ORS calls.

## Smart Pickup Points
`ST_ClosestPoint(route, passenger_pickup)` → nearest point on route.
If a landmark exists within 200 m, prefer its name as the suggested meeting spot.

## API Endpoints (new)
| Method | Path | Auth | Description |
|---|---|---|---|
| POST | /search/rides | JWT | Passenger search — returns scored matches |

## Acceptance Checklist
- [ ] Seed 20 trips; search Hinjewadi→Kothrud → ≥ 1 match returned.
- [ ] Smart pickup is on the route line (PostGIS verify).
- [ ] Out-of-order trip not returned.
- [ ] Women-only filter works; community filter works.
- [ ] Response < 2 s with 100 seeded trips.
- [ ] Editing ranking_weights.json changes score order without restart.

---

# PHASE 8 — Booking Flow

## Goals
Complete booking state machine, ride code, push notifications, AES-256 encrypted masked chat
(Socket.io), cancellations + streak, backup-match fallback.

## State Machine
```
pending → accepted → started → completed
           ↓                   ↓
        declined            cancelled
```

## Chat Encryption
- AES-256-GCM; key = HKDF(booking_id + SERVER_CHAT_SECRET, "ridecolab-chat").
- Client encrypts body before sending; server stores `body_encrypted` (base64) + `iv`.
- Decryption key provided only to authenticated booking participants.
- Messages never readable from raw DB rows.

## Key Features
- **Ride code**: 6-char alphanumeric generated at ride start; passenger shows to rider.
- **Push notifications**: On request, accept, cancel, start, complete.
- **Cancellation streak**: 3+ in 7 days → warning; 5+ → posting suspended.
- **Backup-match**: On cancellation/decline → auto re-search → push + `backup_matches` Socket event.

## API Endpoints (new)
| Method | Path | Auth | Description |
|---|---|---|---|
| POST | /bookings | JWT | Request a booking |
| GET | /bookings/mine | JWT | My bookings |
| GET | /bookings/:id | JWT | Booking detail |
| POST | /bookings/:id/accept | JWT (rider) | Accept |
| POST | /bookings/:id/decline | JWT (rider) | Decline |
| POST | /bookings/:id/cancel | JWT | Cancel |
| POST | /bookings/:id/start | JWT (rider) | Start (verify ride code) |
| POST | /bookings/:id/complete | JWT (rider) | Complete ride |
| GET | /bookings/:id/messages | JWT | Chat history (decrypted for participant) |

## Acceptance Checklist
- [ ] Full lifecycle: request → accept → start (ride code verified) → complete.
- [ ] Chat: message sent by user A received by user B in real-time.
- [ ] Chat body in DB is not human-readable (encrypted).
- [ ] 5 cancellations → `POST /trips` returns 403.
- [ ] Backup matches pushed on decline.
- [ ] All tests pass.

---

# PHASE 9 — Live Ride and Safety

## Goals
Live GPS tracking, public live-share link page, SOS, helmet check, route deviation +
long-stop alerts, safe-arrival check-in, night rules.

## Architecture
- Client emits `location_update` every 5 s during active trip via Socket.io.
- Server: hot state in Redis/in-memory (CacheAdapter); async DB flush every 30 s.
- DB records deleted after trip completes (DPDP compliance).

## Safety Features
| Feature | Trigger | Action |
|---|---|---|
| Live share link | POST /trips/:id/live-share | share_token → public /share/:token page (MapLibre, no login) |
| SOS | Button press | SMS deep link to emergency contacts + ride_events log + admin notification |
| Helmet check | Bike trip, before start | Mandatory dialog for rider + passenger; logged, not blocked |
| Deviation alert | > 300 m off route for > 120 s | Socket.io deviation_alert to all occupants |
| Long-stop alert | Stationary > 5 min in active trip | Socket.io long_stop_alert |
| Safe-arrival check-in | 10 min after ETA | Push prompt; 15 min no response → notify emergency contacts |
| Night rules (21:00–05:00) | Night trip with female passenger | Non-dismissible check-in; suggest women-only |

## API Endpoints (new)
| Method | Path | Auth | Description |
|---|---|---|---|
| POST | /trips/:id/live-share | JWT | Generate share token |
| GET | /live/:trip_id | JWT (occupant) | Latest live locations |
| POST | /trips/:id/sos | JWT | Log SOS event |
| GET | /share/:token | none (public) | Live share HTML page |
| POST | /bookings/:id/helmet-check | JWT | Log helmet check |
| POST | /bookings/:id/safe-arrival | JWT | Log safe arrival |

## Acceptance Checklist
- [ ] Rider location appears on passenger's live map within 10 s.
- [ ] `/share/:token` (no login) shows map with rider pin.
- [ ] SOS logs ride_events row and appears in admin log.
- [ ] Deviation: 400 m off route → `deviation_alert` received.
- [ ] With `REDIS_URL=""` → live location works (in-memory fallback).

---

# PHASE 10 — Payments, Ratings and Trust

## Goals
UPI deep link / demo payment, weekly settle-up ledger, ratings with tags,
trust score v1, reports/block.

## UPI Deep Link
```
upi://pay?pa={rider_upi_id}&pn={rider_name}&am={fare_share}&cu=INR&tn=RideColab+fare
```
If rider has no UPI ID → informative message. Demo mode (app_config flag) → simulated payment screen.

## Trust Score v1
```
trust_score =
  profile_completeness × 15     (0–15)
+ community_member × 10         (0 or 10)
+ min(trips_completed × 2, 30)  (0–30)
+ avg_rating_normalized × 25    (0–25)
+ (1 − cancellation_rate) × 20  (0–20)
```
Badges: New (0-20) | Regular (21-50) | Trusted (51-75) | Verified (76-100).

## API Endpoints (new)
| Method | Path | Auth | Description |
|---|---|---|---|
| POST | /bookings/:id/rate | JWT | Submit rating (1-5, tags, comment) |
| GET | /users/:id/ratings | JWT | Public ratings |
| GET | /users/me/savings | JWT | Money saved, CO2, streak |
| POST | /reports | JWT | File a report |
| POST | /users/:id/block | JWT | Block a user |
| GET | /pools/:id/ledger | JWT | Pool ledger for a week |
| POST | /pools/:id/ledger/settle | JWT | Mark week settled |

## Acceptance Checklist
- [ ] "Pay via UPI" opens UPI app pre-filled correctly.
- [ ] Rating outside 24 h window → 403.
- [ ] Trust score formula verified manually for a sample user.
- [ ] Blocked user cannot book the blocker's trips.
- [ ] Savings dashboard shows correct money_saved and CO2.

---

# PHASE 11 — Communities, Ride Alerts & Admin Operations Console

## Real-World Carpool Standard (How Leading Platforms Work)
In production peer carpooling & daily commuter apps:
- **Ride Alerts (Event-Driven Supply Watch)**: When passengers find no match for a route/time, they tap **"Create Ride Alert"**. Whenever a driver publishes a trip whose corridor overlaps that alert, an event triggers instant push + in-app notifications.
- **Open Frictionless Community Joining**: In campus and city commuter networks, anyone can browse approved communities and **join in 1 tap without approval queues or domain email barriers**. Invite codes work as a quick shortcut link, while an optional **Peer Vouch badge** rewards trusted regulars without blocking newcomers.
- **Dedicated Trust & Safety Triage**: Admin consoles are not simple CRUD tables; they prioritize **live SOS alerts**, **abuse/report workflows with audit trails**, **cancellation-streak overrides**, and **live matching/cost parameters**.

## Goals
Build verified Campus/Workplace **Communities**, event-driven **Ride Alerts**, structured **Rides-Needed requests**, fair **Eco Leaderboards**, an **in-app Notification Inbox**, and the production **Admin Operations Console** (`admin/`).

## Detailed Scope

### A. Communities & Open Membership (`client/(tabs)/community.tsx` + `server/`)
1. **Open 1-Tap Join + Invite Code Shortcut**:
   - **Browse & Join Instantly**: Any logged-in user can browse active communities (`GET /communities`) and tap **Join** (`POST /communities/:id/join`) to become a member immediately—no approval wait, no domain email required, and no gatekeeping.
   - **Invite Code Shortcut**: Every community still has a shareable 6-char invite code (`POST /communities/join-by-code`) so classmates/friends can jump directly into the group via code or leave anytime (`DELETE /communities/:id/leave`).
   - **Optional Peer Vouch Badge**: Existing members can optionally tap **"Vouch Classmate / Co-Worker"** (`POST /communities/:id/vouch`) to award an extra `Verified` trust badge, without restricting anyone from joining, posting, or booking rides.
2. **Community Creation Request & Approval**: User submits request (`pending`) → Admin reviews/approves in Admin Console → auto-generates rotatable invite code & notifies creator.
3. **Structured "Rides Needed" Board** (`GET/POST /communities/:id/rides-needed`):
   - Passengers post structured requests (`origin`, `destination`, `depart_window`, `seats_needed`) instead of unstructured chat spam.
   - Drivers in that community can tap **"Offer Ride for This Route"** (pre-filling `post-trip.tsx`).
4. **Community Feed & Announcements**: Lightweight pinned organizer notices + community-only ride filter toggle in `search-rides.tsx`.
5. **Anti-Gaming Leaderboard** (`GET /communities/:id/leaderboard`, cached 1 h):
   - Ranks members by **completed rides with ≥ 1 confirmed/boarded booking**, **kg CO₂ avoided**, and **trust score** (empty self-trips excluded).

### B. Event-Driven Ride Alerts & Notification Center
1. **Ride Alerts (`ride_alerts` table)**:
   - Shown automatically on empty/low search results in `search-rides.tsx` (`"🔔 Notify me when a driver posts this route"`).
   - Hooked into `POST /api/v1/trips`: on every new trip, run a fast PostGIS `ST_DWithin(route, alert_origin, radius)` + tail-segment `alert_dest` check + time window check and dispatch Expo Push + DB `notifications` row to matching subscribers.
2. **In-App Notification Center (`client/app/notifications.tsx`)**:
   - Surfaces the existing `notifications` table (bell badge on Home) for booking approvals, Boarding OTPs, ride cancellations, SOS updates, and Ride Alert matches (`GET /notifications`, `PATCH /notifications/:id/read`, `POST /notifications/read-all`).

### C. Admin Operations Console (`admin/` — React + Vite + TypeScript)
1. **Auth Guard**: Dedicated admin login (`requireAdmin`), non-admin JWT returns `403`.
2. **Overview & Telemetry**: Active rides today, registered users, pending communities, open reports, open SOS alerts, DB storage size & ORS/Photon/OSRM cache hit stats.
3. **Live Safety & SOS Triage**: Real-time open `sos_alerts` queue showing map coordinates, user phone, emergency contacts, and trip route, with **"Mark Resolved + Audit Note"**.
4. **Reports & Abuse Moderation**: Queue (`pending` → `investigating` → `resolved` / `dismissed`) with inline **Warn**, **Reset Cancellation Streak**, or **Suspend/Unsuspend User**, every action recorded in `admin_audit_log`.
5. **Communities Manager**: Approve/reject new community requests, create communities directly, and rotate invite codes.
6. **Cost-Sharing & Platform Config**: Live editors for `fuel_prices` and `app_config` (`fare.real_world_factor`, `fare.car_maintenance_per_km`, `fare.bike_maintenance_per_km`, `trip.weekly_limit`, demo OTP flags).

## Database & API Endpoints (new)
- **Migration**: `009_communities_alerts_admin.sql` (`ride_alerts`, `community_rides_needed`, `community_posts`, `community_members.vouched_by` / `is_verified_member`, `reports.status` / `resolution_note`).
| Method | Path | Auth | Description |
|---|---|---|---|
| POST | /communities/request | JWT | Request a new community |
| GET | /communities | JWT | List approved + my communities |
| POST | /communities/:id/join | JWT | Join any community instantly in 1 tap |
| POST | /communities/join-by-code | JWT | Shortcut join via 6-char invite code |
| DELETE | /communities/:id/leave | JWT | Leave a community |
| POST | /communities/:id/vouch | JWT | Optional peer-vouch for fellow member trust badge |
| GET/POST | /communities/:id/rides-needed | JWT | List & post structured passenger ride requests |
| GET/POST | /communities/:id/posts | JWT | Community announcements & feed |
| GET | /communities/:id/leaderboard | JWT | Anti-gaming eco/reliability leaderboard |
| GET/POST/DELETE | /ride-alerts(/:id) | JWT | Create/manage automated route alerts |
| GET/PATCH | /notifications(/:id/read) | JWT | In-app notification inbox & read status |
| GET/POST | /admin/stats, /admin/communities/:id/approve | admin JWT | Dashboard metrics & community approvals |
| GET/PATCH | /admin/users(/:id/suspend) | admin JWT | User search & suspension |
| GET/PATCH | /admin/reports(/:id) | admin JWT | Report moderation queue |
| GET/PATCH | /admin/sos-log(/:id/resolve) | admin JWT | Live SOS triage |
| GET/PATCH | /admin/fuel-prices, /admin/config | admin JWT | Live fuel prices & app_config editor |

## Acceptance Checklist
- [ ] Any user can browse communities and join in 1 tap (or via invite code) with zero approval barriers.
- [ ] Community-filtered search (`community_id`) and leave/rejoin work seamlessly.
- [ ] Passenger creates Ride Alert → rider posts matching trip → passenger receives push + in-app notification.
- [ ] Admin console resolves SOS alert & updates fuel price; `admin_audit_log` records both actions.
- [ ] Non-admin JWT accessing `/admin/*` receives `403`.

---

# PHASE 12 — Smart Commuter Experience, Verification Tier & Offline Resilience

## Real-World Carpool Standard (How Leading Platforms Work)
Daily commuting apps succeed on speed-to-book and mutual accountability:
- **Saved Places (1-Tap Commute Presets)**: Commuters rarely type addresses twice; **Home**, **College/Office**, and **Transit Hub** pins populate search/post forms immediately.
- **Masked Contact & Progressive Trust (`docs/user-verification-plan.md`)**: Personal phone numbers and emails stay private on search cards, with verified contact details revealed only after booking confirmation.
- **Proactive Weather & Timetable Prompts**: Useful commuter alerts only trigger when relevant (e.g., high rain chance for two-wheelers, or matching rides found for a user's saved 8:30 AM weekday routine).
- **Zero-Friction Cash Cost Sharing**: In direct-settlement carpools (no platform payments), multi-day carpool groups track shared turns/rides cleanly as an **informal trip tally** rather than handling money.

## Goals
Implement **Saved Places**, **Verification & Privacy Controls**, **Pune Rain Mode**, **Smart Commute Schedules**, **Informal Carpool Groups**, full **Savings & Eco Badges Dashboard**, **Shareable Trip Cards**, and **Offline Action Queuing**.

## Feature Summary
| Feature | Practical Implementation |
|---|---|
| **Saved Places (`PlaceSearch` integration)** | `user_saved_places` table (`Home`, `College/Work`, custom pins); surfaced at top of `PlaceSearch.tsx` right under `Use Current Location`. |
| **Verification Ladder (Optional / Config-gated)** | Uses Firebase Auth `sendEmailVerification()` (1,000/day free, zero SMTP ports on Render & zero custom domain) + optional Firebase Phone Auth / Brevo HTTPS API (`docs/user-verification-plan.md`); phone masked until booking `accepted`. |
| **Smart Rain Mode (Open-Meteo, 1 h cache)** | `GET /weather/pune` hourly precipitation check around `depart_at`: warns bike riders if rain probability ≥ 50% (suggests carpool switch), offers passengers a 1-tap **"Filter Cars Only"** button. |
| **Commute Schedules & Smart Reminders** | `schedules` table (days of week + time + route); cron checks if matching open rides exist before notifying commuters (`"2 rides match your 8:30 AM Hinjewadi commute"`), eliminating spam alerts. |
| **Carpool Groups & Informal Tally** | `pools` table for recurring hostel/office buddies with priority visibility and a non-monetary **ride-turn / settled-in-person tally** (strictly respects the Money Rule: ₹0 handled by app). |
| **Savings Dashboard & Eco Badges (`savings.tsx`)** | Connects to `GET /users/me/savings`: money saved, kg CO₂ avoided, equivalent trees, weekly streak, and auto-awarded badges (`first_ride`, `ten_trips`, `eco_warrior`, `reliable_host`, `trusted_commuter`). |
| **Shareable Impact Card** | `react-native-view-shot` + `expo-sharing` generating a clean route + CO₂ impact card image for WhatsApp/Instagram without external tracking links. |
| **Offline Resilience** | `@react-native-community/netinfo` banner + Zustand persisted queue for offline rating submissions, cash settlement marks, and safe-arrival check-ins that auto-flush on reconnect. |

## API Endpoints (new)
| Method | Path | Auth | Description |
|---|---|---|---|
| GET/POST/DELETE | /users/me/saved-places(/:id) | JWT | Saved Home/College/Work pins CRUD |
| POST | /auth/verify-email, /auth/verify-phone | JWT | OTP verification endpoints (demo-bypassable via config) |
| GET | /weather/pune | none | Hourly Pune rain forecast (Open-Meteo, cached 1 h) |
| GET/POST/DELETE | /users/me/schedules(/:id) | JWT | Recurring commute schedule CRUD |
| GET | /users/me/schedule-suggestions | JWT | Matching rides for today's scheduled commute |
| GET/POST | /pools(/:id/join) | JWT | Commute pools + buddy tally |
| GET | /users/me/badges | JWT | Earned + upcoming achievement badges |

## Acceptance Checklist
- [ ] Saved Place ("College") appears in `PlaceSearch.tsx` and fills search/publish in 1 tap.
- [ ] Rain warning appears on bike rides when hourly forecast ≥ 50% (verified with mocked response).
- [ ] Schedule cron sends notification only when matching rides exist or departure is imminent.
- [ ] `first_ride` badge auto-awards upon first completed booking/trip.
- [ ] Offline rating queues in persisted store and succeeds automatically on reconnect.

---

# PHASE 13 — Data Science, Route Simulation & Ranking Calibration

## Real-World Carpool Standard (How Leading Platforms Work)
Real-world carpooling ranking goes beyond raw straight-line proximity:
- **Two-Sided Acceptance Propensity**: Matches must optimize for *both* route overlap and the likelihood the driver accepts / completes the ride (factoring trust score, historical cancellation rate, instant book, and live vs pre-booked status).
- **Multi-Stop Corridor Efficiency**: Supporting intermediate stopovers and sub-route tail matching dramatically lifts match rates on sparse commuter networks compared to point-to-point search.
- **Reproducible Offline Evaluation + Safe Online Feature Serving**: Models are trained and evaluated offline, and only lightweight calibrated weights or precomputed user reliability features are served in low-latency API paths.

## Goals
Build local Python simulation & evaluation notebooks (`notebooks/`) comparing **Point-to-Point Baseline**, **Direct Corridor Matching**, and **Stopover + Sub-Route Tail Matching** on Pune's road graph, train acceptance/ranking models incorporating our real product signals, export calibrated weights to `ranking_weights.json`, and summarize real DB + simulated metrics in `docs/evaluation.md`.
*All synthetic outputs must remain explicitly labelled **SIMULATED**.*

## Notebooks (`notebooks/`)
| Notebook | Content |
|---|---|
| `01_pune_network.ipynb` | Extract Pune Metro driving graph via `OSMnx` (`Katraj`, `Hinjewadi`, `Kothrud`, `Viman Nagar`, `Swargate`, `Narhe`), cached locally as `pune_network.graphml`. |
| `02_commuter_simulator.ipynb` | Generate 5,000 synthetic trips (including multi-stopover & live en-route variants) + 8,000 passenger requests across Pune peak/off-peak windows. |
| `03_matching_comparison.ipynb` | Benchmark 3 strategies: (a) Nearest-origin/dest baseline, (b) Single-corridor match, (c) Stopover + sub-route tail match (`ST_LineSubstring` equivalent); measure match rate, detour km, walking m, seat occupancy. |
| `04_ranking_model.ipynb` | Simulate realistic accept/board/complete outcomes (10,000 interaction rows using overlap, time fit, detour, trust, instant_book, en-route status, chat/comfort prefs); compare Logistic Regression vs Gradient Boosted Trees (PR-AUC / ROC-AUC, NDCG@5). |
| `05_export_and_telemetry.ipynb` | Export normalized ranking coefficients to `server/src/data/ranking_weights.json` (triggering hot-reload in Node server) + optionally pull anonymized aggregate DB stats from RideColab for pilot baseline metrics. |
| `06_demand_hotspots.ipynb` | *(Optional)* DBSCAN hotspot clustering of pickup demand & peak commute heatmaps across Pune. |

## Output
- Updated `server/src/data/ranking_weights.json` (plus extended optional signals in `matching.ts` such as `instant_book` boost & cancellation reliability penalty).
- Completed [evaluation.md](file:///d:/Projects/RideColab/docs/evaluation.md) with comparison tables, charts, latency benchmarks, and explicit **SIMULATED** labels.

## Acceptance Checklist
- [ ] Notebooks `01`–`05` execute cleanly end-to-end with reproducible seeds.
- [ ] Quantitative comparison proves Stopover + Sub-Route Tail matching improves match rate over point-to-point baseline.
- [ ] Ranking model achieves **ROC-AUC ≥ 0.75 (simulated)** and exports valid JSON weights to `ranking_weights.json`.
- [ ] `matching.ts` hot-reloads new weights without server restart and visibly updates search ordering.
- [ ] `docs/evaluation.md` cleanly distinguishes simulated scale benchmarks from real pilot DB telemetry.

---

# PHASE 14 — Hardening, Security, Compliance & Storage Polish

## Real-World Carpool Standard (How Leading Platforms Work)
Before public pilot testing, real-world peer-mobility apps harden four pillars:
1. **Strict Authorization & Socket Isolation**: Every room (`join_trip`), booking detail, and live tracking stream enforces participant checks server-side.
2. **DPDP Act / GDPR Data Lifecycle & Storage Hygiene**: Users have self-serve **Data Export** ("What data we store") and **Account Deletion/Anonymisation**, while ephemeral GPS history (`live_locations`), expired tokens, stale caches, and old alerts are automatically purged daily so database storage never bloats.
3. **Resilient Mobile UX**: Root Error Boundaries prevent white-screen crashes, offline/cold-start states degrade gracefully, and list rendering uses tuned virtualization.
4. **Query, Index & Geometry Optimization**: Spatial PostGIS queries are audited with `EXPLAIN ANALYZE` for GiST index usage, and route polylines are simplified (`ST_SimplifyPreserveTopology`) so trip rows stay tiny without sacrificing corridor accuracy.

## Goals
Complete end-to-end automated testing (`Supertest` + `Playwright` + client smoke tests), security/socket audit, DPDP Act 2023 privacy & data-export screens, Postgres daily storage hygiene & polyline optimization, Redis-backed ephemeral caching (`Upstash`), full `en/hi/mr` i18n coverage, accessibility pass, SQL index audit, and UI polish across all screens.

## Key Tasks
1. **Automated Testing Expansion**:
   - **Server E2E (`Supertest`)**: Complete multi-user journeys (register → vehicle → post with stopovers → ride alert → search → book → OTP board → live share → complete → rate → savings → community → admin moderation).
   - **Admin Web E2E (`Playwright`)**: Admin login, community approval, report resolution, SOS triage, fuel price update (≥ 5 core scenarios).
   - **Client Component Smoke Tests (`RNTL`)**: Fare validation display, `PlaceSearch`, `RouteMapLayout` props, and offline queue store.
2. **Security, Socket & Auth Hardening**:
   - `npm audit --audit-level=high` across `server`, `client`, `admin` (0 High/Critical vulnerabilities in runtime deps).
   - Strict brute-force rate limiting on `/auth/login`, `/auth/register`, OTP endpoints (`429` after threshold).
   - Audit Socket.io `join_trip` & chat handlers to verify trip/booking participant ownership on every event.
   - Audit PII masking across `POST /search/rides`, `GET /trips/:id`, and `GET /share/:token` (no raw emails, passwords, or private contacts exposed).
3. **DPDP Act 2023 Privacy, Legal Compliance & Daily Storage Hygiene**:
   - In-app **Privacy & Data Control** screen (`account.tsx` → Privacy): JSON **Export My Data** (`GET /users/me/export`), **Delete / Anonymise Account** (`DELETE /users/me`), purpose disclosure, and updated consent prompt if `CONSENT_VERSION` changes.
   - Completed [legal-note.md](file:///d:/Projects/RideColab/docs/legal-note.md) + accessible in-app **Terms, Privacy Policy & Non-Commercial Cost-Sharing Disclaimer** screen referencing Maharashtra Motor Vehicle Aggregator Rules 2026.
   - **Ephemeral `live_locations` Optimization**: Store live trip GPS in **Upstash Redis** (2-min TTL) when `REDIS_URL` is configured, or **UPSERT** 1 row per `(trip_id, user_id)` in Postgres instead of appending unbounded breadcrumb rows.
   - **Daily Storage Cleanup Job (`POST /api/v1/admin/maintenance/cleanup` + Admin "Run Cleanup" button)**: Secured via admin auth or `x-cron-secret`, purging daily:
     - `live_locations` older than 2 hours or belonging to completed/cancelled trips
     - Expired or revoked `refresh_tokens`
     - Expired `geocoding_cache` (`expires_at < NOW()` — plus shift geocoding reads/writes to Upstash Redis `EX 86400` when active)
     - Unused `route_cache` entries older than 60–90 days (`last_used_at`)
     - Expired `ride_alerts` (`depart_to < NOW() - INTERVAL '2 days'`), read `user_notifications` > 30 days old, and past `community_rides_needed` > 7 days old.
   - **Polyline Simplification**: Apply `ST_SimplifyPreserveTopology(..., 0.0001)` (~11m tolerance) on `POST /trips` before storing `trips.route` / `route_geojson`, cutting trip row geometry weight by 60–80%.
4. **i18n Completion (`en` / `hi` / `mr`)**:
   - Translate all new screens (`trip-detail`, `ride-detail`, `post-trip`, `community`, `savings`, `notifications`, `privacy`) cleanly, marking machine-translated keys for native review before public launch.
5. **Accessibility & Performance**:
   - Add `accessibilityLabel`, `accessibilityRole`, ≥ 44px touch targets, and light/dark contrast checks across interactive elements.
   - Run `EXPLAIN (ANALYZE, BUFFERS)` on `SEARCH_SQL` (verifying GiST index on `trips.route`) and verify Neon DB table sizes & autovacuum stats after cleanup.
   - Add React **ErrorBoundary** in `_layout.tsx` + consistent empty/loading/error states so zero blank screens occur.

## Acceptance Checklist
- [ ] `npm audit --omit=dev --audit-level=high` shows 0 High/Critical production vulnerabilities.
- [ ] Full Supertest + Playwright E2E suites pass after final hardening edits.
- [ ] 6th rapid failed login returns `429`; unauthorized `join_trip` Socket event is rejected.
- [ ] `GET /users/me/export` returns complete user JSON; `DELETE /users/me` anonymises PII while preserving integrity.
- [ ] `live_locations` keeps ≤ 1 row per active trip user (or uses Redis TTL); `POST /admin/maintenance/cleanup` purges stale tokens/caches/alerts cleanly.
- [ ] `ST_SimplifyPreserveTopology` reduces stored route polyline point count while preserving matching accuracy.
- [ ] `EXPLAIN ANALYZE` confirms spatial index scan on `SEARCH_SQL` (< 50 ms on seeded test set).
- [ ] Root ErrorBoundary + en/hi/mr i18n verified on all major screens.

---

# PHASE 15 — CI/CD, Production Infrastructure & Pilot Rollout

## Real-World Carpool Standard (How Leading Platforms Work)
Real-world mobile apps with native map SDKs avoid wasting build quotas or losing ephemeral state:
- **Continuous Integration Before Deploy**: TypeScript checks + server unit/integration tests run automatically on every commit/PR before production deploys trigger.
- **Persistent Hot Cache in Production**: Ephemeral Node processes (Render free tier) cannot rely on in-memory caches during restarts/sleeps—live GPS and rate-limit state belong in Redis (`Upstash`).
- **Native vs OTA Split**: Native SDK changes (`@maplibre/maplibre-react-native`) use milestone APK builds (or local Gradle release builds to save EAS build minutes), while JS/TS bugfixes ship via OTA (`expo-updates`).
- **Minimum Version Gate**: Production API advertises `minClientVersion` so broken/outdated pilot APKs prompt cleanly to update.

## Goals
Configure GitHub Actions CI, deploy production **Server (Render + Upstash Redis)**, **Database (Neon)**, and **Admin Console (Vercel/Netlify)**, build the **Pilot Android APK** cleanly within free-tier quotas, wire **OTA update checks & force-update gate**, finalize project docs, and run a structured **20–30 commuter pilot**.

## Deployment Steps
1. **GitHub Actions CI (`.github/workflows/ci.yml`)**:
   - Automated pipeline on push/PR: `tsc --noEmit` across `server`, `client`, `admin`, ESLint checks, and server test suite against test DB/health checks.
2. **Production Data & Cache Setup**:
   - **Neon Production**: Run all migrations (`001`–`009+`) + `seed` + store full schema snapshot at `docs/db-schema.sql`; keep only `main` branch active and configure a short (24h) Neon restore history window to stay well under the 500 MB free quota.
   - **Upstash Redis (`upstash.com` free tier — 500K commands/mo, 256 MB)**: Provision `REDIS_URL` / `REDIS_TOKEN` so live GPS (`live_locations`, 2m TTL), geocoding cache (`EX 86400`), rate limits, and leaderboards stay off Postgres disk and persist across Render restarts/sleeps.
3. **Server Deploy (Render)**:
   - Connect GitHub repo (`server/` root); build `npm install && npm run build`; start `node dist/index.js`; rotate all secrets (`JWT_SECRET`, `SERVER_CHAT_SECRET`, `MAINTENANCE_CRON_SECRET`, `ORS_API_KEY`, admin credentials).
   - External keep-alive monitor (`cron-job.org` or UptimeRobot free) pinging `GET /api/v1/health` every 14 minutes + daily `POST /api/v1/admin/maintenance/cleanup` trigger so stale tokens/caches/locations are pruned nightly.
4. **Admin Deploy (Vercel / Netlify)**:
   - Static Vite build from `admin/` with `VITE_API_BASE_URL` pointing to production Render URL and CORS whitelist locked to the deployed Admin domain.
5. **Android Pilot Distribution & OTA Updates**:
   - Build milestone Android APK via **EAS `preview` profile** (or local `npx expo prebuild --platform android` + Gradle release APK to preserve the 30 min/month EAS free quota).
   - Configure **`expo-updates`** (`production` branch) + `/api/v1/version` (`latestVersion`, `minClientVersion`, `apkUrl`): show non-blocking *"Update available"* banner on soft updates and blocking *"Update Required"* screen if client `< minClientVersion`.
6. **Observability & Error Tracking**:
   - Integrate lightweight error reporting (e.g., Sentry free tier or structured Pino error log monitoring) on client & server.
7. **Documentation & Pilot Package**:
   - Update `README.md` (5-step setup, architecture Mermaid diagram, free-tier & legal notes).
   - Write `docs/demo-script.md` (10-minute end-to-end live demo walkthrough).
   - Write `docs/pilot-checklist.md` (20–30 student/commuter pilot on **Zeal College ↔ Katraj / Kothrud / Hinjewadi** corridors + safety verification checklist).
   - Tag milestone release `v1.0.0-pilot`.

## Acceptance Checklist
- [ ] GitHub Actions CI passes green on `main`.
- [ ] Production `/api/v1/health` returns `200` with Neon PostGIS + Upstash Redis active (`redis: connected`).
- [ ] Admin console loads on live Vercel/Netlify HTTPS URL and reads/writes production API cleanly.
- [ ] Signed pilot APK installs on real Android hardware and passes full end-to-end trip + live GPS + Boarding OTP flow against production API.
- [ ] OTA `eas update` triggers in-app update banner and reloads cleanly; version gate tested with bumped `minClientVersion`.
- [ ] `docs/demo-script.md` and `docs/pilot-checklist.md` verified end-to-end; git tagged `v1.0.0-pilot`.

---

## Cross-Cutting Conventions

### API Response Shapes
```json
// Success
{ "success": true, "data": { ... }, "meta": { "page": 1, "total": 42 } }

// Error
{ "success": false, "error": { "code": "TRIP_LIMIT_EXCEEDED", "message": "...", "details": null } }
```

### Money Rule (enforced server-side on every request — non-negotiable)
> The rider can NEVER charge more than the real calculated trip cost.
> The app takes NO commission and NEVER handles money.
> Passengers settle direct cost contributions with the rider in person/cash in the vehicle.
> Enforce fare caps on every `POST /trips`, `PATCH /trips`, and `POST /bookings`.

### Free-Tier Limits
| Service | Limit | Mitigation |
|---|---|---|
| ORS Directions | 2,000/day | Cache by rounded coords in `route_cache`; OSRM fallback; zero routing calls at search time |
| Geocoding (Photon / Nominatim / HeiGIT) | Shared / 1K ORS/day | Pune-first Photon + Nominatim live search, 24 h `geocoding_cache`, built-in Pune landmarks offline fallback |
| Neon DB | 500 MB, 10 GB transfer | Store route geometry once; delete `live_locations` post-trip |
| Upstash Redis | 500K commands/month | Live locations + hot caches only; in-memory fallback always works locally |
| EAS Build | 30 build-min/month | Build APK only at major native milestones; use OTA for JS or local Gradle build |
| Render | Sleeps after 15 min idle | External 14-min keep-alive ping + `ColdStartScreen` UX + Redis for state |
| Open-Meteo | Free, no key | Cache forecast 1 h |

### Coding Conventions
- TypeScript everywhere; no `any` except explicitly typed escape hatches.
- Path aliases: `@/` for client root, `~/` for server `src/`.
- All env vars via `src/config/app.ts` / `constants/env.ts` — never `process.env.X` directly in route files.
- SQL: always parameterised — no string concatenation.
- Every route handler wrapped in try/catch → errorHandler.
- No `console.log` in production code — use `pino` logger.
- Keep user-facing UI clean and brand-independent (never reference third-party rideshare brand names in app UI copy).
- Git: clear feature/phase commit prefixes; no force-push on main.

---

*RideColab Implementation Plan — v2.0*
*Updated: 2026-12-06 | Phases 11–15 upgraded to real-world carpool & commuter parity.*
*This document is the source of truth. docs/project-brief.pdf is background only.*
