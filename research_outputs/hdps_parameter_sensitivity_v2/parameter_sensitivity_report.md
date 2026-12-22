# HDPS Parameter Sensitivity Experiment Report (`hdps_parameter_sensitivity_v2`)

> **Origin:** `SYNTHETIC_CONTROLLED_SIMULATION` (30 paired seeds `5001–5030`, Mulberry32 PRNG, `120` arrivals/trial, `60` verified warm-up problems/trial, `168h` horizon, `serviceTime = 1.47h`, `ρ = 1.05`). Zero live MongoDB records accessed; zero production formulas or defaults modified.

## 1. Objective & Default Production Configuration

One-factor-at-a-time (OFAT) full-queue replay sensitivity analysis around the exact production defaults from `querydesk-backend/utils/constants.js`:

- `tau_hours = 24` (grid: `6, 12, 24, 48`)
- `prior_k = 5` (grid: `1, 3, 5, 10`)
- `confidence_kc = 2` (grid: `1, 2, 5`)
- `d_max = 16` (grid: `8, 16, 32`)
- `aging_lambda = 0.35` (grid: `0.15, 0.25, 0.35, 0.50`)

Total unique configurations: **14** (1 default + 13 OFAT variations). Total full-queue replays: **420**.

## 2. Paraphrased Flood Similarity Finding (Key Limitation)

- **Copy flood (Scenario A, 0–0.8h):** mean `ρ̄ = 0.9887`, mean `n_eff = 1.0106`
- **Delayed copy flood (Scenario C, 16–48h):** mean `ρ̄ = 0.6126`, mean `n_eff = 1.5579`
- **Paraphrased flood (Scenario B, synonym wording):** mean `ρ̄ = 0.0075`, mean `n_eff = 11.7807`

> Production overlap similarity (utils/nlp.js similarity()) relies on exact >3-character word overlap and does NOT detect semantic paraphrases. Paraphrased floods therefore receive near-zero copy correlation and minimal effective-reporter discounting — an honest limitation of the lexical similarity layer.

## 3. Summary Table Across All Parameter Settings (Mean over 30 Seeds)

