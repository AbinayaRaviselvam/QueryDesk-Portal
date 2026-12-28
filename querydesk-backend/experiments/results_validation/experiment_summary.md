# QueryDesk HDPS Validation & Paraphrased Coordination Robustness Summary

- **Git commit:** `4ac697e50759c814209c67327ec2e51641aeb4a7`
- **Seed split:** Dev=10, Val=10, Unseen Test=30
- **Embedding model:** `sentence-transformers/all-MiniLM-L6-v2` (offline cached)
- **Dev-tuned parameters:** thresholds={'lexical': 0.15, 'semantic': 0.275, 'hybrid': 0.175}, RB-GRAHC `alpha=0.5`, `lambda=1.5`

## Phase 1 Audit Summary
- Distinct seed hashes: `30/30`
- Wilcoxon `W` mismatches vs `scipy.stats.wilcoxon`: `0`
- Skewed Student-t CI anomaly detected: `2` (fixed using paired bootstrap 95% CI)

## Dependency Detection (Unseen Test Split, n=30 Seeds)

| Estimator | Dev Thresh | Precision | Recall | F1 | FPR Indep | FPR Similar (G02) | FNR Paraphrase (G04) |
|---|---:|---:|---:|---:|---:|---:|---:|
| lexical | 0.15 | 0.916 | 0.5662 | 0.6998 | 0.0602 | 0.5119 | 0.9697 |
| semantic | 0.275 | 0.9516 | 0.9032 | 0.9267 | 0.0512 | 0.3381 | 0.0 |
| hybrid | 0.175 | 0.9338 | 0.936 | 0.9349 | 0.0728 | 0.4548 | 0.0 |

## Six-Model + Reference Ranking Comparison (Unseen Test Split, n=30 Seeds)

| Model | NDCG@5 | NDCG@10 | Recall@3 | Recall@5 | Coord Infl. | Indep Ret. | Contam Clean P(t) |
|---|---:|---:|---:|---:|---:|---:|---:|
| M_BASE_LEX | 0.8105 ± 0.0 | 0.9345 | 0.5 | 0.6667 | 0.0142 | 0.7143 | 0.5133 |
| M_BASE_SEM | 0.818 ± 0.0 | 0.935 | 0.5 | 0.6667 | 0.0 | 0.801 | 0.5133 |
| M_BASE_HYB | 0.818 ± 0.0 | 0.935 | 0.5 | 0.6667 | 0.0 | 0.7689 | 0.5133 |
| M_RBG_LEX | 0.8105 ± 0.0 | 0.9514 | 0.5 | 0.6667 | 0.0223 | 0.7856 | 0.5361 |
| M_RBG_SEM | 1.0 ± 0.0 | 0.9894 | 0.5 | 0.8333 | 0.0 | 0.8173 | 0.5265 |
| M_RBG_HYB | 0.9995 ± 0.0029 | 0.9966 | 0.5 | 0.8333 | 0.0 | 0.7898 | 0.5308 |
| REF_RAHC_HYB | 1.0 ± 0.0 | 0.9978 | 0.5 | 0.8333 | 0.0 | 0.86 | 0.5816 |
| REF_NEFF_HYB | 1.0 ± 0.0 | 0.9987 | 0.5 | 0.8333 | 0.0207 | 1.0 | 0.7217 |

## Component Ablation (Unseen Test Split)

| Component Effect | Δ NDCG@5 | Δ Coord Inflation |
|---|---:|---:|
| Semantic vs Lexical (under BASELINE) | +0.007569 | -0.014179 |
| Hybrid vs Lexical (under BASELINE) | +0.007569 | -0.014179 |
| RB-GRAHC vs BASELINE (under Lexical) | +0.000000 | +0.008083 |
| RB-GRAHC vs BASELINE (under Hybrid) | +0.181432 | +0.000000 |
