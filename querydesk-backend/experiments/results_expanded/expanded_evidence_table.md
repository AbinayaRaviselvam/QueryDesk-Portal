# Expanded Synthetic Evaluation Evidence Table (1,000 Complaints / 200 Incidents)

> **Scope & Integrity Notice:** All figures below come from **expanded synthetic evaluation** (`is_synthetic = True`, seed `42`), **not** real-world user validation. Production `BASELINE_HDPS` and frozen equations were not modified. Historical propensity `b_g` (`k = 5`, `y_bar = 5.1786`) and dependency F1 thresholds were fitted **strictly on `train` (140 incidents)** and evaluated once on held-out **`test` (30 incidents, 131 complaints)**. Scope uses **text-based `keyword_scope_prod()` only** — never `ground_truth_scope`.

## 1. Pairwise Dependency Estimation (Held-Out Test: 30 Incidents, 8,515 Pairs)

| Estimator | Train-Opt Thr | PR-AUC | Precision | Recall | F1 | FPR | FNR | `n_eff` MAE vs Distinct Reporters |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `lexical_temporal` | 0.1765 | 0.8513 | 0.8793 | 0.5169 | 0.6511 | 0.0026 | 0.4831 | 1.9544 |
| `semantic_only` | 0.6005 | 0.5207 | 0.9275 | 0.2162 | 0.3507 | 0.0006 | 0.7838 | 2.7374 |
| `semantic_plus_location` | 0.5203 | 0.9030 | 0.9792 | 0.3176 | 0.4796 | 0.0002 | 0.6824 | 2.7374 |
| `semantic_plus_location_subunit` | 0.1802 | 0.9900 | 0.9043 | 0.9899 | 0.9452 | 0.0038 | 0.0101 | 2.7374 |
| `sem+loc+sub` *(regex-only subunit, diag)* | 0.1802 | 0.9062 | 0.6372 | 0.9730 | 0.7701 | 0.0200 | 0.0270 | — |

- **Structured vs. regex subunit note:** `semantic_plus_location_subunit` with the structured CSV `subunit` field achieves `PR-AUC = 0.9900` vs. `0.9062` using regex-only extraction (confirming the value of adding an optional structured `subunit` field in future deployments).

## 2. Priority Ranking & Safety Comparison — Held-Out Test (`first_report_text`)

| Configuration | NDCG@5 (95% Inc. Boot CI) | Recall@5 | Pairwise Acc (95% CI) | Floor % | Safety Mean Rank (Δ vs Base) | Exag. Scope Infl. | Negated Scope Err | Wide-Scope Suppress |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `BASELINE_HDPS` | 0.4518 `[0.087, 0.815]` | 0.2500 | 0.5894 `[0.358, 0.793]` | 100.0% | 5.00 (`[0, 0]`) | +0.1650 | +0.5000 | 0.89 |
| `SEMANTIC_ONLY` | 0.4518 `[0.094, 0.825]` | 0.2500 | 0.5894 `[0.365, 0.793]` | 100.0% | 5.00 (`[0, 0]`) | +0.1650 | +0.5000 | 0.89 |
| `SEMANTIC_PLUS_LOCATION` | 0.4518 `[0.067, 0.824]` | 0.2500 | 0.5894 `[0.389, 0.793]` | 100.0% | 5.00 (`[0, 0]`) | +0.1650 | +0.5000 | 0.89 |
| `SEMANTIC_PLUS_LOC_SUBUNIT` | 0.4518 `[0.080, 0.831]` | 0.2500 | 0.5894 `[0.387, 0.798]` | 100.0% | 5.00 (`[0, 0]`) | +0.1650 | +0.5000 | 0.89 |
| `EFF_COUNT_ONLY` | 0.4518 `[0.083, 0.824]` | 0.2500 | 0.5932 `[0.359, 0.800]` | 13.3% | 5.00 (`[0, 0]`) | +0.1650 | +0.5000 | 0.89 |
| `CAPPED_KEYWORD` | 0.6941 `[0.357, 0.925]` | 0.5000 | 0.6844 `[0.482, 0.851]` | 13.3% | 3.50 (`[0, -3]`) | +0.0600 | +0.1500 | 1.00 |
| `CONTINUOUS_BOUNDED` | 0.8588 `[0.577, 1.000]` | 0.6250 | 0.6958 `[0.444, 0.899]` | 13.3% | 2.50 (`[0, -5]`) | +0.1650 | +0.5000 | 0.89 |
| `FULL_FROZEN_CANDIDATE` | 0.8588 `[0.587, 1.000]` | 0.6250 | 0.7224 `[0.480, 0.906]` | 13.3% | 2.50 (`[0, -5]`) | +0.0600 | +0.1500 | 1.00 |

