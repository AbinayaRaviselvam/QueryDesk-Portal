# Final Gap-Closure Statistical Evaluation Report

> **Origin:** `SYNTHETIC_CONTROLLED_SIMULATION` (isolated from live MongoDB; zero core HDPS formula changes). Use as controlled mechanism evidence (H2/H3), never as real-world campus data.

## Experiment 1 — Sybil Multi-Account Flood Robustness (30 Seeds `3001–3030`)

Each flood uses **12–20 strictly unique attacker IDs** (`n_distinct = n_raw`) posting near-identical copy text within `0.05–0.8h` bursts.

| Method | τ vs HDPS | Flood@20 (%) [95% CI] | Mean Flood Rank | Mean Indep. Rank | Safety (%) | C/H SLA (%) |
|---|---:|---:|---:|---:|---:|---:|
| **Full HDPS** | 1.0000 | 0.00 [0.00, 0.00] | 86.73 | 42.51 | 100.0 | 100.00 |
| **Raw Count** | 0.7991 | 8.67 [6.53, 10.80] | 61.86 | 41.58 | 100.0 | 100.00 |
| **Distinct** | 0.7991 | 8.67 [6.53, 10.80] | 61.86 | 41.58 | 100.0 | 100.00 |
| **n_eff Only** | 0.9743 | 0.00 [0.00, 0.00] | 87.39 | 39.66 | 100.0 | 100.00 |
| **Prop. Only** | 0.8877 | 4.67 [2.84, 6.50] | 70.85 | 43.95 | 100.0 | 100.00 |
| **Static** | 0.8841 | 0.00 [0.00, 0.00] | 88.22 | 43.24 | 65.2 | 100.00 |
| **FCFS** | 0.3601 | 15.33 [12.35, 18.31] | 60.65 | 61.66 | 6.3 | 99.12 |
| **Earliest SLA** | 0.7565 | 4.33 [2.65, 6.01] | 78.85 | 49.36 | 27.9 | 100.00 |

### Exp 1 Paired Tests (`Flood@20`: Baseline − Full HDPS, Tie-Corrected / Exact + Holm-Bonferroni)

| Baseline | `n_nz` / `n_zero` | `W+` | Test Method | `p` | `p_holm` | Cohen's `d_z` | Rank-biserial `r` |
|---|---:|---:|---|---:|---:|---:|---:|
| Raw Count | 27 / 3 | 378 | `wilcoxon_tie_corrected_normal` | 0.0000043782 | 0.000026269 | 1.517 | 1.000 |
| Distinct | 27 / 3 | 378 | `wilcoxon_tie_corrected_normal` | 0.0000043782 | 0.000026269 | 1.517 | 1.000 |
| n_eff Only | 0 / 30 | 0 | `trivial_all_zero` | 1 | 1 | 0.000 | 0.000 |
| Prop. Only | 17 / 13 | 153 | `wilcoxon_tie_corrected_normal` | 0.00024174 | 0.00089796 | 0.952 | 1.000 |
| Static | 0 / 30 | 0 | `trivial_all_zero` | 1 | 1 | 0.000 | 0.000 |
| FCFS | 29 / 1 | 435 | `wilcoxon_tie_corrected_normal` | 0.000002259 | 0.000015813 | 1.921 | 1.000 |
| Earliest SLA | 17 / 13 | 153 | `wilcoxon_tie_corrected_normal` | 0.00022449 | 0.00089796 | 0.963 | 1.000 |

### Exp 1 Component Ablation

| Variant | τ vs Full HDPS | Flood@20 (%) | Mean Flood Rank | Mean Indep. Rank |
|---|---:|---:|---:|---:|
| **Full HDPS** | 1.0000 | 0.00 | 86.73 | 42.51 |
| **−Discount** | 0.8877 | 4.67 | 70.85 | 43.95 |
| **−Propensity** | 0.9743 | 0.00 | 87.39 | 39.66 |
| **−Confidence** | 0.9973 | 0.00 | 86.79 | 42.21 |
| **−SLA Aging** | 0.6387 | 0.00 | 93.08 | 30.40 |

## Experiment 2 — Corrected H2 Propensity Fairness (30 Seeds `4001–4030` per `ρ`)

Equal underlying severity across groups; evaluation counts follow group propensity (`Hostel Block A = 6.0`, `Mess Hall = 2.5`, `Lab Complex = 1.5`, `Hostel Block C = 1.2`).

