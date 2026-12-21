# QueryDesk Research Experiment Summary

- **Evaluation Timestamp (`as_of`):** `2026-12-21T15:07:50.607Z`
- **Reproducibility Hash (SHA-256):** `752a33eb5c9f39dffbf6b75ef82d9e7989d5bd3061ada56706eb77d7c0bd034a`
- **Source Database:** Local MongoDB `querydesk` (collections: bookings, counters, auditlogs, users, resources, duplicateclusters, complaints)
- **Complaints Evaluated:** 13 (all statuses, `include_done=true`; 7 open, 6 resolved/closed)
- **Duplicate Clusters in DB:** 13 (0 staff-confirmed / verified)
- **AuditLog Entries in DB:** 26

## Critical Data-Availability & Integrity Disclosures

> **Read carefully before citing in an IEEE paper:** This evaluation ran read-only against the actual MongoDB database currently present on this machine. No mock/fallback data was substituted and no database records were overwritten.

- **Legacy pre-HDPS complaint documents:** 0/13 lack `group`, 0/13 lack `clusterId`, 0/13 lack `safetyFlagged`, 0/13 lack `scopeImpact`, and 0/13 lack a persisted `hdps` snapshot.
- **Consequence for current run:** Because `duplicateclusters` does not yet exist in MongoDB, every complaint is evaluated as a singleton cluster (`n = 1`, `ρ̄ = 0`, `n_eff = 1`), `y_g` is `UNAVAILABLE`, `b_g` defaults to the cold-start campus fallback `ȳ = 1.0`, `i_scope` defaults to `0.25`, and `safetyFlagged` defaults to `false` (even on Critical safety-word complaints such as QD-1001 and QD-1011).
- **Dataset composition:** Complaints QD-1001–QD-1011 originate from the pre-HDPS QueryDesk seed; QD-1012 and QD-1013 were submitted through the app. No multi-annotator ground-truth impact ratings exist yet (required for H1 evaluation against expert judgment).
- **What is missing to run full H1/H2/H3 experiments:**
  1. Backfill or re-submit complaints with HDPS fields (`group`, `clusterId`, `safetyFlagged`, `scopeImpact`).
  2. Confirm/verify duplicate clusters via `/clusters` so `y_g`, `m_g`, and `b_g` are estimated from staff-verified clusters.
  3. Collect multi-report duplicate clusters (including genuine multi-witness and coordinated near-duplicate floods) for `n_eff` and `i_crowd` differentiation.
  4. Attach ethics-approved expert impact annotations (≥3 raters) for H1.

## Experiment Configuration

| Parameter | Value | Description |
|---|---|---|
| `tau_hours` | `24` | Exponential time-decay timescale τ for copy score |
| `prior_k` | `5` | Empirical-Bayes shrinkage prior strength k |
| `confidence_kc` | `2` | Evidence confidence parameter k_c |
| `d_max` | `16` | Log₂ normalization cap d_max |
| `aging_lambda` | `0.35` | SLA-relative aging weight λ |
| `sim_link_threshold` | `0.5` | Similarity threshold for duplicate linking |
| `ahp_weights` | `sev=0.45, urg=0.25, imp=0.3` | AHP criteria weights (sum = 1.0) |
| `safety_score_floor` | `0.85` | Safety override score floor (level: `Critical`) |
| `sla_hours` | `Critical=8, High=24, Medium=72, Low=120` | SLA targets |

## Methodology Audit Notes

