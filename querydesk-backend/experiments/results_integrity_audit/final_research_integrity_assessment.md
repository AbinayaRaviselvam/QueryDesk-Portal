# Final Research Integrity Assessment — QueryDesk HDPS

## 1. Separation of Evidence Types
- **Mathematical properties:** `n_cal < 1` never occurs for `RAW_COUNT_ONLY` or `EFF_COUNT_ONLY`; `n_cal <= n_eff` holds strictly for `BOUNDED_CTR_*` (`0` violations); `b_centered < 1` permits upward amplification above `n_raw`; constant `n_cal` renders Spearman/Kendall mathematically undefined (`NaN`).
- **Verified implementation behavior:** `0/6,762` domain violations across all audited factorial, info-preservation, and hard-negative test inputs; `utils/hdps.js` returns unclipped `agedScore`; `Complaint.js` lacks a structured subunit field.
- **Synthetic benchmark findings:** `EFF_COUNT_ONLY` achieves `NDCG@5 = 0.8994` (`floor = 0%`, `ρ = 1.0`); `BASELINE_HDPS` saturates at `100%` floor on hard-negative test (`NDCG@5 = 0.8091`); `BOUNDED_CTR_RAW` (`α ∈ [0,1]`) holds `0.8994` with `0` violations by discounting only `30/300` high-reporting complaints (`Mess Hall`); `BOUNDED_CTR_EFF` drops to `0.8552` at `α = 1.0`.
- **Real-data descriptive findings:** Read-only snapshot has **13 complaints**, **8 groups**, **13 unverified singleton clusters**, **0 multi-reporter clusters**, date range `2026-11-27` to `2026-12-14`.
- **Unresolved real-world hypotheses:** Actual campus duplicate/coordination prevalence, true inter-group reporting-intensity differences, and reliability of structured subunit fields.

## 2. Explicit Answers to the 8 Research Questions
1. **Are the previous factorial results mathematically valid?** Yes — `0` domain violations across all `6,762` audited combinations (`5,940` CHC + `450` floor + `72` info + `300` HN test). Only the boundary-equality floor label (`<= 1` vs `< 1`) and `NaN`-vs-`0` constant-correlation reporting needed clarification.
2. **Does `EFF_COUNT_ONLY` remain the leading candidate after auditing?** Yes (`NDCG@5 = 0.8994`, `0` violations, `0%` strict floor, `ρ = 1.0`).
3. **Does bounded centered calibration provide any measurable benefit?** No ranking gain over `EFF_COUNT_ONLY` (`0.8994` max for `BOUNDED_CTR_RAW`; `0.8552–0.8994` for `BOUNDED_CTR_EFF`). It serves solely as an asymmetric downward discount on above-average groups (changing `0` below-average complaints).
4. **How much historical data currently exists?** 13 singleton, unverified complaints across 8 groups over ~17 days (`0` multi-reporter clusters, `0` verified historical baselines).
5. **Can existing complaints support publishable empirical evaluation?** No — only qualitative case walkthroughs. They cannot validate dependency detection, `n_eff`, historical calibration, or ranking.
6. **What real annotations are required?** Dual-annotated tri-state pairs (`SAME_INCIDENT`, `DIFFERENT_INCIDENT`, `INSUFFICIENT_EVIDENCE`) covering all 8 strata in `complaint_pair_annotation_template.csv` across a multi-week chronological split, plus verified multi-reporter clusters.
7. **Should further calibration development be paused?** **Yes.** Pause new calibration formulas until real-world multi-reporter annotated data confirms whether true inter-group reporting disparities exist.
8. **What is the simplest defensible final QueryDesk model?** **Context-aware effective-count scoring (`EFF_COUNT_ONLY` with `semantic_plus_location_subunit`, optional structured subunit field, and separate smooth SLA evaluation)** — keeping `BASELINE_HDPS` unchanged as the current production default until real data justifies migration.
