# QueryDesk Research Dataset Adequacy & Novelty Activation Audit

**Audit Date:** `2026-12-21`  
**Live DB Evaluated:** `mongodb://127.0.0.1:27017/querydesk` (read-only audit; zero records modified)  
**Real-DB Trace Snapshot:** `research_outputs/querydesk_calculation_trace.json` (`as_of = 2026-12-21T14:27:39.593Z`, SHA-256 `a762c381d9f92a5aa3979dfea3b1499ea386676e3aed4406dae0da3a2f7a8cc5`)  
**Isolated Synthetic Benchmark:** `research_outputs/synthetic_benchmark/` (`as_of = 2026-12-21T12:00:00.000Z`, SHA-256 `b797b8cf8312e92eb7e2072b1aa402c20d02120a5fc3b29f768aade089e5bd2a`)

> **Research Integrity Notice:** Actual application records (MongoDB) and synthetic benchmark records (`research_outputs/synthetic_benchmark/`) are strictly separated. Synthetic benchmark outputs test the *mathematical mechanisms* only and must **never** be reported as real-world campus evidence.

---

## 1. Why the Current Results Show No Ranking Changes

Your exported results from the live MongoDB database showed `n = 1`, `n_distinct = 1`, `ρ̄ = 0`, `n_eff = 1`, `b_g = 1`, `n_cal = 1`, `cold_start = true`, and identical rankings against Raw Count, Distinct Requesters, `n_eff`-Only, and Propensity-Only (`τ = 1.0000`, `ρ = 1.0000`).

The root causes are **data-state causes**, not missing code:

1. **All 13 live MongoDB complaints are pre-HDPS legacy records:** None (`0/13`) contain the HDPS schema fields (`group`, `clusterId`, `safetyFlagged`, `scopeImpact`, or `hdps`). When evaluated read-only, the trace engine applies documented fallbacks (`group = "General"`, singleton `n = 1`, `safetyFlagged = false`, `i_scope = 0.25`).
2. **Zero duplicate clusters exist in MongoDB:** The `duplicateclusters` and `auditlogs` collections are empty (`0` documents each). Because `y_g` and `ȳ` are computed exclusively from staff-verified `DuplicateCluster` records (`status = "confirmed"`, `verified = true`), every group is in cold start (`m_g = 0`), `y_g = UNAVAILABLE`, and `ȳ` falls back to `1.0`.
3. **Only one unlinked text-similar pair exists across all 78 complaint pairs (`C(13,2)`):**
   - `QD-1001` (`Hostel`, `Resolved`, `user=1`): *"Water supply failure in Hostel Block C"*
   - `QD-1013` (`Hostel`, `Assigned`, `user=7`): *"No water supply in Hostel Block C"*
   - Similarity `sim = 0.9231`, time gap `Δt = 124.08h`. Even with auto-linking enabled, `assignComplaintToCluster()` only links against unresolved complaints (`status ∉ {Resolved, Closed}`), so `QD-1013` would **not** auto-link to already-resolved `QD-1001`.
4. **Because every complaint evaluates as `n = 1, ρ̄ = 0, b_g = 1`:**
   - Raw Count, Distinct Requesters, `n_eff`-Only, Propensity-Only, and Proposed HDPS all collapse to the exact same inputs `(n_input = 1, b_g_input = 1)`.
   - Differences versus `Static Priority` (`τ = 0.8974`), `Earliest SLA` (`τ = 0.5128`), and `FCFS` (`τ = 0.1795`) come solely from **AHP base scoring + SLA-relative aging**, **not** from the proposed collective-impact novelty.

### Schema & Application Support Audit

| Check | Status | Evidence from Inspection |
|---|---|---|
| Does QueryDesk support multiple reporters per issue? | **YES** | Via `DuplicateCluster` (`memberComplaintIds`, `reporterList`). Each requester retains their own private `Complaint` record (Section 6 privacy rule). |
| Is reporter identity stored correctly? | **YES** | `Complaint.user` stores numeric user IDs referencing `users`. Live DB has 4 distinct reporters across 13 complaints: `u1 Demo User` (6), `u5 Karthik Raja` (5), `u6 Abi` (1), `u7 Ananya` (1). |
| Are duplicate/correlated reports linked in the current DB? | **NO** | `duplicateclusters` has `0` documents; all `13/13` complaints have missing `clusterId`. |
| Is group reporting propensity computed from sufficient history? | **NO** | `0` confirmed/verified clusters exist (`m_g = 0` for all groups; fallback `ȳ = 1.0`). |
| Does the current DB contain mostly demo records? | **YES** | `QD-1001`–`QD-1011` are pre-HDPS seeded demo complaints; only `QD-1012` (Abi) and `QD-1013` (Ananya) are user-submitted records. |

