# Controlled & Bounded RAHC-HDPS (CB-RAHC-HDPS) Experiment Summary

- **Seeds:** 30 deterministic seeds (`20260101..20260130`)
- **Scenarios:** 18 (A–H + S09–S18)
- **Provisional default parameters:** `alpha = 0.5`, `lambda = 2`
- **Parameter grid:** `alpha ∈ [0, 0.25, 0.5, 0.75, 1]` × `lambda ∈ [1, 1.5, 2, 3]` (20 combinations)
- **Data source:** Pure in-memory synthetic objects (zero MongoDB access).

## Aggregate Multi-Seed Comparison (n=30 Seeds)

| Scenario | Group | Base Mean | RAHC Mean | CB-RAHC Mean (95% CI) | CB-RAHC−Base | Bound Rate |
|---|---|---:|---:|---|---:|---:|
| A_normal_independent | Hostel Block A | 0.594257 | 0.745108 | 0.679075 [0.655846, 0.702304] | +0.084818 | 0.0% |
| B_low_activity | Transport | 0.514726 | 0.54801 | 0.528227 [0.527396, 0.529058] | +0.013501 | 0.0% |
| C_coordinated_reporting | Hostel Block A | 0.513333 | 0.513333 | 0.513333 [0.513333, 0.513333] | +0 | 0.0% |
| D_repeated_submissions | Hostel Block A | 0.513333 | 0.513333 | 0.513333 [0.513333, 0.513333] | +0 | 0.0% |
| E_genuine_high_volume | Lab Complex | 0.602819 | 0.753832 | 0.727992 [0.719291, 0.736693] | +0.125173 | 0.0% |
| F_contaminated_history | Mess Hall | 0.513333 | 0.596635 | 0.52274 [0.521419, 0.524062] | +0.009407 | 0.0% |
| G_cold_start_group | Academic Block | 0.535839 | 0.591882 | 0.557367 [0.556231, 0.558504] | +0.021529 | 0.0% |
| H_single_report | Hostel Block A | 0.513333 | 0.513333 | 0.513333 [0.513333, 0.513333] | +0 | 0.0% |
| S09_mixed_indep_and_dep | Hostel Block A | 0.513333 | 0.513333 | 0.513333 [0.513333, 0.513333] | +0 | 0.0% |
| S10_spread_coordinated_96h | Hostel Block A | 0.513333 | 0.513355 | 0.513333 [0.513333, 0.513333] | +0 | 0.0% |
| S11_paraphrased_low_overlap | Hostel Block A | 0.556367 | 0.588378 | 0.570243 [0.568457, 0.572029] | +0.013876 | 0.0% |
| S12_similar_independent | Hostel Block A | 0.513333 | 0.529033 | 0.515434 [0.514505, 0.516363] | +0.002101 | 0.0% |
| S13_low_volume_group | Transport | 0.513333 | 0.521256 | 0.513333 [0.513333, 0.513333] | +0 | 0.0% |
| S14_few_historical_incidents | Library | 0.52473 | 0.567173 | 0.541905 [0.540694, 0.543116] | +0.017175 | 0.0% |
| S15_genuine_high_priority | Lab Complex | 0.876949 | 0.901194 | 0.887274 [0.886145, 0.888404] | +0.010326 | 0.0% |
| S16_high_dep_clean_hist | Lab Complex | 0.513333 | 0.513333 | 0.513333 [0.513333, 0.513333] | +0 | 0.0% |
| S17_clean_curr_contam_hist | Mess Hall | 0.515872 | 0.743418 | 0.547575 [0.546118, 0.549032] | +0.031703 | 0.0% |
| S18_safety_flagged_burst | Mess Hall | 1.375 | 1.375 | 1.375 [1.375, 1.375] | +0 | 0.0% |

## Parameter Sensitivity & Pareto Trade-Off Table

