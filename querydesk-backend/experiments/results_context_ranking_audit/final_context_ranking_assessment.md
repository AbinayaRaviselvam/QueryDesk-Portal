# Context-Aware Estimator & Ranking Decomposition Audit

- **Dependency prevalence (test):** `0.3534` (random-ranking PR-AUC baseline)
- **Oracle rank-gap flipped pairs (seed 20280201):** `20`

## Phase 2: 10-Estimator Component Ablation (Template-Disjoint TEST, n=30)
| Estimator | Dev t | Edge? | Prec | Rec | F1 | PR-AUC | FPR | FNR | MAE | HN02 FPR | HN06 FPR | HN07 FPR | HN09 FPR |
|---|---:|:---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| lexical_only | 0.01 | YES | 0.2969 | 0.4634 | 0.3619 | 0.2823 | 0.6 | 0.5366 | 2.5205 | 1.0 | 1.0 | 1.0 | 0.3333 |
| semantic_only | 0.32 | no | 0.3814 | 0.9024 | 0.5362 | 0.2972 | 0.8 | 0.0976 | 2.6088 | 1.0 | 1.0 | 1.0 | 0.5333 |
| hybrid_text_only | 0.22 | no | 0.3861 | 0.9512 | 0.5493 | 0.2929 | 0.8267 | 0.0488 | 2.5967 | 1.0 | 1.0 | 1.0 | 0.6 |
| semantic_plus_temporal | 0.07 | no | 0.3636 | 0.9984 | 0.5331 | 0.3243 | 0.9551 | 0.0016 | 2.4375 | 1.0 | 1.0 | 1.0 | 1.0 |
| semantic_plus_location | 0.32 | no | 0.5139 | 0.9024 | 0.6549 | 0.5404 | 0.4667 | 0.0976 | 2.2818 | 0.0 | 1.0 | 0.0 | 0.5333 |
| semantic_plus_subunit | 0.32 | no | 0.4253 | 0.9024 | 0.5781 | 0.3445 | 0.6667 | 0.0976 | 2.4234 | 1.0 | 0.0 | 1.0 | 0.5333 |
| semantic_plus_location_subunit | 0.32 | no | 0.5968 | 0.9024 | 0.7184 | 0.7539 | 0.3333 | 0.0976 | 2.0963 | 0.0 | 0.0 | 0.0 | 0.5333 |
| existing_context_aware | 0.22 | no | 0.6064 | 0.6789 | 0.6406 | 0.6975 | 0.2409 | 0.3211 | 1.8928 | 0.2689 | 0.0 | 0.0 | 0.6 |
| context_no_reporter_rep | 0.22 | no | 0.6064 | 0.6789 | 0.6406 | 0.6975 | 0.2409 | 0.3211 | 1.8928 | 0.2689 | 0.0 | 0.0 | 0.6 |
| context_with_reporter_rep | 0.22 | no | 0.6064 | 0.6789 | 0.6406 | 0.6975 | 0.2409 | 0.3211 | 1.8722 | 0.2689 | 0.0 | 0.0 | 0.6 |