### Additional Implementation Observations Found During Audit

1. **Floating-point rounding drift in `formula_effective_reporters` validation:** Found on the synthetic benchmark (`S2_independent_witnesses_low_propensity`): `hdps.js` computes `n_eff` from the unrounded `meanRho` (`sumRho / pairs`) and rounds `meanRho` to 4 decimals afterward (`0.0030`). Recomputing `n / (1 + (n-1) * 0.0030)` yields `5.9113` vs stored `5.9124` (`Δ = 0.00107`, slightly above `tolerance = 1e-3`). Consider either computing `n_eff` from a higher-precision `meanRho` (6 decimals) or documenting tolerance `2e-3`. *(No methodology code was altered during this audit.)*
2. **`detectGroup()` keyword precedence edge case (`QD-1004`):** *"Bus route 12 consistently late ... reaches campus about 20 minutes late"* matched `"campus"` before `"bus"`/`"route"`, assigning `"Campus Grounds"` instead of `"Transport"` and `i_scope = 0.7`. Worth reviewing before collecting real campus data.
3. **Legacy `safetyFlagged` missing on Critical hazard records:** Both `QD-1001` and `QD-1011` (*"Electric shock hazard in mess kitchen... Unsafe."*) evaluate `isSafetyFlagged() = true`, yet defaulted to `false` in the read-only run because the pre-HDPS MongoDB documents lack that stored boolean.

---

## 2. Novelty Activation Analysis (Live DB vs Isolated Synthetic Benchmark)

| Mechanism / Metric | Live MongoDB (`13` legacy records) | Synthetic Benchmark (`9` controlled clusters) | Status on Live DB |
|---|---:|---:|---|
| Multi-reporter clusters (`n > 1`) | **0 / 13** | 6 / 9 | **INACTIVE** |
| Meaningful correlation (`ρ̄ > 0`) | **0 / 13** | 3 / 9 | **INACTIVE** |
| Effective reporters discounted (`n_eff ≠ n`) | **0 / 13** | 3 / 9 | **INACTIVE** |
| Non-default reporting propensity (`b_g ≠ 1`) | **0 / 13** | 9 / 9 | **INACTIVE** |
| Non-cold-start groups (`m_g > 0`) | **0 / 13** | 7 / 9 *(2 intentional cold-start)* | **INACTIVE** |
| Calibrated reporters (`n_cal > 1`) | **0 / 13** | 3 / 9 | **INACTIVE** |
| Non-default crowd impact (`i_crowd > 0`) | **0 / 13** | 3 / 9 | **INACTIVE** |
| Non-default evidence confidence (`c ≠ 0.3333`) | **0 / 13** | 6 / 9 | **INACTIVE** |
| Safety override active (`safetyFlagged = true`) | **0 / 13** | 1 / 9 | **INACTIVE** *(legacy field missing)* |
| Collective impact changed base score vs Raw Count | **0 / 13** | 6 / 9 | **INACTIVE** |
| Rank changed vs Raw Count | **0 / 13** (`τ = 1.0000`) | 2 / 9 (`τ = 0.9444`, `ρ = 0.9833`) | **INACTIVE** |
| Rank changed vs Distinct Requesters | **0 / 13** (`τ = 1.0000`) | 0 / 9 (`τ = 1.0000`) | **INACTIVE** |
| Rank changed vs `n_eff`-Only | **0 / 13** (`τ = 1.0000`) | 0 / 9 (`τ = 1.0000`) | **INACTIVE** |
| Rank changed vs Propensity-Only | **0 / 13** (`τ = 1.0000`) | 0 / 9 (`τ = 1.0000`) | **INACTIVE** |
| Rank changed vs Static Priority | 4 / 13 (`τ = 0.8974`) | 0 / 9 (`τ = 1.0000`) | Active *(SLA aging only)* |
| Rank changed vs Earliest SLA Deadline | 9 / 13 (`τ = 0.5128`) | 4 / 9 (`τ = 0.6667`) | Active *(AHP + aging)* |
| Rank changed vs FCFS | 11 / 13 (`τ = 0.1795`) | 8 / 9 (`τ = 0.1667`) | Active *(priority + aging)* |

---