## 3. Sensitivity Check — `concat_cluster_text` Scope Extraction

| Configuration | NDCG@5 | Recall@5 | Pairwise Acc | Exag. Scope Infl. | Negated Scope Err | Wide-Scope Suppress |
|---|---:|---:|---:|---:|---:|---:|
| `BASELINE_HDPS` | 0.4518 | 0.2500 | 0.6122 | +0.1650 | +0.5000 | 0.78 |
| `EFF_COUNT_ONLY` | 0.4518 | 0.2500 | 0.6160 | +0.1650 | +0.5000 | 0.78 |
| `CAPPED_KEYWORD` | 0.6941 | 0.5000 | 0.6844 | +0.0600 | +0.1500 | 1.00 |
| `CONTINUOUS_BOUNDED` | 0.8588 | 0.6250 | 0.7110 | +0.1650 | +0.5000 | 0.78 |
| `FULL_FROZEN_CANDIDATE` | 0.8588 | 0.6250 | 0.7262 | +0.0600 | +0.1500 | 1.00 |

## 4. SLA Aging Continuity & Elapsed-Time Stability

| Configuration | Jump at `B=0.55` (`24h`) | Max Observed Aging | Asymptotic Bound | τ (`+24h` vs `0h`) | τ (`+72h` vs `0h`) | Rank Changes (`+72h`) |
|---|---:|---:|---:|---:|---:|---:|
| `BASELINE_HDPS` | 0.233335 | 21.7812 | `unbounded` | 0.9540 | 0.8759 | 21 |
| `EFF_COUNT_ONLY` | 0.233335 | 21.7812 | `unbounded` | 0.9540 | 0.8759 | 21 |
| `CAPPED_KEYWORD` | 0.233335 | 21.7812 | `unbounded` | 0.9678 | 0.9034 | 18 |
| `CONTINUOUS_BOUNDED` | 0.000003 | 0.7000 | `0.7` | 0.9540 | 0.8253 | 14 |
| `FULL_FROZEN_CANDIDATE` | 0.000003 | 0.7000 | `0.7` | 0.9632 | 0.8621 | 18 |

## 5. Robustness Accounting & Comparison Against Fixed 10-Scenario Study

- **Dataset counts:** `1,000` complaints, `200` incidents (`140` train / `30` val / `30` test), `16` scenario families (`14` hard + `2` standard), `1,000` unique descriptions, `30` snapshot seeds (NOT 30 independent datasets!).
- **Snapshot-offset NDCG@5 (`mean ± SD`, 30 seeds, `first_report_text`):** `BASELINE_HDPS = 0.4465 ± 0.0161`, `EFF_COUNT_ONLY = 0.4465 ± 0.0161`, `CAPPED_KEYWORD = 0.6864 ± 0.0646`, `FULL_FROZEN_CANDIDATE = 0.8588 ± 0.0000`.
- **Unique `n_eff` vectors across 30 seeds:** `1` (timeless `semantic_plus_location_subunit`).
- **Full vs. Baseline snapshot mean diff:** `+0.4123` (`2` unique diffs); **Full vs. Capped:** `+0.1724` (`4` unique diffs).

