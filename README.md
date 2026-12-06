# RideColab 🛵🚗
### "Share the road. Split the cost. Nobody profits."

A free, peer-to-peer **cost-sharing ride pooling app** built for students and daily commuters in **Pune, India**.
Zero commission. No profit. No money handled by the app — direct cash / in-person settlement (`cash-ack`) only.

---

## System Architecture

```mermaid
flowchart LR
  Mobile["Mobile App (Expo / React Native + MapLibre)"] -->|HTTPS REST + Socket.io| API["Backend API (Express + TypeScript on Render)"]
  Admin["Admin Ops Console (React 19 + Vite on Vercel)"] -->|HTTPS REST (JWT)| API
  API -->|PostGIS Spatial + Persistence| DB["Neon PostgreSQL 16 + PostGIS"]
  API -->|Live GPS & Geo Cache| Redis["Upstash Redis (In-Memory Fallback)"]
  API -->|Routing| ORS["OpenRouteService + OSRM Fallback"]
  API -->|Pune Geocoding| Geo["Photon + Nominatim + Local Landmarks"]
  API -->|Push Alerts| Expo["Expo Push Service"]
```

---

## Core Guardrails

- **The Money Rule**: Server-side enforced cost cap (`fare_set <= fare_cap`) calculated from live fuel/EV energy prices and vehicle mileage. Riders never profit; the app charges **₹0 commission**.
- **Open Commuter Communities**: 1-tap open joining for Pune colleges, IT parks, and residential hubs + invite codes + peer vouching.
- **Safety First**: Live trip sharing URL (`/share/:token`), Socket.io room-isolated GPS tracking, route-deviation & unplanned-stop alerts, SOS log + emergency SMS contacts, bike helmet check, and women-only rides.
- **Compliance**: Built around Maharashtra Motor Vehicle Aggregator Rules 2026 (`14 trips/week` default cap) and India DPDP Act 2023 (consent versioning, ephemeral live GPS, JSON export, account erasure). See [`docs/legal-note.md`](docs/legal-note.md).

---

## Tech Stack

| Layer | Technology |
|---|---|
| Mobile App | React Native + Expo SDK 51+ (TypeScript, Expo Router, Zustand, React Query) |
| Maps | `@maplibre/maplibre-react-native` + OpenFreeMap tiles |
| Backend API | Node.js 20 LTS + Express + TypeScript + Socket.io |
| Database | PostgreSQL 16 + PostGIS (Neon free tier) |
| Cache | Upstash Redis REST (`CacheAdapter` with automatic in-memory fallback) |
| Admin Console | React 19 + Vite 8 (TypeScript) |
| Offline ML / Sim | Python notebooks in `notebooks/` (`OSMnx`, `scikit-learn`, `DBSCAN` — local only) |

---

## Quick Start (5 Steps — Local Development)

```bash
# 1. Install workspace dependencies (root, server, admin) and mobile client
npm install
npm --prefix client install

# 2. Copy environment templates and fill DATABASE_URL, JWT_SECRET, ORS_API_KEY
cp server/.env.example server/.env
cp client/.env.example client/.env
cp admin/.env.example admin/.env

# 3. Apply Neon PostgreSQL + PostGIS migrations & seed initial Pune data
npm --prefix server run db:migrate
npm --prefix server run db:seed

# 4. Start backend API (http://localhost:4000) & Admin Console (http://localhost:5173)
npm --prefix server run dev
npm --prefix admin run dev

# 5. Start Expo dev server for Android Dev Client / Expo Go
npm --prefix client start
```

---

## Verification & Testing

```bash
# Typechecks & Admin production build
npx --prefix server tsc -p server/tsconfig.json --noEmit
npx --prefix client tsc -p client/tsconfig.json --ignoreDeprecations 6.0 --noEmit
npm --prefix admin run build

# Server integration & unit tests (requires DATABASE_URL)
npm --prefix server test
```

See [`.github/workflows/ci.yml`](.github/workflows/ci.yml) for the automated CI pipeline.

---

## Mobile Builds & MapLibre Note

`@maplibre/maplibre-react-native` requires a native Android build (Expo Go uses a fallback view). See [`docs/eas-dev-build.md`](docs/eas-dev-build.md) and [`client/eas.json`](client/eas.json) for development and APK builds.

---

## Project Structure

```
RideColab/
├── .github/workflows/   GitHub Actions CI
├── admin/               React + Vite Operations & Safety Console
├── client/              Expo / React Native Android-first mobile app
├── server/              Express + TypeScript + Socket.io API & migrations
├── notebooks/           Local Python simulation & ranking-weight calibration
├── docs/                Plans, schema snapshot, demo script & pilot checklist
├── render.yaml          Render production web service blueprint
└── AGENTS.md            Developer & coding standards
```

---

## Documentation Index

- [`AGENTS.md`](AGENTS.md) — Engineering conventions, API response format & Money Rule
- [`docs/implementation-plan.md`](docs/implementation-plan.md) — Full 15-phase roadmap
- [`docs/progress-report.md`](docs/progress-report.md) — Phase 1–15 reports & test outputs
- [`docs/db-schema.sql`](docs/db-schema.sql) — Consolidated PostgreSQL + PostGIS schema
- [`docs/evaluation.md`](docs/evaluation.md) — Matching & ML ranking evaluation
- [`docs/demo-script.md`](docs/demo-script.md) — 10-minute end-to-end live walkthrough
- [`docs/pilot-checklist.md`](docs/pilot-checklist.md) — Production deployment & Pune pilot checklist
- [`docs/legal-note.md`](docs/legal-note.md) — Aggregator Rules 2026 & DPDP Act 2023 reference

---

## Legal Disclaimer

RideColab is a **student project** for peer-to-peer cost sharing only. It is not a taxi or cab aggregator, collects no commission, and processes no payments. Verify compliance with the Maharashtra Motor Vehicle Aggregator Rules 2026 and DPDP Act 2023 before any public deployment.
