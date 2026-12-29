# Final Summary — QueryDesk 5×1,000 Independent Synthetic Validation

- **Phase 1 Uniqueness:** `0` exact text overlaps across all 10 dataset pairs (`6,900` unique texts overall including challenge sets).
- **Phase 2 Challenges:** `HN1–HN8` complete (`1,100` items). See [phase2_hard_negative_results.md](phase2_hard_negative_results.md).
- **Phase 3 (`N=5` datasets):** `FULL_FROZEN` `NDCG@5 = 0.8848 ± 0.0874` vs. `BASELINE_HDPS = 0.8081 ± 0.0449`; `PR-AUC` (csv) `0.9990` vs. regex `0.9695` vs. lexical `0.9398`.
- **Phase 4 Crowd Sensitivity:** See `phase4_crowd_sensitivity.csv` and `plots/fig4_crowd_evidence_sensitivity.svg`. Under exact production AHP weights `(0.45, 0.25, 0.30)`, independent reporters (`rho=0.05`) raise a Medium complaint cleanly above a coordinated copy flood (`rho=0.85`).
- **Phase 5 Real-Data Readiness:** Anonymized dual-annotation CSV template & protocol created under `data/synthetic_5x1000/real_data_validation/`.
- **Plots:** `plots/fig1_dependency_prauc_5datasets.svg`, `fig2_hard_negative_fpr_recall.svg`, `fig3_scope_mae_tradeoff.svg`, `fig4_crowd_evidence_sensitivity.svg`.