- **`severity & urgency` (shared_lookup):** Both severity (w=0.45) and urgency (w=0.25) are derived from the same PRIORITY_SCORES lookup (Low=0.2, Medium=0.5, High=0.78, Critical=1). No separate urgency field or pairwise AHP judgment matrix is stored.
- **`scopeImpact (i_scope)` (estimated):** Estimated from keyword heuristics in utils/nlp.js estimateScopeImpact() (range [0.15, 0.70], default 0.25) rather than a human-annotated impact rating.
- **`y_g (group reporting mean)` (conditional):** Computed exclusively from DuplicateCluster documents with status='confirmed' and verified=true. Groups with m_g = 0 use the campus mean y_bar (cold start); if zero verified clusters exist campus-wide, y_bar defaults to 1.0.
- **`similarity sim(x_a, x_b)` (heuristic):** Computed via overlap coefficient on lowercased words longer than 3 characters (|A ∩ B| / min(|A|, |B|)), with exact-match fallback returning 1.0.
- **`ground_truth_impact` (unavailable):** Expert multi-annotator impact ratings required for H1 (Kendall's tau, NDCG@k) are not stored in QueryDesk complaints yet and are reported as unavailable.

## Mathematical Validation Summary

- **Complaints checked:** 13
- **Total checks executed:** 169
- **Passed:** 156
- **Warnings (missing/fallback inputs):** 13
- **Failed:** 0
- **Repeat-run hash parity:** Exact SHA-256 match verified (`752a33eb5c9f39dffbf6b75ef82d9e7989d5bd3061ada56706eb77d7c0bd034a`).
- **Cross-format parity:** JSON, CSV, and multi-sheet XLSX (Calculations & BaselineComparison) verified cell-by-cell.

## Ranked Calculation Trace Snapshot

| Rank | Ref | Category | Priority | n | ρ̄ | n_eff | b_g | n_cal | c | i | B | Aging | P(t) | Val |
|---:|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 1 | QD-1001 | Hostel | Critical | 1 | 0.000 | 1.000 | 1.000 | 1.000 | 0.333 | 0.400 | 0.850 | +13.025 | **13.8752** | WARN |
| 2 | QD-1011 | Mess | Critical | 1 | 0.000 | 1.000 | 1.000 | 1.000 | 0.333 | 0.400 | 0.850 | +7.994 | **8.8440** | WARN |
| 3 | QD-1008 | Academic | High | 1 | 0.000 | 1.000 | 1.000 | 1.000 | 0.333 | 0.150 | 0.591 | +8.425 | **9.0161** | WARN |
| 4 | QD-1006 | Infrastructure | High | 1 | 0.000 | 1.000 | 1.000 | 1.000 | 0.333 | 0.400 | 0.666 | +6.967 | **7.6327** | WARN |
| 5 | QD-1007 | Infrastructure | High | 1 | 0.000 | 1.000 | 1.000 | 1.000 | 0.333 | 0.350 | 0.651 | +2.738 | **3.3886** | WARN |
| 6 | QD-1013 | Hostel | High | 1 | 0.000 | 1.000 | 1.000 | 1.000 | 0.333 | 0.400 | 0.666 | +2.532 | **3.1983** | WARN |
| 7 | QD-1012 | Lab | High | 1 | 0.000 | 1.000 | 1.000 | 1.000 | 0.333 | 0.250 | 0.621 | +2.540 | **3.1614** | WARN |
| 8 | QD-1002 | Mess | Medium | 1 | 0.000 | 1.000 | 1.000 | 1.000 | 0.333 | 0.400 | 0.470 | +1.836 | **2.3061** | WARN |
| 9 | QD-1003 | Lab | Medium | 1 | 0.000 | 1.000 | 1.000 | 1.000 | 0.333 | 0.400 | 0.470 | +1.593 | **2.0631** | WARN |
| 10 | QD-1004 | Transport | Low | 1 | 0.000 | 1.000 | 1.000 | 1.000 | 0.333 | 0.700 | 0.350 | +1.301 | **1.6514** | WARN |
| 11 | QD-1005 | Academic | Medium | 1 | 0.000 | 1.000 | 1.000 | 1.000 | 0.333 | 0.400 | 0.470 | +1.107 | **1.5770** | WARN |
| 12 | QD-1009 | Hostel | Low | 1 | 0.000 | 1.000 | 1.000 | 1.000 | 0.333 | 0.400 | 0.260 | +1.277 | **1.5367** | WARN |
| 13 | QD-1010 | Lab | Low | 1 | 0.000 | 1.000 | 1.000 | 1.000 | 0.333 | 0.400 | 0.260 | +0.606 | **0.8659** | WARN |

## Baseline vs Proposed Rank Agreement

| Baseline / Ablation | Kendall's τ | Spearman's ρ |
|---|---:|---:|
| Raw Duplicate Count (n, b_g=1) | 1.0000 | 1.0000 |
| Distinct Requesters (n_distinct, b_g=1) | 1.0000 | 1.0000 |
| Coordination Discount Only (n_eff, b_g=1) | 1.0000 | 1.0000 |
| Propensity Calibration Only (n, b_g) | 1.0000 | 1.0000 |
| Static Priority Level | 0.9231 | 0.9780 |
| First-Come First-Served (FCFS) | 0.0513 | 0.0110 |
| Earliest SLA Deadline | 0.3333 | 0.4341 |

## Generated Files

- `research_outputs/querydesk_calculation_trace.csv`
- `research_outputs/querydesk_calculation_trace.xlsx` (5 sheets: `Calculations`, `Parameters`, `Validation`, `PairwiseCopyScores`, `Propensity`)
- `research_outputs/querydesk_calculation_trace.json`
- `research_outputs/querydesk_baseline_comparison.csv`
- `research_outputs/querydesk_baseline_comparison.xlsx` (3 sheets: `BaselineComparison`, `RankCorrelations`, `Metadata`)
- `research_outputs/querydesk_validation_report.json`
- `research_outputs/querydesk_experiment_summary.md`