| `ρ` | Method | High Wait (h) | Low Wait (h) | Signed Gap L−H (h) [95% CI] | Ratio L/H | Max Wait (h) | C/H SLA (%) |
|---:|---|---:|---:|---:|---:|---:|---:|
| 0.85 | **Full HDPS** | 2.79 | 2.82 | 0.03 [-0.36, 0.43] | 1.11 | 23.46 | 100.00 |
| 0.85 | **Raw Count** | 1.93 | 3.33 | 1.40 [0.94, 1.86] | 1.91 | 28.76 | 100.00 |
| 0.85 | **n_eff Only** | 2.06 | 3.22 | 1.16 [0.77, 1.54] | 1.75 | 26.20 | 100.00 |
| 0.85 | **Prop. Only** | 2.67 | 2.93 | 0.26 [-0.14, 0.66] | 1.20 | 24.74 | 100.00 |
| 0.85 | **FCFS** | 2.83 | 2.81 | -0.01 [-0.23, 0.21] | 1.01 | 9.17 | 97.72 |
| 0.95 | **Full HDPS** | 5.30 | 5.43 | 0.12 [-0.67, 0.91] | 1.10 | 38.60 | 100.00 |
| 0.95 | **Raw Count** | 3.40 | 6.52 | 3.12 [2.13, 4.10] | 2.15 | 44.97 | 100.00 |
| 0.95 | **n_eff Only** | 4.10 | 6.09 | 2.00 [1.19, 2.80] | 1.68 | 40.99 | 100.00 |
| 0.95 | **Prop. Only** | 5.11 | 5.61 | 0.50 [-0.26, 1.25] | 1.17 | 39.63 | 100.00 |
| 0.95 | **FCFS** | 5.46 | 5.31 | -0.15 [-0.48, 0.17] | 0.98 | 13.77 | 93.70 |
| 1.05 | **Full HDPS** | 9.67 | 9.68 | 0.01 [-1.35, 1.36] | 1.09 | 63.42 | 100.00 |
| 1.05 | **Raw Count** | 5.92 | 11.68 | 5.76 [4.27, 7.25] | 2.17 | 73.80 | 100.00 |
| 1.05 | **n_eff Only** | 7.78 | 10.69 | 2.91 [1.63, 4.20] | 1.55 | 66.16 | 100.00 |
| 1.05 | **Prop. Only** | 9.24 | 9.95 | 0.71 [-0.52, 1.94] | 1.16 | 63.77 | 100.00 |
| 1.05 | **FCFS** | 9.88 | 9.45 | -0.43 [-0.89, 0.03] | 0.97 | 21.51 | 83.06 |
| 1.15 | **Full HDPS** | 15.85 | 16.11 | 0.26 [-1.52, 2.03] | 1.08 | 89.72 | 100.00 |
| 1.15 | **Raw Count** | 9.24 | 19.20 | 9.96 [8.19, 11.73] | 2.37 | 102.41 | 100.00 |
| 1.15 | **n_eff Only** | 13.24 | 17.36 | 4.12 [2.28, 5.96] | 1.43 | 92.98 | 100.00 |
| 1.15 | **Prop. Only** | 15.24 | 16.36 | 1.12 [-0.67, 2.91] | 1.14 | 90.75 | 100.00 |
| 1.15 | **FCFS** | 16.36 | 15.70 | -0.67 [-1.42, 0.08] | 0.97 | 34.20 | 60.37 |

### Exp 2 Paired Tests (`|Gap|`: Raw Count − Full HDPS across `ρ`)

| `ρ` | `n_nz` / `n_zero` | `W+` | Test Method | `p` | `p_holm` | Cohen's `d_z` | Rank-biserial `r` |
|---:|---:|---:|---|---:|---:|---:|---:|
| 0.85 | 30 / 0 | 383 | `wilcoxon_tie_corrected_normal` | 0.0020339 | 0.014237 | 0.600 | 0.647 |
| 0.95 | 30 / 0 | 395 | `wilcoxon_tie_corrected_normal` | 0.00086214 | 0.0051728 | 0.697 | 0.699 |
| 1.05 | 30 / 0 | 415 | `wilcoxon_tie_corrected_normal` | 0.00018157 | 0.001271 | 0.837 | 0.785 |
| 1.15 | 30 / 0 | 446 | `wilcoxon_tie_corrected_normal` | 0.00001182 | 0.00008274 | 1.297 | 0.918 |
