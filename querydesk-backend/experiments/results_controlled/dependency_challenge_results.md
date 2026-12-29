# Controlled Dependency Challenge Results (1,000 Pairs; Test = 400 Pairs)

> Thresholds tuned strictly on `train` (`600` template-disjoint pairs). Test evaluates `400` held-out pairs (`160` pos / `240` neg) across all 10 families.

## 1. Overall Held-Out Test Performance (400 Pairs)

| Estimator | Train Thr | PR-AUC | Precision | Recall | F1 | FPR | FNR | Δ PR-AUC vs Lex (95% CI) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `lexical_temporal` | 0.0734 | 0.3748 | 0.4385 | 0.9812 | 0.6062 | 0.8375 | 0.0187 | — (ref) |
| `semantic_only` | 0.4184 | 0.3642 | 0.4477 | 0.7750 | 0.5675 | 0.6375 | 0.2250 | `-0.0107` `[-0.0491, +0.0175]` |
| `semantic_plus_location` | 0.4184 | 0.6245 | 0.6294 | 0.7750 | 0.6947 | 0.3042 | 0.2250 | `+0.2496` `[+0.1898, +0.3038]` |
| `semantic_plus_location_subunit` | 0.4327 | 0.8835 | 0.7852 | 0.7312 | 0.7573 | 0.1333 | 0.2687 | `+0.5086` `[+0.4447, +0.5603]` |
| `sem_loc_sub_regex_only` | 0.4436 | 0.7660 | 0.8034 | 0.5875 | 0.6787 | 0.0958 | 0.4125 | `+0.3911` `[+0.3221, +0.4566]` |

## 2. Natural Two-Class Hard Contrast Subsets (Test)

| Contrast | Estimator | PR-AUC | F1 | FPR | Recall |
|---|---|---:|---:|---:|---:|
| `D01_vs_D10_same_loc_sub_shortcut` | `lexical_temporal` | 0.3186 | 0.6555 | 1.0000 | 0.9750 |
| `D01_vs_D10_same_loc_sub_shortcut` | `semantic_only` | 0.4435 | 0.5455 | 0.8000 | 0.6750 |
| `D01_vs_D10_same_loc_sub_shortcut` | `semantic_plus_location` | 0.4435 | 0.5455 | 0.8000 | 0.6750 |
| `D01_vs_D10_same_loc_sub_shortcut` | `semantic_plus_location_subunit` | 0.4435 | 0.5000 | 0.8000 | 0.6000 |
| `D01_vs_D10_same_loc_sub_shortcut` | `sem_loc_sub_regex_only` | 0.4985 | 0.2623 | 0.3250 | 0.2000 |
| `D05_vs_D06_paraphrase_vs_simword` | `lexical_temporal` | 0.3131 | 0.6555 | 1.0000 | 0.9750 |
| `D05_vs_D06_paraphrase_vs_simword` | `semantic_only` | 0.3131 | 0.5965 | 1.0000 | 0.8500 |
| `D05_vs_D06_paraphrase_vs_simword` | `semantic_plus_location` | 1.0000 | 0.9189 | 0.0000 | 0.8500 |
| `D05_vs_D06_paraphrase_vs_simword` | `semantic_plus_location_subunit` | 1.0000 | 0.8889 | 0.0000 | 0.8000 |
| `D05_vs_D06_paraphrase_vs_simword` | `sem_loc_sub_regex_only` | 0.9359 | 0.7879 | 0.0000 | 0.6500 |
| `D07_vs_D08_en_tanglish` | `lexical_temporal` | 0.9954 | 0.9750 | 0.0250 | 0.9750 |
| `D07_vs_D08_en_tanglish` | `semantic_only` | 1.0000 | 0.7302 | 0.0000 | 0.5750 |
| `D07_vs_D08_en_tanglish` | `semantic_plus_location` | 1.0000 | 0.7302 | 0.0000 | 0.5750 |
| `D07_vs_D08_en_tanglish` | `semantic_plus_location_subunit` | 1.0000 | 0.6885 | 0.0000 | 0.5250 |
| `D07_vs_D08_en_tanglish` | `sem_loc_sub_regex_only` | 1.0000 | 0.6667 | 0.0000 | 0.5000 |

## 3. Per-Family Breakdown (40 Test Pairs per Family — FPR on Neg, Recall/FNR on Pos)

| Family (Class) | `lex_temp` | `sem_only` | `sem+loc` | `sem+loc+sub (csv)` | `sem+loc+sub (regex)` |
|---|---:|---:|---:|---:|---:|
| `D01_same_loc_sub_issue_diff_inc` (NEG, FPR↓) | 1.000 | 0.800 | 0.800 | 0.800 | 0.325 |
| `D02_same_loc_sub_diff_issue` (NEG, FPR↓) | 1.000 | 0.025 | 0.025 | 0.000 | 0.000 |
| `D03_same_loc_diff_sub_same_issue` (NEG, FPR↓) | 1.000 | 1.000 | 1.000 | 0.000 | 0.250 |
| `D04_diff_loc_same_issue` (NEG, FPR↓) | 1.000 | 1.000 | 0.000 | 0.000 | 0.000 |
| `D05_same_inc_diff_wording` (POS, Rec↑) | 0.975 | 0.850 | 0.850 | 0.800 | 0.650 |
| `D06_diff_inc_sim_wording` (NEG, FPR↓) | 1.000 | 1.000 | 0.000 | 0.000 | 0.000 |
| `D07_en_tanglish_same_inc` (POS, Rec↑) | 0.975 | 0.575 | 0.575 | 0.525 | 0.500 |
| `D08_en_tanglish_diff_inc` (NEG, FPR↓) | 0.025 | 0.000 | 0.000 | 0.000 | 0.000 |
| `D09_repeated_same_reporter` (POS, Rec↑) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| `D10_indep_diff_reporters` (POS, Rec↑) | 0.975 | 0.675 | 0.675 | 0.600 | 0.200 |
