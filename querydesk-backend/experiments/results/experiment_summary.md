# RAHC-HDPS vs BASELINE_HDPS Synthetic Experiment Summary

- **Seed:** `20261228`
- **Evaluation timestamp:** `2026-12-28T12:00:00.000Z`
- **Data source:** Pure in-memory synthetic JavaScript objects (no MongoDB connection).
- **Eligible verified clusters:** 21 (excluded pending/future: 1 post-cutoff)
- **Campus raw historical mean (`y_bar`):** 6.809524
- **Campus effective historical mean (`y_bar*`):** 2.497251

## Comparison Table (Scenarios A–H)

| Scenario | Group | n | meanRho | n_eff | m_g | b_g | b_g* | n_cal | n_cal* | Impact (Base/RAHC) | Score (Base/RAHC) | Diff (%) | Rank (B→R) | Time (ms) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---|---|---:|---:|
| A_normal_independent | Hostel Block A | 20 | 0.000482 | 19.818508 | 6 | 5.549784 | 3.126973 | 3.571041 | 6.337921 | 0.621053 / 0.74322 | 0.594649 / 0.747966 | +0.153317 (25.7828%) | 2→2 | 6.8094 |
| B_low_activity | Transport | 5 | 0 | 5 | 4 | 4.89418 | 2.439974 | 1.021622 | 2.049202 | 0.353582 / 0.470141 | 0.514408 / 0.549376 | +0.034968 (6.7977%) | 4→5 | 0.2743 |
| C_coordinated_reporting | Hostel Block A | 20 | 0.924166 | 1.077635 | 6 | 5.549784 | 3.126973 | 1 | 1 | 0.35 / 0.35 | 0.513333 / 0.513333 | +0 (0%) | 5→6 | 2.5788 |
| D_repeated_submissions | Hostel Block A | 15 | 0.996388 | 1.003383 | 6 | 5.549784 | 3.126973 | 1 | 1 | 0.35 / 0.35 | 0.513333 / 0.513333 | +0 (0%) | 6→7 | 0.4951 |
| E_genuine_high_volume | Lab Complex | 20 | 0.000405 | 19.847386 | 5 | 5.004762 | 2.674811 | 3.9657 | 7.420108 | 0.643414 / 0.776846 | 0.601358 / 0.758054 | +0.156696 (26.057%) | 1→1 | 2.461 |
| F_contaminated_history | Mess Hall | 8 | 0.000163 | 7.990871 | 6 | 11.277056 | 1.752972 | 1 | 4.55847 | 0.35 / 0.634446 | 0.513333 / 0.598667 | +0.085334 (16.6235%) | 7→3 | 0.3688 |
| G_cold_start_group | Academic Block | 10 | 0.000267 | 9.975991 | 0 | 6.809524 | 2.497251 | 1.465006 | 3.994789 | 0.424572 / 0.62047 | 0.535705 / 0.594474 | +0.058769 (10.9704%) | 3→4 | 0.6446 |
| H_single_report | Hostel Block A | 1 | 0 | 1 | 6 | 5.549784 | 3.126973 | 1 | 1 | 0.35 / 0.35 | 0.513333 / 0.513333 | +0 (0%) | 8→8 | 0.114 |

## Coordination Escalation Sweep (Hostel Block A, 1.5h burst)

| n | meanRho | n_eff | M1 Raw P(t) | M1 Δ from n=1 | Base P(t) | Base Δ | RAHC P(t) | RAHC Δ | RAHC - Base |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 0 | 1 | 0.513333 | +0 | 0.513333 | +0 | 0.513333 | +0 | +0 |
| 2 | 0.975262 | 1.012524 | 0.537708 | +0.024375 | 0.513333 | +0 | 0.513333 | +0 | +0 |
| 4 | 0.924401 | 1.060107 | 0.578333 | +0.065 | 0.513333 | +0 | 0.513333 | +0 | +0 |
| 8 | 0.940083 | 1.055328 | 0.747 | +0.233667 | 0.513333 | +0 | 0.513333 | +0 | +0 |
| 12 | 0.940279 | 1.057915 | 0.7798 | +0.266467 | 0.513333 | +0 | 0.513333 | +0 | +0 |
| 16 | 0.938885 | 1.060777 | 0.803333 | +0.29 | 0.513333 | +0 | 0.513333 | +0 | +0 |
| 20 | 0.935011 | 1.065802 | 0.807273 | +0.29394 | 0.513333 | +0 | 0.513333 | +0 | +0 |

## Honest Interpretation & Limitations

- Because effective counts `n_eff_i <= n_i`, `y_bar* <= y_bar` and `b_g* <= b_g` in groups with dependent historical bursts.
- A smaller denominator `b_g*` **increases** `n_cal* = max(1, n_eff / b_g*)` whenever `n_eff > b_g*`. This can be beneficial in contaminated histories (Scenario F) but can also raise priority scores of normal or residual coordinated reports if `b_g*` shrinks campus-wide.
- `mean_rho` is a lexical-temporal dependence proxy, not proof of malicious coordination. `b_g` and `b_g*` are historical calibration proxies, not true reporting/underreporting probabilities.
- No fairness improvement, NDCG, accuracy, or underreporting-correction claims are made because no ground-truth incident labels exist.