| Param | Value | τ vs Def | Flood@20 (%) | Copy Rk | Para. Rk | Del. Rk | Indep. Rk | Gap L−H (h) | Ratio (means) | Max Wait (h) | C/H SLA (%) | Safety (%) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `tau_hours` | 6 | 0.9928 | 1.33 | 84.84 | 67.08 | 81.24 | 39.75 | -1.34 | 0.87 | 63.24 | 100.00 | 100.0 |
| `tau_hours` | 12 | 0.9981 | 1.33 | 84.64 | 66.85 | 82.33 | 39.86 | -1.12 | 0.89 | 62.55 | 100.00 | 100.0 |
| `tau_hours` | 24* | 1.0000 | 1.33 | 84.58 | 66.79 | 82.52 | 39.97 | -1.00 | 0.90 | 62.64 | 100.00 | 100.0 |
| `tau_hours` | 48 | 0.9994 | 1.33 | 84.55 | 66.78 | 82.50 | 40.04 | -0.98 | 0.90 | 62.64 | 100.00 | 100.0 |
| `prior_k` | 1 | 0.9944 | 1.83 | 84.70 | 65.48 | 82.59 | 40.00 | -1.10 | 0.89 | 62.47 | 100.00 | 100.0 |
| `prior_k` | 3 | 0.9981 | 1.67 | 84.62 | 66.35 | 82.54 | 39.99 | -1.03 | 0.90 | 62.62 | 100.00 | 100.0 |
| `prior_k` | 5* | 1.0000 | 1.33 | 84.58 | 66.79 | 82.52 | 39.97 | -1.00 | 0.90 | 62.64 | 100.00 | 100.0 |
| `prior_k` | 10 | 0.9955 | 0.67 | 84.48 | 68.36 | 82.41 | 39.90 | -0.87 | 0.91 | 62.73 | 100.00 | 100.0 |
| `confidence_kc` | 1 | 0.9942 | 2.17 | 84.72 | 64.95 | 82.64 | 40.07 | -1.04 | 0.90 | 62.92 | 100.00 | 100.0 |
| `confidence_kc` | 2* | 1.0000 | 1.33 | 84.58 | 66.79 | 82.52 | 39.97 | -1.00 | 0.90 | 62.64 | 100.00 | 100.0 |
| `confidence_kc` | 5 | 0.9854 | 0.17 | 84.09 | 72.57 | 82.05 | 39.58 | -0.93 | 0.91 | 61.66 | 100.00 | 100.0 |
| `d_max` | 8 | 0.9799 | 4.67 | 85.14 | 59.13 | 83.05 | 40.62 | -1.03 | 0.90 | 63.53 | 100.00 | 100.0 |
| `d_max` | 16* | 1.0000 | 1.33 | 84.58 | 66.79 | 82.52 | 39.97 | -1.00 | 0.90 | 62.64 | 100.00 | 100.0 |
| `d_max` | 32 | 0.9847 | 0.17 | 84.07 | 73.02 | 82.01 | 39.51 | -0.94 | 0.91 | 61.61 | 100.00 | 100.0 |
| `aging_lambda` | 0.15 | 0.9054 | 1.00 | 86.98 | 67.39 | 85.14 | 35.89 | -1.08 | 0.89 | 68.09 | 100.00 | 100.0 |
| `aging_lambda` | 0.25 | 0.9602 | 1.17 | 85.58 | 67.06 | 83.53 | 38.30 | -0.99 | 0.90 | 64.85 | 100.00 | 100.0 |
| `aging_lambda` | 0.35* | 1.0000 | 1.33 | 84.58 | 66.79 | 82.52 | 39.97 | -1.00 | 0.90 | 62.64 | 100.00 | 100.0 |
| `aging_lambda` | 0.5 | 0.9615 | 1.50 | 83.31 | 66.74 | 81.46 | 41.81 | -0.97 | 0.90 | 58.30 | 100.00 | 100.0 |

## 4. Notable Paired Statistical Tests vs Default (Holm-Bonferroni Adjusted)

