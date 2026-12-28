# Real-World Annotation & Evaluation Protocol (QueryDesk)

## 1. Annotation Labels (Tri-State)
- `SAME_INCIDENT` — Same physical event/defect at the same location/subunit within a plausible time window.
- `DIFFERENT_INCIDENT` — Distinct events, locations, or subunits (even if sharing identical boilerplate wording).
- `INSUFFICIENT_EVIDENCE` — Redacted fields do not support a defensible decision (**never force binary labels**).

## 2. Privacy & Pseudonymization
- Complaint IDs, facility IDs, and annotator IDs must be salted hashes/pseudonyms (`CMP_*`, `ANN_*`).
- Strip names, emails, phone numbers, registration numbers, and exact residential room numbers before export.
- Record `coarse_timestamp_diff` (`<2h`, `2h-24h`, `1-3d`, `3-7d`, `>7d`) and `same_reporter_authorized` (`YES`/`NO`/`UNKNOWN_NOT_EXPORTED`).

## 3. Separate Evaluation Protocols (Phases 7)
1. **Pairwise dependency classification:** Requires dual-annotated tri-state labels; split **by incident ID** so complaints from the same incident never appear in both train/tune and test sets. Report `INSUFFICIENT_EVIDENCE` frequency separately and exclude it from binary F1/PR-AUC.
2. **Cluster-level effective-count estimation:** Requires verified multi-report clusters with ground-truth independent reporter counts (`n_indep`); evaluate MAE/RMSE strictly on unseen chronological windows.
3. **Historical reporting-intensity analysis:** Requires at least one full academic term of verified multi-report incidents across groups; compute `y_g`/`y_g*` strictly from earlier chronological windows.
4. **End-to-end complaint ranking:** Requires independently adjudicated severity/relevance labels (never derived from HDPS scores) on unseen chronological queues.
