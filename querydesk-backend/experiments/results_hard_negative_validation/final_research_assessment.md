# Template-Disjoint Hard-Negative Validation Assessment

## Phase 1: Prior Study Leakage Audit
- Prior `run_validation_study.py` shared a single `TEXT_BANK` across dev/val/test (**template leakage confirmed**).
- New hard-negative study: **0 exact overlap**, **0 template-family overlap**, max cross-split cosine = `0.662`.

## Dependency Detection (Template-Disjoint TEST, n=30 Seeds)
| Estimator | Thresh | Prec | Rec | F1 | PR-AUC | FPR | FNR | n_eff MAE | HN02 FPR | HN04 FNR | HN05 FNR | HN09 FPR |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| lexical | 0.1 | 0.272 | 0.3821 | 0.3178 | 0.2817 | 0.5591 | 0.6179 | 2.4212 | 1.0 | 0.9556 | 0.8 | 0.3333 |
| semantic | 0.1 | 0.3685 | 0.9797 | 0.5356 | 0.3243 | 0.9178 | 0.0203 | 2.4375 | 1.0 | 0.0556 | 0.0 | 1.0 |
| hybrid | 0.1 | 0.3693 | 0.9415 | 0.5305 | 0.3035 | 0.8791 | 0.0585 | 2.4311 | 1.0 | 0.16 | 0.0 | 1.0 |
| context_aware | 0.225 | 0.608 | 0.6431 | 0.625 | 0.6975 | 0.2267 | 0.3569 | 1.8928 | 0.2244 | 0.72 | 0.1633 | 0.6 |

## Ranking Evaluation (Template-Disjoint TEST, n=30 Seeds)
| Model | NDCG@3 | NDCG@5 | NDCG@10 | Rec@3 | Rec@5 | Prec@5 | MRR |
|---|---:|---:|---:|---:|---:|---:|---:|
| BASE_LEX | 1.0 | 0.8091 | 0.9553 | 0.6 | 0.6 | 0.6 | 1.0 |
| BASE_SEM | 1.0 | 0.8091 | 0.9553 | 0.6 | 0.6 | 0.6 | 1.0 |
| BASE_HYB | 1.0 | 0.8091 | 0.9553 | 0.6 | 0.6 | 0.6 | 1.0 |
| BASE_CTX | 1.0 | 0.8091 | 0.9553 | 0.6 | 0.6 | 0.6 | 1.0 |
| RBG_LEX | 1.0 | 0.8091 | 0.9553 | 0.6 | 0.6 | 0.6 | 1.0 |
| RBG_SEM | 1.0 | 0.8091 | 0.9553 | 0.6 | 0.6 | 0.6 | 1.0 |
| RBG_HYB | 1.0 | 0.8091 | 0.9553 | 0.6 | 0.6 | 0.6 | 1.0 |
| RBG_CTX | 1.0 | 0.8091 | 0.9553 | 0.6 | 0.6 | 0.6 | 1.0 |
| REF_ORACLE | 1.0 | 0.8844 | 0.9656 | 0.6 | 0.76 | 0.76 | 1.0 |
