# IEEE Results & Evidence Classification Matrix

| # | Research Claim | Classification | Primary Verified Evidence |
|---:|---|---|---|
| 1 | `n_cal = max(1, n_eff / b_raw)` creates structural floor saturation whenever `n_eff ≤ b_raw` (73.3%–100% in tested regimes) | **Mathematically established** | `calibration_scale_audit.csv`, `floor_definition_audit.csv` (`6,762` valid domain rows, `0` violations) |
| 2 | Absolute bound `λ * n_eff` (`λ ≥ 1`) is inert whenever `b_g ≥ 1`; baseline-relative `λ * n_cal_base` actively caps amplification (5%–63%) | **Mathematically established** | `results_geometric/parameter_sensitivity.csv`, `geometricRahc.test.js` |
| 3 | Log-space geometric interpolation satisfies `b_g* ≤ b_geo ≤ b_linear ≤ b_g` (AM–GM) and stays finite/positive | **Mathematically established** | `geometricRahc.test.js` (11/11), `570/570` runtime invariants |
| 4 | Production `STEP_PRODUCTION` aging jumps sharply at `B ∈ {0.30, 0.55, 0.80}` (up to `0.7002` at `24h`, unbounded `14.58` at `1000h`); `CONTINUOUS_BOUNDED` removes discontinuities (`3e-6` at `ε=1e-6`), caps at `0.70`, and stays monotonic | **Mathematically established** | `results_final_audit/_audit_snapshot.json`, `sla_continuity.csv` |
| 5 | Normalized centered propensity `b_centered < 1` permits `n_cal > n_raw` (including single-report amplification); `EFF_COUNT_ONLY` never drops `< 1` | **Mathematically established** | `calibration_invariants.csv`, `floor_definition_audit.csv` |
| 6 | Offline `all-MiniLM-L6-v2` reduces paraphrased/Tanglish coordination FNR sharply vs lexical overlap (`HN04/HN05`) | **Synthetic experimentally supported** | `results_hard_negative_validation/dependency_metrics.csv` (`HN04: 95.6%→5.6%`, `HN05: 80%→0%`) |
| 7 | Pure dense embeddings conflate topical similarity with coordination on hard negatives (`PR-AUC = 0.297` vs `0.353` prevalence); adding location + subunit raises `PR-AUC → 0.754`, `F1 → 0.718` | **Synthetic experimentally supported** | `results_context_ranking_audit/estimator_component_ablation.csv` |
| 8 | On matched template-disjoint test tasks, `E_EFF_PLUS_CAPPED_AND_CONT` lifts uniform `NDCG@5` (`0.8091→0.9398`, `PWAcc: 0.629→0.886`) and heterogeneous-age `NDCG@5` (`0.6919→0.7397`, `p_holm = 1.38e-6`) while holding `HN09` at rank `1` and demoting `HN10` (`4→7`) | **Synthetic experimentally supported** | `final_matched_framework_comparison.csv`, `final_statistical_integrity.csv` |
| 9 | `CAPPED_KEYWORD` cuts keyword-stuffing base-score inflation by `78%` (`+0.135→+0.030`) vs `PROD_KEYWORD` | **Synthetic experimentally supported** | `scope_robustness.csv`, `_audit_snapshot.json` |
| 10 | QueryDesk currently holds 13 unverified singleton complaints across 8 groups (`2026-11-27`–`2026-12-14`), zero multi-reporter clusters, and no structured subunit field | **Real-world supported** | `real_data_inventory.csv` (read-only snapshot) |
| 11 | Optional hashed `subunitHash` field improves real-world boilerplate disambiguation without exposing PII | **Proposed but unvalidated** | `proposed_privacy_preserving_schema.md` |
| 12 | Real-world deployment of `EFF_COUNT_ONLY` + `semantic_plus_location_subunit` + `CAPPED_KEYWORD` + `CONTINUOUS_BOUNDED` improves campus complaint prioritization | **Proposed but unvalidated** | Requires annotated multi-reporter campus dataset |
| 13 | Lexical/semantic similarity proves malicious coordination or estimates true underreporting probability | **Unsupported or rejected** | Explicitly rejected throughout all audits |
| 14 | `NDCG@5 = 1.0000` generalizes out-of-distribution to realistic hard negatives | **Unsupported or rejected** | Caused by shared `TEXT_BANK` leakage in `run_validation_study.py` |
| 15 | Complex historical calibration (`BASELINE`, `RAHC`, `RB_GRAHC`, `CHC`) outperforms `EFF_COUNT_ONLY` on hard-negative ranking | **Unsupported or rejected** | `EFF_COUNT_ONLY` tied or beat every calibration variant (`0.8994`) |
| 16 | `PROD_KEYWORD` ignores negated scope statements | **Unsupported or rejected** | Task 4 confirmed `"NOT a campus wide outage"` scores `0.70` |

## Claims That MUST NOT Appear in the IEEE Paper
1. Do **not** claim real-world validation or production superiority over `BASELINE_HDPS`.
2. Do **not** claim `NDCG@5 = 1.0000` from the earlier shared-template validation script.
3. Do **not** claim that 30 uniform-age test seeds represent 30 independent datasets (`distinct_seed_neff_vectors = 1`).
4. Do **not** claim `CAPPED_KEYWORD` was the strict `dev`-only argmax winner (`STRUCTURED_FACILITY_COUNT` beat it on `dev` by `+0.0069` before failing on `test`).
5. Do **not** claim semantic embeddings distinguish independent corroboration from coordination without structured context.
6. Do **not** claim QueryDesk detects malicious intent, estimates true underreporting rates, or guarantees demographic fairness.
7. Do **not** cite `p = 1.0` on deterministic identical-output pairs as statistical equivalence proof.
