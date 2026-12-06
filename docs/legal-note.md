# RideColab — Legal Note

> ⚠️ **IMPORTANT**: This document is for reference only. It does NOT constitute legal advice.
> RideColab is a student project. Verify all information against officially notified rules before any real-world launch.

---

## Maharashtra Motor Vehicle Aggregator Rules 2026

The Government of Maharashtra notified the Motor Vehicle Aggregator Rules, 2026 on 15 July 2026,
recognising private carpooling for cost-sharing without profit.

Key provisions relevant to RideColab (to be verified against the notified rules):
- Private vehicle pooling for cost-sharing (not profit) appears to be recognised.
- Reported limit of **14 pooling trips per week** per driver — implemented as configurable `WEEKLY_TRIP_LIMIT` in `app_config`.
- Insurance coverage for driver and passenger recommended.
- Women-only pooling options mentioned.

**RideColab implements the following guardrails** (verified against internal spec; external legal verification recommended before production launch):
- [x] Configurable weekly trip counter per rider (`trip.weekly_limit` in `app_config`, default 14) — blocks posting beyond limit.
- [x] Fare cap strictly enforced server-side (`fare_set <= fare_cap` on `POST /trips`, `PATCH /trips/:id`, and `POST /bookings`).
- [ ] Insurance and licence self-declaration checkbox before posting (private-plate/vehicle declaration supported via `vehicles` and `user_declarations`; explicit pre-trip insurance checkbox deferred if required by counsel).
- [x] Women-only filter option (`women_only` flag & gender check).
- [x] Consent screens and visible disclaimer (`consent_given_at` + `consent_version` tracking, in-app `privacy.tsx` screen).
- [x] Disclaimer: "Not a taxi service. No commission. Student project."

---

## India Digital Personal Data Protection (DPDP) Act 2023

RideColab is designed with DPDP Act 2023 in mind:
- [x] Minimum necessary data collected; zero financial/payment data handled (`cash-ack` only).
- [x] Explicit consent obtained at sign-up with version tracking (`consent_given_at`, `consent_version`).
- [x] Ephemeral `live_locations` (1 row per user/trip UPSERT) stored only during active trips, cleared on completion, and purged daily by `runDailyStorageCleanup()`.
- [x] Right to Access / Portability: full personal JSON archive via `GET /api/v1/users/me/export` (and in-app Privacy screen).
- [x] Right to Erasure: account deactivation/anonymization and cleanup of saved places, schedules, alerts, and notifications via `DELETE /api/v1/users/me`.
- [x] Data processing purposes disclosed in the in-app Privacy & Legal screen (`client/app/privacy.tsx`).

---

## Disclaimer (shown in-app)

> "RideColab facilitates cost-sharing between private vehicle owners and passengers traveling
> along the same route. This platform takes no commission and never profits from rides.
> Riders may only charge up to the actual calculated cost of fuel for the trip.
> RideColab is a student project and is not a licensed taxi or cab aggregator service.
> Users are solely responsible for complying with all applicable laws and regulations.
> Verify compliance with the Maharashtra Motor Vehicle Aggregator Rules 2026 and any other
> applicable rules before using this platform for real trips."

---

*Last updated: 2026-10-15. To be reviewed and completed in Phase 14.*
