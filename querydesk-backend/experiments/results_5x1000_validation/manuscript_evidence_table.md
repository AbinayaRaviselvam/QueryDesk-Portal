# Manuscript-Ready Evidence Table — 5×1,000 Independent Synthetic Validation

> **Research Integrity Statement:** All evidence below derives from **5 independent synthetic datasets** (`N = 5` datasets × `1,000` complaints / `200` incidents each = `5,000` complaints, `1,000` incidents; zero exact text overlap across datasets). Statistical uncertainty uses **t-intervals across the 5 independent datasets (`df = 4`)** — never treating complaint pairs or snapshot seeds as independent observations. **No claims of real-world effectiveness, fairness, underreporting correction, or universal superiority are made.**

## Aggregate Results Across 5 Independent Datasets (`Mean ± SD [95% t-CI, df=4]`)

| Configuration | PR-AUC | F1 | `n_eff` MAE | NDCG@5 | Recall@5 | Pairwise Acc | Scope MAE | Safety Rank |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `BASELINE_HDPS` | 0.9398±0.0241 | 0.8084±0.0294 | 2.8161 | 0.8081±0.0449 | 0.3936 | 0.7847±0.0602 | 0.2177 | 3.00 |
| `CONTEXTUAL_DEP` | 0.9990±0.0009 | 0.9547±0.0165 | 3.0648 | 0.8081±0.0449 | 0.3936 | 0.7847±0.0602 | 0.2177 | 3.00 |
| `EFF_COUNT_ONLY` | 0.9990±0.0009 | 0.9547±0.0165 | 3.0648 | 0.8081±0.0449 | 0.3936 | 0.7828±0.0588 | 0.2177 | 3.00 |
| `CAPPED_KEYWORD` | 0.9990±0.0009 | 0.9547±0.0165 | 3.0648 | 0.8278±0.0495 | 0.4318 | 0.8264±0.0456 | 0.1717 | 3.00 |
| `CONTINUOUS_BOUNDED` | 0.9990±0.0009 | 0.9547±0.0165 | 3.0648 | 0.8796±0.0792 | 0.4318 | 0.8380±0.0582 | 0.2177 | 3.00 |
| `FULL_FROZEN` | 0.9990±0.0009 | 0.9547±0.0165 | 3.0648 | 0.8848±0.0874 | 0.4318 | 0.8551±0.0497 | 0.1717 | 3.00 |
| `FULL_FROZEN_REGEX_SUB` | 0.9695±0.0279 | 0.7828±0.0400 | 3.0453 | 0.8796±0.0792 | 0.4318 | 0.8533±0.0516 | 0.1717 | 3.00 |

## Paired Dataset-Level Comparisons (`N = 5`, Paired t-test, `df = 4`)

| Comparison | Metric | Mean `Δ` | SD `Δ` | 95% t-CI | `t` | `p` (two-sided) |
|---|---|---:|---:|---:|---:|---:|
| `FULL_FROZEN_minus_BASELINE_HDPS` | `pr_auc` | `+0.0593` | 0.0245 | `[+0.0288, +0.0897]` | 5.407 | `5.6661e-03` |
| `FULL_FROZEN_minus_BASELINE_HDPS` | `ndcg5` | `+0.0767` | 0.0577 | `[+0.0051, +0.1483]` | 2.975 | `4.0933e-02` |
| `FULL_FROZEN_minus_BASELINE_HDPS` | `pairwise_acc` | `+0.0705` | 0.0156 | `[+0.0511, +0.0898]` | 10.122 | `5.3618e-04` |
| `FULL_FROZEN_minus_BASELINE_HDPS` | `scope_mae` | `-0.0460` | 0.0052 | `[-0.0525, -0.0396]` | -19.842 | `3.8064e-05` |
| `FULL_FROZEN_minus_BASELINE_HDPS` | `safety_mean_rank` | `+0.0000` | 0.0000 | `[+0.0000, +0.0000]` | 0.000 | `1.0000e+00` |
| `FULL_FROZEN_minus_CAPPED_KEYWORD` | `pr_auc` | `+0.0000` | 0.0000 | `[+0.0000, +0.0000]` | 0.000 | `1.0000e+00` |
| `FULL_FROZEN_minus_CAPPED_KEYWORD` | `ndcg5` | `+0.0571` | 0.0536 | `[-0.0095, +0.1236]` | 2.381 | `7.5895e-02` |
| `FULL_FROZEN_minus_CAPPED_KEYWORD` | `pairwise_acc` | `+0.0287` | 0.0117 | `[+0.0143, +0.0432]` | 5.511 | `5.2887e-03` |
| `FULL_FROZEN_minus_CAPPED_KEYWORD` | `scope_mae` | `+0.0000` | 0.0000 | `[+0.0000, +0.0000]` | 0.000 | `1.0000e+00` |
| `FULL_FROZEN_minus_CAPPED_KEYWORD` | `safety_mean_rank` | `+0.0000` | 0.0000 | `[+0.0000, +0.0000]` | 0.000 | `1.0000e+00` |
| `EFF_COUNT_ONLY_minus_BASELINE_HDPS` | `pr_auc` | `+0.0593` | 0.0245 | `[+0.0288, +0.0897]` | 5.407 | `5.6661e-03` |
| `EFF_COUNT_ONLY_minus_BASELINE_HDPS` | `ndcg5` | `+0.0000` | 0.0000 | `[+0.0000, +0.0000]` | 0.000 | `1.0000e+00` |
| `EFF_COUNT_ONLY_minus_BASELINE_HDPS` | `pairwise_acc` | `-0.0018` | 0.0017 | `[-0.0039, +0.0002]` | -2.449 | `7.0539e-02` |
| `EFF_COUNT_ONLY_minus_BASELINE_HDPS` | `scope_mae` | `+0.0000` | 0.0000 | `[+0.0000, +0.0000]` | 0.000 | `1.0000e+00` |
| `EFF_COUNT_ONLY_minus_BASELINE_HDPS` | `safety_mean_rank` | `+0.0000` | 0.0000 | `[+0.0000, +0.0000]` | 0.000 | `1.0000e+00` |

## Preserved Negative Results & Known Weaknesses

- **Contextual collisions (`HN2`, same loc + same issue, distinct incidents):** High FPR across all estimators when metadata collides — text+metadata alone cannot separate physically distinct co-located defects.
- **Cross-lingual code-switching (`HN4`, EN–Tanglish):** Recall drops under monolingual English MiniLM embeddings; multilingual embeddings remain needed for production Tanglish.
- **Genuine wide-scope suppression (`HN6`):** `CAPPED_KEYWORD` trades off false suppression on genuine building/campus-wide incidents in exchange for lower MAE on exaggerated (`HN7`) and negated (`HN8`) claims.
- **Real-world gap:** No annotated real campus dataset exists yet; Phase 5 provides the ready-to-use anonymized dual-annotation template (`data/synthetic_5x1000/real_data_validation/`).
