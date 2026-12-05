# User Verification & Identity Architecture Plan (Future Phase)

> **Status**: Planned / Reference Only (Do Not Execute Yet)  
> **Benchmark**: BlaBlaCar, Quick Ride, sRide  
> **Target Audience**: Students & Daily Commuters in Pune, India  
> **Compliance**: India Digital Personal Data Protection (DPDP) Act 2023, Motor Vehicle Aggregator Guidelines  

---

## 1. Executive Summary & Problem Statement

In RideColab's current authentication flow:
- Registration only collects `name`, `email`, `password`, `gender`, and `mode`.
- Mobile phone numbers are not collected.
- Emails and mobile numbers are unverified.

### Why This Is a Critical Challenge in Real-World Carpooling:
1. **Safety & Real-World Accountability**: Peer-to-peer transport involves two strangers sharing a private car or two-wheeler. Anonymous or disposable accounts present a severe safety risk in case of harassment, theft, or accidents.
2. **Driver-Passenger Coordination**: Riders and passengers cannot coordinate roadside pickups ("I am waiting near the flyover bus stop") without a verified phone line.
3. **SOS & Emergency Response**: In the event of an SOS trigger, emergency services and registered emergency contacts require a verified, authentic mobile number.
4. **Preventing Spam & Seat Blocking**: Unverified email accounts allow bad actors to create burner profiles to maliciously reserve and block all seats on a rider's trip.

---

## 2. Industry Benchmark: How Leading Platforms Handle Verification

### A. BlaBlaCar (Inter-City Standard)
BlaBlaCar enforces a multi-tier identity verification ladder:
1. **Mobile Number Verification (Mandatory on Signup)**:
   - User inputs mobile number with country code (+91 for India).
   - A 6-digit SMS OTP is verified before ride publishing or seat booking is allowed.
2. **Email Address Verification**:
   - Confirmation link or OTP sent to verify the email address for booking receipts, emergency alerts, and password recovery.
3. **Government ID Verification (Trust Badge)**:
   - Users upload a government-issued photo ID (Aadhaar, Driving License, or Passport).
   - Automated OCR extracts name and photo; a liveness selfie check matches the user's face.
   - Profile receives a **"Verified ID"** badge, increasing booking acceptance by 80%+.

### B. Quick Ride & sRide (India Daily Commute & Campus Standard)
In urban India, the gold standard for daily carpooling trust is **Institutional & Corporate Email Verification**:
1. **Mobile OTP (Primary Identity Anchor)**:
   - SIM cards in India are tied to government KYC; a verified phone number anchors the user to a legitimate identity.
2. **College / Local Campus Context (No Official Domain Required)**:
   - Most local colleges and student groups do not issue `@*.edu.in` / `@*.ac.in` institutional emails, and students sign up with personal Gmail addresses.
   - Instead of domain-gated email checks, campus trust is achieved via **Open Community Membership + Optional Peer Classmate Vouching** (Phase 11), paired with personal **Mobile OTP + Gmail OTP** for account authenticity.
3. **Driving License (DL) & RC Declaration**:
   - Vehicle owners declare valid DL and vehicle insurance before publishing rides (`POST /users/me/declarations` — already live).

---

## 3. Privacy & Data Storage (DPDP Act 2023 Principles)

Under India's **Digital Personal Data Protection Act 2023**, RideColab must follow strict data minimization and purpose limitation:

### A. What Personal Data To Store
- **Full Legal Name**: Stored in DB; only first name and initial shown publicly.
- **Mobile Number**: Stored in DB; strictly masked until a ride booking is confirmed.
- **Personal Email**: Kept completely private from other users. Verified via free Gmail SMTP (no custom domain needed).
- **Campus / Community Tag**: Optional community membership + peer vouch badge (`"Zeal College · Peer Verified"`), with zero institutional email domain required.
- **Gender**: Stored to support Women-Only trip filtering.
- **Emergency Contacts**: Up to 3 contacts (name, relationship, phone) for SOS dispatch.

### B. Privacy Matrix

| Data Field | Search Cards / Public | Confirmed Co-Travelers | System Admin Only |
|---|---|---|---|
| **First Name + Initial** | Visible | Visible | Visible |
| **Trust Score & Badges** | Visible ("Phone ✓", "Zeal College · Peer Vouch ✓") | Visible | Visible |
| **Phone Number** | ❌ **Hidden** | ✅ **Revealed only AFTER booking is accepted** | Visible |
| **Email Address** | ❌ **Hidden** | ❌ **Hidden** | Visible |
| **Emergency Contacts** | ❌ **Hidden** | ❌ **Hidden** | Triggered only on SOS |
| **Live Location GPS** | ❌ **Hidden** | ✅ **Visible during active ride only** | 🗑️ Auto-deleted after trip |

---

## 4. Free-Tier Implementation Strategy for RideColab

Commercial Indian SMS gateways (Twilio, Gupshup, Fast2SMS) require DLT enterprise registration with TRAI and per-SMS fees. RideColab can achieve production-grade verification with zero infrastructure cost:

### 1. Mobile Phone Verification via Firebase Phone Auth
- **Service**: Google Firebase Authentication (Phone Auth).
- **Free Quota**: **10,000 SMS OTPs per month** completely free.
- **Workflow**:
  1. User enters 10-digit Indian mobile number (`+91 98765 43210`).
  2. Firebase delivers an SMS OTP and verifies it on the client device.
  3. RideColab server receives the verified Firebase token and marks `is_phone_verified = true`.
  4. *Development/Testing Mode*: Configured with fixed test numbers (e.g., `+91 99999 99999` with OTP `123456`) to consume zero quota during automated or local testing.

