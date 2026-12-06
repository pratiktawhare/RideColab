# RideColab — 10-Minute Live Demo Script

Use this script to walk reviewers through the complete commuter, safety, and operations flow end-to-end.

> **Pre-demo check (2 minutes before):**
> 1. Confirm `GET /api/v1/health` returns `200` (`db.status: "ok"`).
> 2. Have two devices/emulators (or one phone + web/API client) logged in as:
>    - **Rider**: `rider@demo.ridecolab.dev`
>    - **Passenger**: `passenger@demo.ridecolab.dev`
> 3. Open the **Admin Console** (`http://localhost:5173` or Vercel URL) in a browser tab.

---

## 1. Welcome, Legal Guardrail & Pune Identity (1 min)
- Open the mobile app on the **Login / Consent** screen.
- Highlight the tagline (*"Share the road. Split the cost. Nobody profits."*) and non-commercial disclaimer (*"Not a taxi service. No commission. Student project."*).
- Point out that DPDP consent timestamp + version are recorded on account creation.

## 2. Rider Flow — Vehicle, Cost Cap & Posting a Trip (2 min)
- Log in as **Rider** and open **Account → My Vehicles**.
- Show custom/catalog vehicle fuel efficiency (`km/l`) and explain how **The Money Rule** calculates cost strictly from live Pune fuel prices.
- Switch to **Offer a ride** (`POST /trips`) from **Zeal College / Katraj** to **Hinjewadi Phase 1**:
  - Show recommended split cost vs hard server-side **Cost-Share Cap**.
  - Attempt or explain setting an inflated fare above the cap — rejected server-side (`FARE_CAP_EXCEEDED`).
  - Publish the trip (optionally tagging a Pune Commuter Community).

## 3. Passenger Flow — Corridor Matching & Community Board (2 min)
- Log in as **Passenger**.
- Open **Community tab**: show 1-tap open joining and the **Rides Needed Board** + **Buddy Carpool Pools**.
- Return to **Home → Find a ride**: search from **Katraj / Wakad** along the rider's route.
- Point out **PostGIS `ST_LineSubstring` sub-route matching** and ranked score breakdown (route overlap, time fit, minimal detour, trust score).
- Request **1 seat** (or instant book if enabled).

## 4. Boarding OTP & Live Safety Experience (2.5 min)
- On the Rider phone: accept booking and generate the **6-character Boarding Code**.
- Start the ride with the code and open the **Live Ride Map** (`MapLibre + OpenFreeMap`).
- Demonstrate:
  - **Bike Helmet Check** confirmation (when on two-wheeler).
  - **Share Live Trip** (`POST /trips/:id/live-share`) → open the generated `/share/:token` public browser link showing real-time position without requiring family login.
  - Explain Socket.io room authorization (only trip rider + accepted passengers can join) and automatic route-deviation / long-stop alerts.

## 5. Direct Cash Settlement, Trust & DPDP Privacy (1.5 min)
- Complete the ride:
  - Both sides confirm **In-Person Cash Settlement (`cash-ack`)** — emphasise **₹0 processed in-app**.
  - Submit quick **Star Rating + Tags** (`Punctual`, `Safe riding`) updating Trust Score.
  - Open **Savings tab**: show money saved, $\text{CO}_2$ avoided, Achievement Badges, and shareable impact card.
- Open **Account → Privacy, Data & Legal** (`privacy.tsx`) and switch language (`English` / `हिन्दी` / `मराठी`). Show **Export My Data (JSON)** and **Delete Account**.

## 6. Operations & Safety Console (1 min)
- Switch to the **Admin Console** browser tab:
  - Show **KPIs**, 7-day volume chart, and **Free-Tier Neon Storage meter** (`DB MB / 500 MB`).
  - Click **🧹 Run Storage Cleanup** (`POST /admin/maintenance/cleanup`) to show ephemeral cache & expired row pruning.
  - Briefly show **Live SOS Queue**, **Safety Reports**, and **Fuel & Config** (`trip.weekly_limit = 14`).