## 3. Isolated Synthetic Benchmark Design & Results (Mechanism Verification Only)

Generated by `querydesk-backend/scripts/generate-synthetic-benchmark.js` and evaluated via the **exact existing** `utils/hdps.js` and `utils/validation.js` functions. **Zero database writes were performed.**

### Documented Generation Parameters
- **Fixed evaluation timestamp:** `as_of = 2026-12-21T12:00:00.000Z`
- **Historical verified propensity profiles (`31` verified problems, `101` verified reports, campus mean `ȳ = 3.2581`, prior `k = 5`):**
  - `Hostel Block A` (high propensity): `m_g = 12, y_g = 6.0` → `b_g = 5.1936`
  - `Mess Hall` (medium propensity): `m_g = 8, y_g = 2.0` → `b_g = 2.4839`
  - `Lab Complex` (low propensity): `m_g = 6, y_g = 1.1667` → `b_g = 2.1173`
  - `Hostel Block C` (low propensity): `m_g = 5, y_g = 1.2` → `b_g = 2.2290`
  - `Library` & `Campus Grounds` (cold-start test): `m_g = 0, y_g = null` → `b_g = 3.2581`

### Controlled Scenarios Evaluated

| Rank | Raw Rank (Δ) | Scenario | n / dist | ρ̄ | n_eff | b_g | n_cal | i_crowd | c | i | B | Aging | P(t) | Safety |
|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 1 | 1 (0) | `S6_safety_override_low_confidence` | 1 / 1 | 0.000 | 1.000 | 3.258 | 1.000 | 0.000 | 0.333 | 0.350 | 0.850 | +0.022 | **0.8719** | YES |
| 2 | 2 (0) | `S2_independent_witnesses_low_propensity` | 6 / 6 | 0.003 | 5.912 | 2.229 | 2.653 | 0.352 | 0.747 | 0.595 | 0.724 | +0.583 | **1.3077** | no |
| 3 | 3 (0) | `S5_low_propensity_sla_breached` | 3 / 3 | 0.000 | 3.000 | 2.117 | 1.417 | 0.126 | 0.600 | 0.445 | 0.680 | +0.525 | **1.2046** | no |
| 4 | 4 (0) | `S8_single_sla_breached_medium` | 1 / 1 | 0.000 | 1.000 | 2.484 | 1.000 | 0.000 | 0.333 | 0.250 | 0.425 | +0.525 | **0.9500** | no |
| 5 | 5 (0) | `S4_cold_start_approaching_sla` | 4 / 4 | 0.000 | 4.000 | 3.258 | 1.228 | 0.074 | 0.667 | 0.430 | 0.479 | +0.316 | **0.7949** | no |
| 6 | 6 (0) | `S3_correlated_reports_normal_propensity` | 5 / 5 | 0.318 | 2.202 | 2.484 | 1.000 | 0.000 | 0.524 | 0.350 | 0.455 | +0.068 | **0.5231** | no |
| 7 | 8 (**+1**) | `S9_fresh_genuine_medium_boundary_probe` | 2 / 2 | 0.000 | 2.000 | 2.117 | 1.000 | 0.000 | 0.500 | 0.300 | 0.440 | +0.005 | **0.4449** | no |
| 8 | 7 (**−1**) | `S1_coordinated_flood_high_propensity` | 12 / 3 | 0.993 | 1.007 | 5.194 | 1.000 | 0.000 | 0.335 | 0.200 | 0.200 | +0.088 | **0.2875** | no |
| 9 | 9 (0) | `S7_high_propensity_single_low_fresh` | 1 / 1 | 0.000 | 1.000 | 5.194 | 1.000 | 0.000 | 0.333 | 0.150 | 0.185 | +0.018 | **0.2025** | no |

**Key mechanism observations (simulation only):**
- **Coordination flood suppression (H3):** `S1` dropped from `n = 12` to `n_eff = 1.0066` (`91.6%` copy discount at `ρ̄ = 0.9928`), reducing base score `B` from `0.3845` (raw) to `0.2000` (proposed) and demoting it below the genuine fresh `Medium` complaint `S9` (`#7 → #8`).
- **Safety floor protection:** `S6` remained ranked `#1` despite having only `n = 1` (`c = 0.3333`) in a cold-start group (`Campus Grounds`).
- **Cold-start handling:** `S4` (`Library`) and `S6` (`Campus Grounds`) cleanly triggered `data_completeness` warnings and fell back to `ȳ = 3.2581`.

