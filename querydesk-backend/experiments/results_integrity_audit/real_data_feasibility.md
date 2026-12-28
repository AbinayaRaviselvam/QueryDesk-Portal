# Real-Data Feasibility Assessment — QueryDesk (Anonymized Snapshot)

- **Source:** Read-only local export `research_outputs/post_migration_live/querydesk_calculation_trace.csv` (NO connection to production MongoDB).
- **Snapshot size:** **13 complaints**, **8 groups**, **13 singleton pending clusters**, **0 staff-verified clusters**, **0 multi-reporter clusters** (`max n_distinct = 1`).
- **Date range:** `2026-11-27` to `2026-12-14` (~17 days).
- **Structured subunit field:** Absent in `models/Complaint.js`.

| Evaluation Task | Supported Now? | Required Labels | Available Now | Current Limitations & Leakage Risks |
|---|---|---|---|---|
| 1. Qualitative case studies | **YES (limited)** | Anonymized text + scores | 13 traces | Suitable only for illustrative walkthroughs (e.g., safety override, SLA aging), not statistical claims. |
| 2. Pairwise dependency evaluation | **NO** | Dual-annotated `SAME_INCIDENT` / `DIFFERENT_INCIDENT` pairs across all 8 strata | 0 human labels | Zero multi-reporter clusters; must annotate real multi-week data before tuning/evaluating. |
| 3. Cluster-level effective-count evaluation | **NO** | Multi-report clusters with ground-truth independent reporter counts | 0 clusters with `n > 1` | Every existing cluster is a singleton (`n = 1`), so `n_eff == n == 1` trivially. |
| 4. Historical calibration evaluation | **NO** | Chronologically separated verified historical clusters (`m_g > 0`) per group | 0 verified clusters | All groups are cold-start (`m_g = 0`, `y_g = UNAVAILABLE`); risk of future leakage unless strict chronological splits are used. |
| 5. End-to-end ranking evaluation | **NO** | Independently adjudicated incident severity/relevance labels + multi-report queues | 0 independent labels | Existing scores match deterministic priority + aging; tuning thresholds on the same complaints causes severe leakage. |

## Recommended Collection & Splitting Protocol
1. Add an optional structured `subunit/room` field (hashed or generalized in research exports) before claiming subunit context works on real complaints.
2. Collect complaints across at least one full academic term with dual-annotator incident verification (see `annotation_guidelines.md`).
3. Split strictly by **chronological window** (earlier period = historical calibration & threshold tuning; later period = locked unseen evaluation) and **never** tune and evaluate on overlapping incidents.
4. No fixed universal sample-size guarantee is claimed because required `n` depends on real-world coordination prevalence, effect size, class imbalance, and inter-annotator agreement (`κ`).