### 2. Personal Email Verification (Render Free Tier Compatible — Zero SMTP & Zero Custom Domain)
> ⚠️ **Render Free Tier Constraint**: Render blocks outbound SMTP ports (`25`, `465`, `587`) on free web services, so traditional Nodemailer SMTP (`smtp.gmail.com`) times out (`ETIMEDOUT`). Use one of these 100% free HTTPS/Firebase options instead:

- **Option A — Firebase Auth Email Verification (`sendEmailVerification`) *(Recommended)***:
  - **Free Quota**: **1,000 verification emails/day** free on Firebase Spark tier (note: avoid passwordless `sendSignInLinkToEmail` which is capped at 5/day on Spark; use `sendEmailVerification()` + optional Google Sign-In instead).
  - **Zero Domain Needed**: Dispatches directly from Google/Firebase servers using the default `noreply@<project>.firebaseapp.com` sender — never opens SMTP ports from Render.
  - **Workflow**:
    1. Client calls `sendEmailVerification()` on the Firebase user session (or signs in with Google OAuth, which is pre-verified).
    2. User taps the verification link in Gmail → RideColab server verifies the Firebase ID token (`email_verified === true`) and sets `is_email_verified = true`.
- **Option B — Brevo / Gmail HTTP API over HTTPS (Port 443, if 6-digit numeric OTP in-app is desired)**:
  - **Service**: Brevo HTTPS REST API (**300 emails/day free** with a single verified `@gmail.com` sender, no custom domain DNS required) or official Google Gmail API over HTTPS OAuth2.
  - **Workflow**: Render sends OTP via `fetch()` over Port `443` HTTPS, hashes the 6-digit OTP into `otp_verifications` with 10-min expiry.

### 3. Campus / Community Trust Badge (Open Join + Optional Peer Vouching)
- Because neither RideColab nor local colleges have institutional domains:
  1. Any student can join a college/local community in 1 tap (or invite code) in **Phase 11**.
  2. Fellow members who know the user can optionally tap **"Vouch Classmate"** to award a **`Peer Verified`** trust badge without restricting new users.

---

## 5. Proposed Database Schema (For Future Migration)

```sql
-- 1. Extend users table with verification state
ALTER TABLE users
ADD COLUMN IF NOT EXISTS phone VARCHAR(15) UNIQUE,
ADD COLUMN IF NOT EXISTS is_phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS is_email_verified BOOLEAN NOT NULL DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;

-- 2. OTP Verification table for phone & personal email verification
CREATE TABLE IF NOT EXISTS otp_verifications (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  identifier  TEXT        NOT NULL, -- phone number or email address
  otp_hash    TEXT        NOT NULL,
  type        VARCHAR(20) NOT NULL, -- 'phone', 'email'
  expires_at  TIMESTAMPTZ NOT NULL,
  attempts    INT         NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_otp_identifier_type ON otp_verifications(identifier, type);
```

---

## 6. Recommended Execution Timing & Rollout Strategy

### Can You Execute This After Phase 15?
**Yes — and for a student/capstone timeline, executing it right BEFORE opening to unknown public users (either late Phase 14/pre-pilot OR right after Phase 15 as `v1.1`) is ideal:**
- **Why wait until Phase 12–15 or post-Phase 15?**
  1. **Faster Demo & Feature Testing (Phases 11–14)**: Creating test accounts during viva demos, UI testing, and automated Supertest suites stays instant without triggering SMS/email OTP throttles.
  2. **Clean Separation of Concerns**: Wait until Phase 11 (Communities), Phase 12 (Schedules/Rain), and Phase 15 (Production Deploy) are live so you configure Firebase Phone & Email Verification (or Brevo HTTPS API) once against the production Render server.
  3. **When It Becomes Essential**: As soon as you move beyond trusted friends (e.g., sharing the Phase 15 APK publicly across campus WhatsApp groups to 30+ strangers), enabling Phone + Email verification prevents fake/burner accounts and gives riders/passengers a verified masked contact number after booking acceptance.

### Rollout Checklist (When Ready To Execute)
1. **Step 1 — Database Migration**:
   - Add phone & verification columns to `users` + create `otp_verifications` table + `app_config` toggles (`auth.require_phone_otp`, `auth.require_email_otp` default `false` during staging, `true` for public launch).
2. **Step 2 — Backend Auth Endpoints**:
   - `POST /api/v1/auth/phone/verify` (accepts Firebase Phone Auth ID token or test number bypass in dev/test).
   - `POST /api/v1/auth/email/verify` (accepts Firebase `email_verified` ID token, or `send-otp`/`verify-otp` via Brevo HTTPS Port 443 API).
3. **Step 3 — Client Auth & Profile UI**:
   - Add optional/verified phone input in `register.tsx` and verification status cards (`Phone ✓`, `Email ✓`, `Community Peer Vouch ✓`) in `account.tsx` / `user-profile.tsx`.
4. **Step 4 — Co-Traveler Phone Masking**:
   - Expose rider/passenger phone numbers only inside `booking-detail.tsx` and `live-ride.tsx` once a booking reaches `accepted` or `started` status (never on search cards).