| alpha | lambda | Mean Score | Max n_cal | Avg Mult | Coord Infl. | Indep Ret. | Spearman ρ | Bound Rate | Pareto? |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|:---:|
| 0 | 1 | 0.595364 | 4.458703 | 0.426708 | 0 | 0.715364 | 1 | 0.0% | YES |
| 0 | 1.5 | 0.595364 | 4.458703 | 0.426708 | 0 | 0.715364 | 1 | 0.0% | YES |
| 0 | 2 | 0.595364 | 4.458703 | 0.426708 | 0 | 0.715364 | 1 | 0.0% | YES |
| 0 | 3 | 0.595364 | 4.458703 | 0.426708 | 0 | 0.715364 | 1 | 0.0% | YES |
| 0.25 | 1 | 0.601867 | 5.039668 | 0.437527 | 0 | 0.749434 | 0.973426 | 0.0% | YES |
| 0.25 | 1.5 | 0.601867 | 5.039668 | 0.437527 | 0 | 0.749434 | 0.973426 | 0.0% | YES |
| 0.25 | 2 | 0.601867 | 5.039668 | 0.437527 | 0 | 0.749434 | 0.973426 | 0.0% | YES |
| 0.25 | 3 | 0.601867 | 5.039668 | 0.437527 | 0 | 0.749434 | 0.973426 | 0.0% | YES |
| 0.5 | 1 | 0.613676 | 5.794716 | 0.454546 | 0 | 0.815683 | 0.939488 | 0.0% | YES |
| 0.5 | 1.5 | 0.613676 | 5.794716 | 0.454546 | 0 | 0.815683 | 0.939488 | 0.0% | YES |
| 0.5 | 2 | 0.613676 | 5.794716 | 0.454546 | 0 | 0.815683 | 0.939488 | 0.0% | YES |
| 0.5 | 3 | 0.613676 | 5.794716 | 0.454546 | 0 | 0.815683 | 0.939488 | 0.0% | YES |
| 0.75 | 1 | 0.623133 | 6.815874 | 0.484017 | 0 | 0.852917 | 0.908184 | 0.0% | YES |
| 0.75 | 1.5 | 0.623133 | 6.815874 | 0.484017 | 0 | 0.852917 | 0.908184 | 0.0% | YES |
| 0.75 | 2 | 0.623133 | 6.815874 | 0.484017 | 0 | 0.852917 | 0.908184 | 0.0% | YES |
| 0.75 | 3 | 0.623133 | 6.815874 | 0.484017 | 0 | 0.852917 | 0.908184 | 0.0% | YES |
| 1 | 1 | 0.641163 | 8.273924 | 0.553684 | 0 | 0.937479 | 0.833618 | 0.0% | YES |
| 1 | 1.5 | 0.641163 | 8.273924 | 0.553684 | 0 | 0.937479 | 0.833618 | 0.0% | YES |
| 1 | 2 | 0.641163 | 8.273924 | 0.553684 | 0 | 0.937479 | 0.833618 | 0.0% | YES |
| 1 | 3 | 0.641163 | 8.273924 | 0.553684 | 0 | 0.937479 | 0.833618 | 0.0% | YES |

## Historical Contamination Sweep (Mess Hall, 8 Independent Reports, 30 Seeds)

| Contam % | b_g (Base) | b_g* (RAHC) | b_g_ctrl (0.5) | Base P(t) | RAHC P(t) | CB-RAHC P(t) |
|---:|---:|---:|---:|---:|---:|---:|
| 0% | 4.003333 | 3.520793 | 3.762063 | 0.551923 | 0.559101 | 0.555395 |
| 20% | 6.62 | 3.005134 | 4.812567 | 0.523354 | 0.56773 | 0.541251 |
| 40% | 9.18 | 2.55223 | 5.866115 | 0.513333 | 0.577111 | 0.530323 |
| 60% | 11.983333 | 2.083788 | 7.033561 | 0.513333 | 0.588643 | 0.520229 |
| 80% | 14.44 | 1.602281 | 8.021141 | 0.513333 | 0.614778 | 0.513918 |
| 100% | 16.866667 | 1.104214 | 8.98544 | 0.513333 | 0.740793 | 0.513341 |

## Limitations & Disclosures

- Lexical-temporal overlap is a report-dependence proxy, **not** proof of malicious coordination. Paraphrased dependent reports (`S11_paraphrased_low_overlap`) evade lexical discounting and receive high scores under **all** modes.
- Similar independent reports (`S12_similar_independent`) are discounted when lexical similarity is high.
- `b_g`, `b_g*`, and `b_g_controlled` are historical calibration proxies, **not** true underreporting probabilities.
- Even with `0 < alpha < 1`, `b_g_controlled <= b_g` holds whenever `b_g* <= b_g`, so interpolation alone can still amplify calibrated counts.
- No fairness guarantee, NDCG, accuracy, or underreporting-correction claims are made.
