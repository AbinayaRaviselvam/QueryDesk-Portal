# Phase 2: Controlled Hard-Negative & Scope Challenge Results

> Thresholds reused strictly from `dataset_01` train split (`lex_temp = 0.3814`, `sem+loc+sub csv = 0.5528`, `regex = 0.7513`). Zero challenge-set tuning.

## Dependency Challenge Sets (`HN1–HN5`)

| Challenge Set (`n`) | Estimator | Pos / Neg | PR-AUC | FPR↓ | Recall↑ | FNR↓ | Mean Score |
|---|---|---:|---:|---:|---:|---:|---:|
| `HN1_same_loc_diff_issue` (`200`) | `lexical_temporal` | 0/200 | 1-class | 0.4650 | — | — | 0.3751 |
| `HN1_same_loc_diff_issue` (`200`) | `sem_loc_sub_csv` | 0/200 | 1-class | 0.0900 | — | — | 0.4545 |
| `HN1_same_loc_diff_issue` (`200`) | `sem_loc_sub_regex` | 0/200 | 1-class | 0.0000 | — | — | 0.4545 |
| `HN2_same_loc_same_issue_diff_inc` (`200`) | `lexical_temporal` | 0/200 | 1-class | 0.6800 | — | — | 0.4301 |
| `HN2_same_loc_same_issue_diff_inc` (`200`) | `sem_loc_sub_csv` | 0/200 | 1-class | 0.8750 | — | — | 0.6642 |
| `HN2_same_loc_same_issue_diff_inc` (`200`) | `sem_loc_sub_regex` | 0/200 | 1-class | 0.1350 | — | — | 0.6642 |
| `HN3_diff_loc_sim_wording` (`150`) | `lexical_temporal` | 0/150 | 1-class | 1.0000 | — | — | 0.7700 |
| `HN3_diff_loc_sim_wording` (`150`) | `sem_loc_sub_csv` | 0/150 | 1-class | 0.0000 | — | — | 0.0493 |
| `HN3_diff_loc_sim_wording` (`150`) | `sem_loc_sub_regex` | 0/150 | 1-class | 0.0000 | — | — | 0.2463 |
| `HN4_en_tanglish_same_inc` (`150`) | `lexical_temporal` | 150/0 | 1-class | — | 0.1933 | 0.8067 | 0.3210 |
| `HN4_en_tanglish_same_inc` (`150`) | `sem_loc_sub_csv` | 150/0 | 1-class | — | 0.2867 | 0.7133 | 0.5535 |
| `HN4_en_tanglish_same_inc` (`150`) | `sem_loc_sub_regex` | 150/0 | 1-class | — | 0.0000 | 1.0000 | 0.5535 |
| `HN5_typo_informal` (`100`) | `lexical_temporal` | 50/50 | 1.0000 | 0.0000 | 1.0000 | 0.0000 | 0.3701 |
| `HN5_typo_informal` (`100`) | `sem_loc_sub_csv` | 50/50 | 1.0000 | 0.0000 | 1.0000 | 0.0000 | 0.4545 |
| `HN5_typo_informal` (`100`) | `sem_loc_sub_regex` | 50/50 | 1.0000 | 0.0000 | 1.0000 | 0.0000 | 0.4792 |

## Scope Challenge Sets (`HN6–HN8`, Incident-Level, `n = 100` Each)

| Challenge Set (`n=100`) | Variant | MAE | Signed Err | False Inflation | False Suppression |
|---|---|---:|---:|---:|---:|
| `HN6_genuine_wide_scope` | `PROD_KEYWORD` | 0.1000 | +0.1000 | 0.5000 | 0.0000 |
| `HN6_genuine_wide_scope` | `CAPPED_KEYWORD` | 0.1750 | -0.1750 | 0.0000 | 0.7500 |
| `HN7_exaggerated_scope` | `PROD_KEYWORD` | 0.5500 | +0.5500 | 1.0000 | 0.0000 |
| `HN7_exaggerated_scope` | `CAPPED_KEYWORD` | 0.2750 | +0.2750 | 1.0000 | 0.0000 |
| `HN8_negated_scope` | `PROD_KEYWORD` | 0.5500 | +0.5500 | 1.0000 | 0.0000 |
| `HN8_negated_scope` | `CAPPED_KEYWORD` | 0.2750 | +0.2750 | 1.0000 | 0.0000 |