### Comparison vs. Previous Fixed 10-Scenario Study (`first_report_text`, text-based scope)

| Metric | Prior Fixed 10-Scenario (`HN01–HN10`) | Expanded 200-Incident (`test`: 30 inc, 131 comp) |
|---|---:|---:|
| Unique complaints / incidents | `48` texts / `10` test scenarios | `1,000` unique texts / `200` incidents (`30` held-out test) |
| `sem+loc+sub` PR-AUC / F1 / FPR | `0.7539` / `0.7184` / `0.3333` | `0.9900` / `0.9452` / `0.0038` |
| `BASELINE_HDPS` floor activation % | `95.33%` | `100.00%` |
| `BASELINE_HDPS` → `FULL_FROZEN` `NDCG@5` | `0.7265` → `0.8178` | `0.4518` → `0.8588` |
| `BASELINE_HDPS` → `FULL_FROZEN` `Pairwise Acc` | `0.6624` → `0.7914` | `0.5894` → `0.7224` |
| `CAPPED_KEYWORD` exag. scope base inflation | `+0.1350` → `+0.0300` | `+0.1650` → `+0.0600` |

> **Honest Limitation:** No claim of fairness improvement, underreporting correction, universal superiority, or real-world deployment accuracy is made from these synthetic experiments. Negation sensitivity (`negated_scope`) highlights a real limitation of regex-based keyword scope extraction that remains open for future NLP work.

## 6. Critical Diagnostic Disclosures (Why Specific Numbers Behave This Way)

1. **Multi-week backlog aging dominance (`0.4518` → `0.8588`):** Complaints span **28 days (`672h`)**. Unbounded `STEP_PRODUCTION` accumulates up to **`21.7812`** aging score on older tickets, drowning out severity (`0.85`) and pushing one of the two safety-risk Critical incidents from **rank #2/#3 down to rank #8** (`mean = 5.00`). `CONTINUOUS_BOUNDED` caps aging strictly at `0.7000`, restoring safety ranks to **`[2, 3]`** (`mean = 2.50`) and lifting `NDCG@5` to **`0.8588`**.
2. **Structured subunit uniqueness (`PR-AUC = 0.9900` vs. `0.9062`):** In the held-out `test` split, **29 of 30 `(location, subunit)` pairs are unique**. That makes structured CSV `subunit` unusually discriminative on this synthetic split; the **regex-only** diagnostic (`PR-AUC = 0.9062`, `F1 = 0.7701`, `FPR = 0.0200`) better reflects current production behavior without a dedicated `subunit` schema column.
3. **Negation & wide-scope suppression trade-offs:** Naive regex `keyword_scope_prod()` fires `0.70` on negated phrases like `"not the entire building"` (`error = +0.5000`); `CAPPED_KEYWORD` cuts that error to `+0.1500` (not zero). Conversely, genuine wide-impact incidents (`ground_truth_scope >= 0.55`) lacking exact trigger keywords face high false suppression (`0.89` `PROD`, `1.00` `CAPPED`).
4. **Incident-level bootstrap CI width & `n_eff` floor note:** Because `test` contains `30` incidents (`2` safety-risk Critical), incident-level bootstrap 95% CIs are wide (`[0.587, 1.000]` for `FULL_FROZEN_CANDIDATE`), and `13.3%` floor activation under `EFF_COUNT_ONLY` corresponds strictly to singleton incidents (`n_cal = n_eff = 1.0`).
5. **Production safety-flag discrepancy:** Using production `isSafetyFlagged(lead_text, lead_severity)` evaluates `lead_severity == "Critical"` plus regex keywords; `2` of the `3` `ground_truth_priority == "Critical"` test incidents had `safety_risk = True` (`ranks [2, 8] → [2, 3]`).