| Factor | Value | Metric | `n_nz / n_zero` | `p_method` | `p_holm` | Cohen's `d_z` | Sig. (α=0.05) |
|---|---:|---|---:|---|---:|---:|---|
| `tau_hours` | 6 | `mean_delayed_flood_rank` | 29 / 1 | `wilcoxon_tie_corrected_normal` | 8.084e-6 | -2.015 | YES |
| `tau_hours` | 12 | `mean_delayed_flood_rank` | 24 / 6 | `wilcoxon_tie_corrected_normal` | 2.132e-4 | -0.930 | YES |
| `tau_hours` | 48 | `mean_delayed_flood_rank` | 10 / 20 | `exact_sign_flip_permutation` | 2.344e-2 | -0.440 | YES |
| `tau_hours` | 6 | `mean_indep_rank` | 27 / 3 | `wilcoxon_tie_corrected_normal` | 3.643e-4 | -0.721 | YES |
| `tau_hours` | 12 | `mean_indep_rank` | 21 / 9 | `wilcoxon_tie_corrected_normal` | 3.643e-4 | -0.569 | YES |
| `tau_hours` | 48 | `mean_indep_rank` | 22 / 8 | `wilcoxon_tie_corrected_normal` | 1.264e-4 | 1.177 | YES |
| `tau_hours` | 6 | `signed_gap_low_minus_high_h` | 27 / 3 | `wilcoxon_tie_corrected_normal` | 1.418e-3 | -0.685 | YES |
| `tau_hours` | 12 | `signed_gap_low_minus_high_h` | 18 / 12 | `wilcoxon_tie_corrected_normal` | 3.430e-3 | -0.428 | YES |
| `tau_hours` | 48 | `signed_gap_low_minus_high_h` | 8 / 22 | `exact_sign_flip_permutation` | 7.031e-2 | 0.310 | no |
| `tau_hours` | 6 | `max_wait_h` | 11 / 19 | `exact_sign_flip_permutation` | 1.904e-1 | 0.346 | no |
| `tau_hours` | 12 | `max_wait_h` | 4 / 26 | `exact_sign_flip_permutation` | 1.000e+0 | -0.132 | no |
| `tau_hours` | 48 | `max_wait_h` | 0 / 30 | `trivial_all_zero` | 1.000e+0 | 0.000 | no |
| `prior_k` | 1 | `mean_delayed_flood_rank` | 20 / 10 | `wilcoxon_tie_corrected_normal` | 1.085e-1 | 0.385 | no |
| `prior_k` | 3 | `mean_delayed_flood_rank` | 10 / 20 | `exact_sign_flip_permutation` | 1.085e-1 | 0.372 | no |
| `prior_k` | 10 | `mean_delayed_flood_rank` | 21 / 9 | `wilcoxon_tie_corrected_normal` | 6.181e-3 | -0.676 | YES |
| `prior_k` | 1 | `mean_indep_rank` | 25 / 5 | `wilcoxon_tie_corrected_normal` | 9.123e-1 | 0.117 | no |
| `prior_k` | 3 | `mean_indep_rank` | 19 / 11 | `wilcoxon_tie_corrected_normal` | 9.123e-1 | 0.194 | no |
| `prior_k` | 10 | `mean_indep_rank` | 21 / 9 | `wilcoxon_tie_corrected_normal` | 3.180e-1 | -0.381 | no |
| `prior_k` | 1 | `signed_gap_low_minus_high_h` | 21 / 9 | `wilcoxon_tie_corrected_normal` | 5.226e-4 | -0.785 | YES |
| `prior_k` | 3 | `signed_gap_low_minus_high_h` | 9 / 21 | `exact_sign_flip_permutation` | 7.813e-3 | -0.495 | YES |
| `prior_k` | 10 | `signed_gap_low_minus_high_h` | 12 / 18 | `exact_sign_flip_permutation` | 9.766e-4 | 0.327 | YES |
| `prior_k` | 1 | `max_wait_h` | 3 / 27 | `exact_sign_flip_permutation` | 7.500e-1 | -0.282 | no |
| `prior_k` | 3 | `max_wait_h` | 1 / 29 | `exact_sign_flip_permutation` | 1.000e+0 | -0.183 | no |
| `prior_k` | 10 | `max_wait_h` | 3 / 27 | `exact_sign_flip_permutation` | 7.500e-1 | 0.281 | no |
| `confidence_kc` | 1 | `mean_delayed_flood_rank` | 16 / 14 | `wilcoxon_tie_corrected_normal` | 4.783e-4 | 0.706 | YES |
| `confidence_kc` | 5 | `mean_delayed_flood_rank` | 30 / 0 | `wilcoxon_tie_corrected_normal` | 3.637e-6 | -1.719 | YES |
| `confidence_kc` | 1 | `mean_indep_rank` | 24 / 6 | `wilcoxon_tie_corrected_normal` | 2.190e-1 | 0.295 | no |
| `confidence_kc` | 5 | `mean_indep_rank` | 27 / 3 | `wilcoxon_tie_corrected_normal` | 1.187e-5 | -1.153 | YES |
| `confidence_kc` | 1 | `signed_gap_low_minus_high_h` | 14 / 16 | `exact_sign_flip_permutation` | 1.333e-1 | -0.335 | no |
| `confidence_kc` | 5 | `signed_gap_low_minus_high_h` | 21 / 9 | `wilcoxon_tie_corrected_normal` | 1.333e-1 | 0.336 | no |
| `confidence_kc` | 1 | `max_wait_h` | 2 / 28 | `exact_sign_flip_permutation` | 5.000e-1 | 0.202 | no |
| `confidence_kc` | 5 | `max_wait_h` | 6 / 24 | `exact_sign_flip_permutation` | 6.250e-2 | -0.366 | no |
| `d_max` | 8 | `mean_delayed_flood_rank` | 28 / 2 | `wilcoxon_tie_corrected_normal` | 5.335e-6 | 1.204 | YES |
| `d_max` | 32 | `mean_delayed_flood_rank` | 29 / 1 | `wilcoxon_tie_corrected_normal` | 5.335e-6 | -1.741 | YES |
| `d_max` | 8 | `mean_indep_rank` | 29 / 1 | `wilcoxon_tie_corrected_normal` | 5.407e-6 | 1.304 | YES |
| `d_max` | 32 | `mean_indep_rank` | 29 / 1 | `wilcoxon_tie_corrected_normal` | 5.407e-6 | -1.351 | YES |
| `d_max` | 8 | `signed_gap_low_minus_high_h` | 22 / 8 | `wilcoxon_tie_corrected_normal` | 9.224e-1 | -0.068 | no |
| `d_max` | 32 | `signed_gap_low_minus_high_h` | 21 / 9 | `wilcoxon_tie_corrected_normal` | 2.887e-1 | 0.295 | no |
| `d_max` | 8 | `max_wait_h` | 7 / 23 | `exact_sign_flip_permutation` | 3.125e-2 | 0.300 | YES |
| `d_max` | 32 | `max_wait_h` | 6 / 24 | `exact_sign_flip_permutation` | 3.125e-2 | -0.363 | YES |
| `aging_lambda` | 0.15 | `mean_delayed_flood_rank` | 30 / 0 | `wilcoxon_tie_corrected_normal` | 2.662e-5 | 1.039 | YES |
| `aging_lambda` | 0.25 | `mean_delayed_flood_rank` | 30 / 0 | `wilcoxon_tie_corrected_normal` | 1.011e-4 | 0.961 | YES |
| `aging_lambda` | 0.5 | `mean_delayed_flood_rank` | 29 / 1 | `wilcoxon_tie_corrected_normal` | 2.662e-5 | -1.192 | YES |
| `aging_lambda` | 0.15 | `mean_indep_rank` | 30 / 0 | `wilcoxon_tie_corrected_normal` | 5.476e-6 | -2.336 | YES |
| `aging_lambda` | 0.25 | `mean_indep_rank` | 30 / 0 | `wilcoxon_tie_corrected_normal` | 5.476e-6 | -2.540 | YES |
| `aging_lambda` | 0.5 | `mean_indep_rank` | 30 / 0 | `wilcoxon_tie_corrected_normal` | 5.476e-6 | 2.183 | YES |
| `aging_lambda` | 0.15 | `signed_gap_low_minus_high_h` | 29 / 1 | `wilcoxon_tie_corrected_normal` | 1.000e+0 | -0.075 | no |
| `aging_lambda` | 0.25 | `signed_gap_low_minus_high_h` | 26 / 4 | `wilcoxon_tie_corrected_normal` | 1.000e+0 | 0.008 | no |
| `aging_lambda` | 0.5 | `signed_gap_low_minus_high_h` | 29 / 1 | `wilcoxon_tie_corrected_normal` | 1.000e+0 | 0.053 | no |
| `aging_lambda` | 0.15 | `max_wait_h` | 20 / 10 | `wilcoxon_tie_corrected_normal` | 2.828e-4 | 0.785 | YES |
| `aging_lambda` | 0.25 | `max_wait_h` | 13 / 17 | `exact_sign_flip_permutation` | 2.828e-4 | 0.589 | YES |
| `aging_lambda` | 0.5 | `max_wait_h` | 20 / 10 | `wilcoxon_tie_corrected_normal` | 2.828e-4 | -0.949 | YES |

## 5. Figures

- `parameter_sensitivity_figures/fig1_tau_sensitivity.svg`
- `parameter_sensitivity_figures/fig2_k_sensitivity.svg`
- `parameter_sensitivity_figures/fig3_kc_dmax_sensitivity.svg`
- `parameter_sensitivity_figures/fig4_lambda_sensitivity.svg`
- `parameter_sensitivity_figures/fig5_paraphrase_vs_copy_limitation.svg`
