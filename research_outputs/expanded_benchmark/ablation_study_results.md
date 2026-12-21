# Ablation Study & Parameter Sensitivity Report (30-Seed Synthetic Benchmark)

> **Origin:** `SYNTHETIC_CONTROLLED_SIMULATION` (zero real-world claims).

## Component Ablations

| Variant | τ vs Full HDPS | Flood@20 (%) | Mean Flood Rank | Mean Indep. Rank | C/H SLA (%) | Wait Disparity (h) | Max Wait (h) |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Full HDPS** | 1.0000 | 0.00 | 92.94 | 41.07 | 100.00 | 0.82 | 16.93 |
| **−Discount** | 0.9126 | 2.17 | 78.73 | 41.51 | 100.00 | 0.96 | 19.86 |
| **−Propensity** | 0.9798 | 0.00 | 93.39 | 39.05 | 100.00 | 0.81 | 16.82 |
| **−Confidence** | 0.9978 | 0.00 | 93.00 | 40.87 | 100.00 | 0.82 | 16.93 |
| **−SLA Aging** | 0.6605 | 0.00 | 101.87 | 30.83 | 100.00 | 0.93 | 23.07 |

Removing the **coordination discount** (`n_eff → n`) had the largest flood-robustness penalty (`Flood@20` rose from `0.00%` to `2.17%`, and mean flood rank moved up `14.2` positions from `92.94` to `78.73`).

## Sensitivity Sweep Summary

| Parameter | Value | τ vs Default | Flood@20 (%) | Mean Flood Rank | Mean Indep. Rank |
|---|---:|---:|---:|---:|---:|
| `tau_hours` | 6 | 0.9963 | 0.00 | 93.03 | 40.72 |
| `tau_hours` | 12 | 0.9983 | 0.00 | 92.99 | 40.90 |
| `tau_hours` | 24 | 1.0000 | 0.00 | 92.94 | 41.07 |
| `tau_hours` | 48 | 0.9992 | 0.00 | 92.93 | 41.15 |
| `prior_k` | 1 | 0.9985 | 0.00 | 92.98 | 40.93 |
| `prior_k` | 5 | 1.0000 | 0.00 | 92.94 | 41.07 |
| `prior_k` | 10 | 0.9995 | 0.00 | 92.93 | 41.12 |
| `confidence_kc` | 1 | 0.9992 | 0.00 | 92.97 | 41.00 |
| `confidence_kc` | 2 | 1.0000 | 0.00 | 92.94 | 41.07 |
| `confidence_kc` | 5 | 0.9986 | 0.00 | 92.92 | 41.20 |
| `d_max` | 8 | 0.9983 | 0.00 | 93.00 | 40.91 |
| `d_max` | 16 | 1.0000 | 0.00 | 92.94 | 41.07 |
| `d_max` | 32 | 0.9993 | 0.00 | 92.93 | 41.14 |
