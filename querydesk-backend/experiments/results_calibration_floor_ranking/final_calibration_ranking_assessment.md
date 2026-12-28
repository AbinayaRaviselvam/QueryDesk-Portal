# Calibration Floor Diagnosis, Ranking Contribution & Subunit Robustness Assessment

## Phase 1: Floor Activation Rates (30 Test Seeds × 10 Scenarios)
| Model Variant | Floor Active (%) |
|---|---:|
| `RAW_COUNT_ONLY` | 0.00% |
| `EFF_COUNT_ONLY` | 0.00% |
| `EFF_PLUS_RAW_HIST` | 100.00% |
| `EFF_PLUS_RAHC` | 81.33% |
| `CONTROLLED_LINEAR` | 100.00% |
| `GEOMETRIC_RAHC` | 100.00% |
| `RB_GRAHC` | 100.00% |

## Phase 3: Dependency-to-Ranking Isolation Stages (NDCG@5)
| Stage | Lexical | Sem+Temp | Sem+Loc+Unit | Existing Ctx | Oracle |
|---|---:|---:|---:|---:|---:|
| `S0_ONLY_DEP_CONST_ALL` | 0.5964 | 0.5942 | 0.7108 | 0.521 | 0.8443 |
| `S1_PLUS_SEV_URG` | 0.7048 | 0.754 | 0.754 | 0.754 | 0.8116 |
| `S2_PLUS_SCOPE` | 0.8091 | 0.8091 | 0.8091 | 0.8091 | 0.8844 |
| `S3_FULL_PROD_WITH_AGING` | 0.8091 | 0.8091 | 0.8091 | 0.8091 | 0.8844 |

## Phase 5: Subunit Robustness (t=0.32, Template-Disjoint TEST)
| Condition | PR-AUC | F1 | Overall FPR | Overall FNR | HN06 FPR | HN01 FPR | HN04 FNR |
|---|---:|---:|---:|---:|---:|---:|---:|
| `explicit_correct_subunit` | 0.7539 | 0.7184 | 0.3333 | 0.0976 | 0.0 | 0.6 | 0.0 |
| `auto_extracted_subunit` | 0.7539 | 0.7184 | 0.3333 | 0.0976 | 0.0 | 0.6 | 0.0 |
| `missing_subunit` | 0.5404 | 0.6549 | 0.4667 | 0.0976 | 1.0 | 0.6 | 0.0 |
| `incorrect_subunit` | 0.5459 | 0.5791 | 0.28 | 0.3837 | 0.3233 | 0.3933 | 0.32 |
| `ambiguous_location` | 0.3445 | 0.5781 | 0.6667 | 0.0976 | 0.0 | 0.6 | 0.0 |
