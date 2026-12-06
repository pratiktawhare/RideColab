# RideColab — Production Deployment & Pilot Rollout Checklist

---

## Part A: External Production Setup (Free Tier)

Complete these 5 steps to go live from your local machine:

### 1. Upstash Redis (`upstash.com`)
1. Create a free Redis database (Mumbai / `ap-south-1` region recommended for Pune latency).
2. Copy **UPSTASH_REDIS_REST_URL** and **UPSTASH_REDIS_REST_TOKEN**.
3. Verify locally/production via `GET /api/v1/health` → `data.redis.status` should report `"connected"`.

### 2. Backend API on Render (`render.com`)
1. Create a **New Web Service** connected to your GitHub repo (or import [`render.yaml`](../render.yaml)).
2. Leave **Root Directory** empty (workspace root) | Build: `npm ci --include=dev && npm --prefix server run build` | Start: `npm --prefix server start` | Health path: `/api/v1/health`.
3. Set secrets in Render Dashboard:
   - `DATABASE_URL` (Neon pooled PostgreSQL connection string)
   - `REDIS_URL`, `REDIS_TOKEN` (from Upstash)
   - `JWT_SECRET` (64+ random hex chars)
   - `SERVER_CHAT_SECRET` (32+ random hex chars)
   - `MAINTENANCE_CRON_SECRET` (16+ random chars)
   - `ORS_API_KEY` (OpenRouteService)
   - `ALLOWED_ORIGINS` (`https://your-admin.vercel.app`)
   - `MIN_CLIENT_VERSION=1.0.0`, `LATEST_CLIENT_VERSION=1.0.0`, `APK_DOWNLOAD_URL=<apk link>`

### 3. Admin Console on Vercel / Netlify (`admin/`)
1. Connect GitHub repo with root directory `admin` (Build: `npm run build`, Output: `dist`).
2. Add environment variable: `VITE_API_BASE_URL=https://<your-render-service>.onrender.com/api/v1`.
3. Deploy and confirm login works with your seeded admin account.

### 4. Automated Keep-Alive & Nightly Cleanup (`cron-job.org`)
1. **Keep-alive monitor**: `GET https://<your-render-service>.onrender.com/api/v1/health` every **14 minutes**.
2. **Nightly DB hygiene**: `POST https://<your-render-service>.onrender.com/api/v1/admin/maintenance/cleanup` once daily at `03:00 IST` with header:
   - `x-cron-secret: <your MAINTENANCE_CRON_SECRET>`

### 5. Pilot Android APK (`client/`)
1. Set `EXPO_PUBLIC_API_URL=https://<your-render-service>.onrender.com/api/v1` in `client/.env` / EAS environment.
2. Build preview APK (`client/eas.json` is preconfigured with `buildType: "apk"`):
   ```bash
   cd client
   eas build --profile preview --platform android
   ```
   *(Or run `npx expo prebuild --platform android` and build a local Gradle release APK to preserve your 30-min/month EAS quota.)*
3. Update `APK_DOWNLOAD_URL` on Render so `<UpdateGate />` links directly to the new APK.

---

## Part B: 20–30 Student/Commuter Pilot Checklist (Pune Corridors)

Target corridors: **Zeal College ↔ Katraj · Kothrud · Hinjewadi IT Park · Shivajinagar**

### Pre-Pilot Gate
- [ ] GitHub Actions CI green on `main`
- [ ] Production `/api/v1/health` returns `db.status: "ok"` and `redis.status: "connected"`
- [ ] Neon database size < 50 MB of 500 MB quota; 24h restore window set
- [ ] Fuel prices checked in Admin Console (`Fuel & Config`) against current Pune petrol/diesel/CNG/EV rates
- [ ] `trip.weekly_limit` confirmed at `14` in `app_config`

### Live Field Verification (At Least 5 Shared Trips)
- [ ] Account registration records DPDP consent + version (`2026-07-15`)
- [ ] Fare cap blocks any attempt to post above calculated fuel share
- [ ] Passenger finds rider en-route (mid-corridor pickup) and completes 6-char Boarding Code
- [ ] Live Map renders real-time movement + public `/share/:token` link loads cleanly in Chrome mobile
- [ ] Helmet check / Safe Arrival / SOS alert verified safely in test ride (resolve test SOS in Admin Console afterwards)
- [ ] Post-trip `live_locations` automatically purged (`GET /live/:trip_id` empty after completion)
- [ ] In-person cash settlement (`cash-ack`) + rating updates Trust Score & Savings dashboard
- [ ] DPDP `Export My Data (JSON)` works via native Android Share sheet
