# Final Research Limitations — QueryDesk HDPS

## 1. Real-World Data Absence
- The read-only local snapshot (`research_outputs/post_migration_live/querydesk_calculation_trace.csv`) contains only **13 complaints**, **8 groups**, **13 unverified singleton clusters**, **0 multi-reporter clusters** (`max n_distinct = 1`), and **0 staff-verified baselines** over ~17 days (`2026-11-27` to `2026-12-14`).
- No real-world claim about dependency detection, `n_eff`, historical calibration, fairness, or population underreporting is currently supported.

## 2. Synthetic Benchmark Degeneracy (Uniform-Age Experiments)
- Although 30 seeds produced 30 distinct hashes (varying timestamps and historical clusters), `semantic_plus_location_subunit` ignores timestamps and draws every template from fixed 5–6 sentence banks. Consequently, `distinct_seed_neff_vectors = 1` and **`ndcg5_sd = 0.0`** under uniform `12h` aging. Statistical tests on uniform-age outcomes represent **1 unique deterministic scenario ordering**, not 30 independent datasets.

## 3. Scope Estimator Limitations (All 7 Cases Audited)
- **`PROD_KEYWORD`** returns **`0.70`** for unsupported keyword stuffing, repeated keywords, exaggerated language, **AND negation** (`"NOT a campus wide outage, just my single room fan"`).
- **`CAPPED_KEYWORD`** reduces all four adversarial/negation cases to **`0.35`** (halving inflation, `+0.030` base score vs `+0.135`), **but still does not parse negation** and still adds `+0.10` scope over missing/neutral text (`0.25`).
- **`STRUCTURED_FACILITY_COUNT`** eliminates text stuffing (`0.20`), but suppresses genuine single-facility widespread emergencies (`HN09: 0.20` vs `PROD_KEYWORD: 0.40`).

## 4. SLA Aging Trade-Offs (Verified in Task 5)
- `STEP_PRODUCTION` exhibits severe threshold discontinuities (`0.2333–0.2533` around `B = 0.55` at `24h`; `0.7002` max across all thresholds at `24h`) and is **unbounded** (`14.58` at `1000h`).
- `CONTINUOUS_LINEAR` eliminates discontinuities (`ε=1e-6 → 3e-6`) but remains **unbounded** (`7.56` at `1000h`).
- `CONTINUOUS_BOUNDED` eliminates discontinuities (`ε=1e-6 → 3e-6`), is **strictly bounded** (`0.70` at `1000h`), preserves the safety floor (`old_med_72h = 0.8235 < new_safety_0h = 0.8500`), and lifts heterogeneous-age `NDCG@5` from **`0.7057 → 0.7397`** (`+0.0340`).
- **Trade-off:** Because continuous aging smoothly accelerates aging above `B = 0.20`, an older Medium complaint (`B = 0.549, t = 48h → 0.8013`) **can** overtake a newer High complaint (`B = 0.551, t = 18h → 0.6499`), which requires stakeholder SLA policy approval before deployment.

## 5. Subunit & Multilingual Proxy Limitations
- `subunit` has no structured field in `models/Complaint.js`; regex extraction succeeded on `100%` of synthetic `HN06` texts vs `14%` of other texts.
- Text similarity cannot distinguish **true coordination** from genuine topical similarity (boilerplate templates `HN02` remain difficult without location/subunit context).
- Reporter identity, device/IP metadata, and population denominators are excluded for privacy and data-availability reasons; underreporting cannot be estimated from ticket volume alone.
