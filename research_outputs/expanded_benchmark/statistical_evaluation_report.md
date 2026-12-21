# Statistical Evaluation Report — Expanded Synthetic Benchmark (30 Seeds)

> **Origin:** `SYNTHETIC_CONTROLLED_SIMULATION` (seeds `1001–1030`, Mulberry32 PRNG, `120` arrivals/trial + `60` verified warm-up problems/trial, `168h` horizon). These results test mathematical mechanisms only and are **not** real-world campus evidence.

## Summary Across 8 Methods (Mean, 95% CI where shown)

| Method | τ vs HDPS | Flood@20 (%) [95% CI] | Mean Flood Rank | Mean Indep. Rank | Safety Top-Tier (%) | C/H SLA (%) | Wait Disparity (h) | Max Wait (h) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **Full HDPS** | 1.0000 | 0.00 [0.00, 0.00] | 92.94 | 41.07 | 100.0 | 100.00 | 0.82 | 16.93 |
| **Raw Count** | 0.8250 | 4.50 [2.29, 6.71] | 69.52 | 39.52 | 100.0 | 100.00 | 0.95 | 20.26 |
| **Distinct** | 0.9152 | 0.00 [0.00, 0.00] | 91.47 | 36.79 | 100.0 | 100.00 | 0.90 | 19.58 |
| **n_eff Only** | 0.9798 | 0.00 [0.00, 0.00] | 93.39 | 39.05 | 100.0 | 100.00 | 0.81 | 16.82 |
| **Prop. Only** | 0.9126 | 2.17 [0.90, 3.43] | 78.73 | 41.51 | 100.0 | 100.00 | 0.96 | 19.86 |
| **Static** | 0.8859 | 0.00 [0.00, 0.00] | 93.79 | 41.69 | 50.8 | 100.00 | 0.74 | 15.75 |
| **FCFS** | 0.3439 | 10.83 [8.53, 13.14] | 61.43 | 60.62 | 2.0 | 99.07 | 0.45 | 7.11 |
| **Earliest SLA** | 0.7540 | 0.67 [0.02, 1.31] | 83.03 | 47.37 | 20.2 | 100.00 | 0.74 | 15.75 |

## Paired Wilcoxon Signed-Rank Tests (Full HDPS vs Baselines, Holm-Bonferroni Adjusted)

| Baseline | Flood@20 `p_holm` | Cohen's `d` | Flood Rank `p` | Wait Disp. `p_holm` | Disp. `d` |
|---|---:|---:|---:|---:|---:|
| Raw Count | 0.0019267 | 0.760 | 0.0000018277 | 1 | 0.168 |
| Distinct | 1 | 0.000 | 0.0000080767 | 1 | 0.156 |
| n_eff Only | 1 | 0.000 | 0.0000018277 | 1 | -0.071 |
| Prop. Only | 0.029608 | 0.638 | 0.0000018277 | 1 | 0.171 |
| Static | 1 | 0.000 | 0.00096278 | 1 | -0.237 |
| FCFS | 0.000028053 | 1.756 | 0.0000018277 | 0.29207 | -0.421 |
| Earliest SLA | 0.4014 | 0.386 | 0.0000018277 | 1 | -0.237 |

## Honest Interpretation of Statistical Tests

- **Coordinated flood suppression (H3):** Full HDPS achieved `0.00%` flood share in the top-20 (mean flood rank `92.94/120`), significantly lower than **Raw Count** (`4.50%`, `p_holm = 0.0019`, `d = 0.760`), **Propensity Only** (`2.17%`, `p_holm = 0.0296`, `d = 0.638`), and **FCFS** (`10.83%`, `p_holm = 2.81e-5`, `d = 1.756`).
- **Safety override preservation:** Full HDPS kept `100.0%` of safety-critical hazards in the top tier, compared with `50.8%` (Static Priority), `20.2%` (Earliest SLA), and `2.0%` (FCFS).
- **Wait-time disparity (H2):** Under the current single-team service cadence (`1.15h/ticket`, `100%` C/H SLA compliance for priority policies), differences in absolute group wait-time disparity between Full HDPS (`0.82h`) and Raw Count (`0.95h`) were **not statistically significant** after Holm-Bonferroni correction (`p_holm = 1.0`, `d = 0.168`). A higher-congestion queue regime is required to evaluate H2 disparity effects.
- **Distinct Requesters & `n_eff` Only:** On this flood profile (3 repeating attackers), Distinct Requesters also scored `0.00%` Flood@20 (`mean flood rank 91.47` vs `92.94`), confirming why adversarial Sybil/copy tests with **many unique accounts** are needed in future H3 runs.
