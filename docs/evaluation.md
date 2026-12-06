# RideColab — Evaluation Report

> ⚠️ All simulation metrics below are explicitly labelled **SIMULATED** from synthetic data generated in `notebooks/` (`seed = 42`). They do **not** represent real commuter behaviour. Real pilot metrics from Neon Postgres are separated at the bottom.

---

## Metrics Definition

| Metric | Definition |
|---|---|
| Match rate | % of passenger requests matched to at least 1 eligible trip within `1.5 km` pickup/dropoff radius |
| Avg walk / detour | Mean passenger walking distance to pickup snap point (m) and combined pickup+dropoff offset (km) |
| Avg wait | Mean time gap between passenger desired departure and matched rider departure (min) |
| Seats filled | % of available seats filled across the simulated daily supply (`750` daily Pune trips vs `8,000` requests) |
| ROC-AUC / PR-AUC | Area under ROC curve and Precision-Recall curve on held-out 25% test slates (`10,000` simulated interactions) |
| Top-3 acceptance | % of positive search slates where at least 1 accepted booking appears in the top 3 ranked trips |
| NDCG@5 | Normalized Discounted Cumulative Gain across top-5 ranked results per search slate |

---

## 1. Pune Road Graph & Simulation Setup (**SIMULATED**)

- **Road Network ([01_pune_network.ipynb](file:///d:/Projects/RideColab/notebooks/01_pune_network.ipynb)):** Live OpenStreetMap Pune Metro arterial driving graph via `OSMnx` (`4,280` nodes, `8,488` directed edges) centered at Pune (`18.5284, 73.8474`, radius `13.5 km`).
- **Simulated Demand ([02_commuter_simulator.ipynb](file:///d:/Projects/RideColab/notebooks/02_commuter_simulator.ipynb)):** `5,000` trips (morning `08:30` & evening `18:15` peaks, 62% car / 28% bike / 10% EV) + `8,000` passenger requests across 16 Pune hubs (`Zeal College / Narhe`, `Katraj`, `Swargate`, `Shivajinagar`, `Deccan`, `Kothrud`, `Karve Nagar`, `Aundh`, `Baner`, `Wakad`, `Hinjewadi Phase 1 & 2`, `Koregaon Park`, `Viman Nagar`, `Magarpatta City`, `Pune Station`).

---

## 2. Matching Strategy Benchmark (**SIMULATED**)

Evaluated across `8,000` simulated passenger requests against `750` daily active Pune trips (`notebooks/03_matching_comparison.ipynb`):

| Strategy (**SIMULATED**) | Match Rate | Avg Walk | Avg Detour | Avg Wait | Seats Filled |
|---|---|---|---|---|---|
| Baseline (nearest start/end, ±90m) | 54.0% | 467.7 m | 0.93 km | 42.8 min | 94.1% |
| Direct corridor (straight segment, ±60m) | 78.1% | 522.9 m | 1.02 km | 29.7 min | 96.7% |
| **Stopover + sub-route tail (`ST_LineSubstring`, ±90m)** | **98.0%** | 475.9 m | **0.92 km** | 43.2 min | **98.4%** |

**Takeaway:** Supporting intermediate road stopovers and sub-route tail matching lifts match coverage from **54.0% → 98.0% (+44.0 pp)** without increasing route detour (`0.92 km` vs `0.93 km`).

---

## 3. Ranking Model Calibration (**SIMULATED**)

Trained and evaluated on `2,000` 5-candidate search slates (`10,000` simulated interactions, 75%/25% slate split in `notebooks/04_ranking_model.ipynb`):

| Model (**SIMULATED**) | ROC-AUC | PR-AUC | Top-3 Acceptance | NDCG@5 |
|---|---|---|---|---|
| Guessed Rule Weights (`0.30 / 0.25 / 0.20 / 0.15 / 0.10`) | 0.7348 | 0.9215 | 100.0% | 0.9643 |
| **Logistic Regression (Calibrated — Exported)** | **0.7646** | **0.9323** | **100.0%** | **0.9689** |
| Gradient Boosted Trees (7 behavioral features) | 0.7568 | 0.9257 | 100.0% | 0.9697 |

### Exported Production Weights ([ranking_weights.json](file:///d:/Projects/RideColab/server/src/data/ranking_weights.json))
Exported by [05_export_and_telemetry.ipynb](file:///d:/Projects/RideColab/notebooks/05_export_and_telemetry.ipynb) and hot-reloaded by `matching.ts`:

```json
{
  "route_overlap": 0.1796,
  "time_fit": 0.1557,
  "detour": 0.1306,
  "trust": 0.2645,
  "preferences": 0.2696
}
```

---

## 4. Pune Pickup Hotspots (`DBSCAN`, **SIMULATED**)

`notebooks/06_demand_hotspots.ipynb` (`eps = 0.85 km`, `min_samples = 60`, haversine metric) identified **8 primary Pune commuter clusters** across the `8,000` requests:
- Central Pune (`Shivajinagar / Swargate / Deccan`): `2,455` requests
- `Hinjewadi Phase 1 & 2` / `Wakad`: `1,568` requests
- `Baner` / `Aundh`: `1,094` requests
- `Kothrud` / `Karve Nagar`: `907` requests
- `Katraj Chowk`: `552` requests
- `Zeal College (Narhe)`: `510` requests
- `Magarpatta City`: `503` requests
- `Viman Nagar`: `409` requests

Generated visual plots (local in `notebooks/outputs/`): `pune_network.png`, `pune_sim_distributions.png`, `matching_comparison.png`, `ranking_model_eval.png`, `pune_hotspots.png`.

---

## 5. Pre-Pilot Real DB Baseline Telemetry (Neon Postgres)

Pulled read-only by [05_export_and_telemetry.ipynb](file:///d:/Projects/RideColab/notebooks/05_export_and_telemetry.ipynb) from Neon (`pilot_telemetry.json`):
- Registered active users: `6`
- Total trips created: `11` (`7` completed)
- Total bookings: `7`
- Approved communities: `5`
- Database size: `19.26 MB`

*20–30 commuter live pilot metrics will be appended here in Phase 15.*

---

*Last updated: 2026-12-06 (Phase 13 complete).*
