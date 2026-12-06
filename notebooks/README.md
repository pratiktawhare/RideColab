# RideColab — Data Science & Route Simulation Notebooks (Phase 13)

> **Important:** These notebooks run **locally only** for offline route simulation, ranking calibration, and evaluation reporting. Neither Python nor `notebooks/` is deployed to production.
> All synthetic benchmarks are explicitly labelled **SIMULATED**.

## Notebooks

1. `01_pune_network.ipynb` — Extract & cache the Pune Metro road graph (`notebooks/data/pune_network.graphml`) via `OSMnx`.
2. `02_commuter_simulator.ipynb` — Simulate 5,000 trips (including stopovers & peak/off-peak schedules) and 8,000 passenger requests across Pune.
3. `03_matching_comparison.ipynb` — Compare Point-to-Point Baseline vs Direct Corridor vs Stopover + Sub-Route Tail (`ST_LineSubstring` model).
4. `04_ranking_model.ipynb` — Simulate 10,000 accept/complete outcomes and compare Rule Weights vs Logistic Regression vs Gradient Boosted Trees (`ROC-AUC`, `PR-AUC`, `NDCG@5`).
5. `05_export_and_telemetry.ipynb` — Export normalized calibrated coefficients to `server/src/data/ranking_weights.json` (triggering Node hot-reload) and collect read-only aggregate pilot DB stats.
6. `06_demand_hotspots.ipynb` — DBSCAN spatial clustering of Pune pickup hotspots.

## Run Locally

```bash
python -m pip install -r notebooks/requirements.txt
python notebooks/build_and_run.py
```