### Synthetic Benchmark Output Files
- `research_outputs/synthetic_benchmark/SYNTHETIC_benchmark_input.json`
- `research_outputs/synthetic_benchmark/SYNTHETIC_calculation_trace.json`
- `research_outputs/synthetic_benchmark/SYNTHETIC_calculation_trace.csv`
- `research_outputs/synthetic_benchmark/SYNTHETIC_calculation_trace.xlsx` (ZIP & XML verified)
- `research_outputs/synthetic_benchmark/SYNTHETIC_baseline_comparison.csv`
- `research_outputs/synthetic_benchmark/SYNTHETIC_baseline_comparison.xlsx` (ZIP & XML verified)

---

## 4. What Additional Data Is Needed & Recommended Experimental Design

To produce statistically valid IEEE results for **H1, H2, and H3**:

1. **Real campus complaint dataset (for H1 accuracy):**
   - Obtain ethics approval and informed consent.
   - Collect complaints with full timestamps, requester IDs (anonymized for analysis), group/area labels, and text.
   - Have **≥3 independent annotators** label true impact severity and true duplicate cluster membership (report inter-annotator agreement, e.g., Fleiss' κ / Krippendorff's α).
   - Ensure a realistic mix of singleton complaints, genuine multi-reporter outages, and repeat/near-duplicate reports across ≥5 campus groups.
2. **Staff-verified historical cluster baseline (for `y_g`, `m_g`, `b_g`):**
   - Split chronologically: use an initial warm-up window (e.g., first 30–50% of verified clusters, targeting `m_g ≥ 10` per major group) to estimate `y_g` and `ȳ`, and evaluate on the held-out queue window to avoid data leakage.
3. **Controlled discrete-event queue replay (for H2 fairness & H3 robustness):**
   - Run a large seeded Monte Carlo simulation (e.g., 30–50 random seeds × 500–2,000 arrivals per seed) varying group reporting propensities (e.g., `1×`, `3×`, `6×`), copy-flood intensity (`5%–30%` of arrivals, burst widths `0.1h–6h`), and parameter sweeps (`τ ∈ {6, 12, 24, 48}h`, `k ∈ {1, 5, 10}`, `k_c ∈ {1, 2, 5}`, `d_max ∈ {8, 16, 32}`).
   - Measure: **H1:** Kendall's τ, NDCG@k, false-link rate; **H2:** waiting-time disparity across groups, SLA compliance for Critical/High, max wait; **H3:** share of flood complaints in top-k, rank of genuine high-impact issues.
4. **Public 311 validation dataset (optional external check):**
   - Use public municipal 311 data (e.g., NYC 311) to test group reporting-propensity estimation against independent ground truth (verify available fields first).

---

## 5. What Can and Cannot Legitimately Be Reported in the IEEE Paper Today

### ✅ Can Legitimately Be Reported Right Now
- **System architecture & implementation verification:** QueryDesk implements the full propensity-calibrated collective-impact pipeline (`s_ab`, `n_eff`, `b_g`, `n_cal`, `c`, `i_crowd`, `i`, AHP base score `B`, safety override, SLA-relative aging `P(t)`), privacy-preserving cluster separation, human-oversight audit logs, and automatic invariant validation.
- **Deterministic numerical verification:** Independent hand-verified test cases (`test/research.test.js`) and 28/28 passing backend unit checks confirm formula correctness, tamper detection, and JSON/CSV/XLSX export parity.
- **Controlled mechanism proof (labeled explicitly as synthetic):** The 9-scenario isolated benchmark demonstrates that each proposed component *activates as designed* — including coordinated flood suppression (`S1` dropped `12 → 1.007` effective reporters and fell below `S9`), cold-start fallback, and safety-floor preservation.
- **Transparent negative/boundary audit findings:** Reporting the pre-HDPS DB state, the `0.00107` rounding drift on `S2`, and the `QD-1004` keyword-precedence edge case strengthens methodological credibility.

### ❌ Cannot Legitimately Be Claimed Yet
- Do **not** claim real-world accuracy improvements (**H1**), fairness/disparity reductions (**H2**), or flood-robustness metrics (**H3**) on the current 13-record MongoDB database.
- Do **not** present the 9-scenario synthetic benchmark results as real-world QueryDesk user data or as statistically significant empirical proof.
- Do **not** report `τ = 1.0000` on the live DB as evidence that HDPS preserves rankings — it simply reflects that collective-impact and propensity inputs are inactive (`0/13`) on legacy pre-HDPS records.
