# Controlled Robustness Dataset Validation Report

> **Isolation & Seed:** Seed `20261229`. Saved strictly under `querydesk-backend/data/synthetic_controlled/` — zero overlap with `data/synthetic/`, MongoDB, or production code. Zero existing files in `results_controlled/` were overwritten.

## 1. Exact Counts, Class Balance & Split Strategy

| Challenge Set | Total Units | Train / Test Split | Class Balance | Duplicate Texts | Template Disjoint? |
|---|---:|---|---|---:|---|
| Dependency Pairs (10 families × 100) | `1,000` pairs (`2,000` texts) | `600` train / `400` test | `400` pos (`40%`) / `600` neg (`60%`) (`test`: `160` pos / `240` neg) | `0` | ✅ YES (disjoint LOC/SUB/ISSUE/OPENER/PARAPHRASE pools) |
| Scope Incidents (8 families × 50) | `400` incidents | `240` train / `160` test *(all 400 scored; zero tuning)* | `50` per family (`200` `n_eff=1.0`, `200` `n_eff>=2.2`) | `0` | ✅ YES |
| SLA Backlogs (5 horizons × 40) | `200` independent incidents | Evaluated directly across `24/72/168/336/672h` | Per horizon: `10` Crit (`7` safety, `4` singletons), `10` High, `10` Med, `10` Low (`5` multi) | `0` | ✅ Independent draws per horizon |

## 2. Explicit Metric Definitions

- **Dependency:** `PR-AUC`, `Precision`, `Recall`, `F1`, `FPR`, `FNR` on held-out `test` (`400` pairs) using thresholds tuned strictly on `train` (`600` pairs). Single-class families report exact `FPR` (neg) or `Recall`/`FNR` (pos); natural 2-class contrast subsets report full `PR-AUC`/`F1`.
- **Scope:** `MAE = mean(|pred − gt_scope|)`, `Signed Error = mean(pred − gt_scope)`, `False Inflation = frac(pred > gt_scope + 0.10)`, `False Suppression = frac(pred < gt_scope − 0.10)`.
- **SLA:** `NDCG@5`, `Recall@5`, `Pairwise Acc`, `Safety Mean/Worst Rank`, `Max Aging Increment (agingTerm)`, `Threshold Jump at B = 0.55 (ε = 1e-6)`.
- **Uncertainty:** Paired incident/pair-level bootstrap 95% CIs (`3,000–4,000` resamples). Zero repeated-seed claims treated as independent datasets.
