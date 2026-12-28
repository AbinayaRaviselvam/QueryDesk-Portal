# Equation Consistency & Reproducibility Audit Report

**Audit Script:** [run_equation_consistency_audit.py](file:///f:/My%20Projects/QueryDesk%20Final%20-%20Copy/querydesk/querydesk-backend/experiments/run_equation_consistency_audit.py)  
**Outputs:** [final_result_provenance.csv](file:///f:/My%20Projects/QueryDesk%20Final%20-%20Copy/querydesk/querydesk-backend/experiments/results_equation_consistency_audit/final_result_provenance.csv), [corrected_results.csv](file:///f:/My%20Projects/QueryDesk%20Final%20-%20Copy/querydesk/querydesk-backend/experiments/results_equation_consistency_audit/corrected_results.csv), [verified_ieee_equations.md](file:///f:/My%20Projects/QueryDesk%20Final%20-%20Copy/querydesk/querydesk-backend/experiments/results_equation_consistency_audit/verified_ieee_equations.md)  
**Production Code Modified:** **None** (strictly read-only audit; `BASELINE_HDPS` unchanged).

---

## Resolution of All 7 Documented Inconsistencies

### Inconsistency #1 — Scope Bypass (`kw_from_text` Computed and Discarded) — **MAJOR DISCREPANCY CONFIRMED**
- **Location:** [run_scope_sla_study.py](file:///f:/My%20Projects/QueryDesk%20Final%20-%20Copy/querydesk/querydesk-backend/experiments/run_scope_sla_study.py#L64-L76).
  - Line 66 reads `raw_kw = float(sc["scope"])` (manually declared scenario scope).
  - Line 67 computes `kw_from_text = keyword_scope_prod(text, sc.get("category", "Other"))` and **never references `kw_from_text` again**.
  - Furthermore, `build_hard_negative_dataset()` ([run_hard_negative_study.py](file:///f:/My%20Projects/QueryDesk%20Final%20-%20Copy/querydesk/querydesk-backend/experiments/run_hard_negative_study.py#L440-L445)) has **no `category` field**, so `sc.get("category", "Other")` always falls back to `"Other"`.
- **Two Separate Results Identified:**
  1. **`+0.0300` scope-stuffing inflation (`PROD = +0.1350` vs. `CAPPED = +0.0300`):** **VALID.** Both `scope_robustness.csv` (`run_scope_sla_study.py:204–219`) and `run_final_ieee_audit.py:252` call `keyword_scope_prod()` directly on text (`0.30 × (0.35 − 0.25) = +0.0300` vs. `0.30 × (0.70 − 0.25) = +0.1350`).
  2. **`NDCG@5 = 0.9398` (Configs C and E):** **MUST BE CORRECTED/QUALIFIED.** It came from `declared_sc_scope` (`sc["scope"]`), NOT text-based keyword extraction.
- **Reproduced Impact Across Text Extraction Modes (Test Split, 30 Seeds, Uniform `12h` vs. Heterogeneous Age):**

| Scope Input Mode | Config A (`uNDCG@5` / `hNDCG@5`) | Config B (`uNDCG@5` / `hNDCG@5`) | Config C (`uNDCG@5` / `hNDCG@5`) | Config E (`uNDCG@5` / `hNDCG@5`) | Config E `HN09` / `HN10` Rank |
|---|---:|---:|---:|---:|---:|
| `declared_sc_scope` *(previously reported)* | `0.8091` / `0.6919` | `0.8994` / `0.7057` | `0.9398` / `0.7057` | `0.9398` / `0.7397` | `1.00` / `7.00` |
| `first_report_text` *(matches single lead report)* | **`0.7265`** / `0.6594` | **`0.7605`** / `0.6905` | **`0.8178`** / `0.7057` | **`0.8178`** / **`0.7062`** | `1.83` / `5.17` |
| `concat_cluster_text` *(all cluster reports)* | `0.8091` / `0.6285` | `0.8091` / `0.6546` | **`0.9329`** / `0.6977` | **`0.9329`** / **`0.7277`** | `1.00` / `6.00` |
| `mean_across_cluster` *(mean of per-report kw)* | `0.8091` / `0.6638` | `0.8392` / `0.6949` | **`0.9329`** / `0.7019` | **`0.9329`** / **`0.7019`** | `1.00` / `6.00` |

- **Why `first_report_text` drops sharply:** In `TEMPLATES["test"]["HN09_legit_burst"]`, several individual sentences omit keywords like `block`/`gate`/`campus`/`road` (scoring `0.25` instead of declared `0.50`), whereas every `HN10_adversarial` sentence contains trigger keywords (`0.70` vs. declared `0.65`).
- **Additional nuance:** `CAPPED_KEYWORD` still consistently beats `PROD_KEYWORD` on `uNDCG@5` and `PWAcc` in **every** text mode (`+0.0573` on `first_report_text`, `+0.1238` on `concat_cluster_text`, `+0.0937` on `mean_across_cluster`, `+0.0404` on `declared_sc_scope`), confirming the **direction** of the capping benefit even though the `0.9398` point value itself came from declared scope.
- **Dev-selection caveat:** On `dev`, `STRUCTURED_FACILITY_COUNT` (`0.9398`) beat `CAPPED_KEYWORD` (`0.9329`) under declared scope (and `0.9398` vs. `0.8208` under `first_report_text`), before collapsing to `0.8248` on `test`. Therefore, `CAPPED_KEYWORD` must not be described as the unconstrained `dev`-only argmax.

---

### Inconsistency #2 — Two Distinct Smooth-SLA Formulas — **PROVENANCE RESOLVED**
- **Location:**
  - `smooth_sla_hours()` ([run_hard_negative_study.py](file:///f:/My%20Projects/QueryDesk%20Final%20-%20Copy/querydesk/querydesk-backend/experiments/run_hard_negative_study.py#L300-L309)): logistic sigmoid transitions at `[0.30, 0.55, 0.80]`, width `0.025`.
  - `compute_aging("CONTINUOUS_BOUNDED")` ([run_scope_sla_study.py](file:///f:/My%20Projects/QueryDesk%20Final%20-%20Copy/querydesk/querydesk-backend/experiments/run_scope_sla_study.py#L104-L108)): piecewise linear `np.interp` at `[0.0, 0.20, 0.50, 0.78, 1.0]` → `[120, 120, 72, 24, 8]` + `0.70 × tanh(Δt / (2 × SLA))`.
- **Call-site verification (grep across all `experiments/*.py`):**
  - `smooth_sla_hours()` is **never imported or called** by `run_scope_sla_study.py` or `run_final_ieee_audit.py`. It appears only in legacy diagnostic plots/checks in `run_hard_negative_study.py` (L300, L855–856, L949, L956), `run_context_ranking_audit.py` (L168, L547–548, L637), and as an unused optional flag in `run_calibration_floor_study.py` (L89).
- **Exact Provenance of `HetNDCG5 = 0.7397`:** Confirmed **100% from `CONTINUOUS_BOUNDED`** (`run_final_ieee_audit.py:228–229`).
- **CRITICAL INTERACTION WITH TASK 1 (Scope Mode):**

| SLA Variant | `SLA(0.55)` (h) | Jump at `0.55` (`24h`, `ε=1e-6`) | `hNDCG@5` (`declared`) | `diff` vs `STEP` (`declared`) | `hNDCG@5` (`first_report_text`) | `diff` vs `STEP` (`first_report_text`) |
|---|---:|---:|---:|---:|---:|---:|
| `STEP_PRODUCTION` | `24.0000` | **`0.233335`** | `0.7057` | — | `0.7057` | — |
| `CONTINUOUS_LINEAR` | `63.4286` | `0.000003` | `0.7397` | `+0.0340` (`p=2.03e-7`) | `0.7062` | `+0.0005` (`27/30` ties, `p=1.0`) |
| `CONTINUOUS_BOUNDED` | `63.4286` | `0.000003` | **`0.7397`** | **`+0.0340`** (`p=2.03e-7`) | **`0.7062`** | **`+0.0005`** (`27/30` ties, `p=1.0`) |
| `LOGISTIC_SMOOTH_DIAG` *(unused)* | `48.0036` | `0.000006` | `0.7019` | `-0.0038` (`p=0.25`) | `0.7032` | `-0.0025` (`p=0.50`) |

- **Interpretation:**
  1. `CONTINUOUS_BOUNDED` **can** be frozen as a mathematically verified smooth, bounded SLA-aging candidate (eliminates the `0.2333` jump at `B = 0.55` and caps aging below `0.70`).
  2. However, `CONTINUOUS_LINEAR` and `CONTINUOUS_BOUNDED` produce **identical** `hNDCG@5` (`0.7397` / `0.7062`) on the test horizon, and the **`+0.0340` (`p_holm = 1.38e-6`) ranking gain does NOT generalize to `first_report_text`** (`+0.0005`, `27/30` exact ties, `p = 1.0`). It must be reported strictly as a continuity property + scope-dependent ranking observation, not a universal NDCG win.

---

### Inconsistency #3 — `urgency === severity` in Code
- **Location:** [hdps.js](file:///f:/My%20Projects/QueryDesk%20Final%20-%20Copy/querydesk/querydesk-backend/utils/hdps.js#L546-L548).
- **Finding:** Both `severity` and `urgency` receive `PRIORITY_SCORES[priority]`, so $w_s s + w_u u \equiv 0.70 p$. Verified identically in Python (`run_scope_sla_study.py:130–131`). Must be stated explicitly in the manuscript.

### Inconsistency #4 — Unclipped Final `agedScore`
- **Location:** [hdps.js](file:///f:/My%20Projects/QueryDesk%20Final%20-%20Copy/querydesk/querydesk-backend/utils/hdps.js#L573).
- **Finding:** Production returns `agedScore = baseScore + agingTerm` without clipping to `[0, 1]`. Verified via Node.js: High complaint at `24h` returns `1.066`; safety-flagged Low→Critical at `12h` returns `1.375`. Any `[0, 1]`-clipped columns in earlier CSVs are display diagnostics only.

### Inconsistency #5 — Regex Rule Precedence in `estimateScopeImpact()`
- **Location:** [nlp.js](file:///f:/My%20Projects/QueryDesk%20Final%20-%20Copy/querydesk/querydesk-backend/utils/nlp.js#L79-L81) and [run_scope_sla_study.py](file:///f:/My%20Projects/QueryDesk%20Final%20-%20Copy/querydesk/querydesk-backend/experiments/run_scope_sla_study.py#L51-L56).
- **Finding:** Verified by executing both JS and Python on `"Block A water leak affecting 50 students"` (`category="Hostel"`): **both return `0.40`**, because the `block|floor|...` pattern executes before `(\d{2,}) (students|people|...)`. Document verbatim in the manuscript; do not silently reorder without a new versioned experiment.

### Inconsistency #6 — Experimental Estimator Omits Temporal Decay & Uses Unavailable `subunit`
- **Location:** [run_context_ranking_audit.py](file:///f:/My%20Projects/QueryDesk%20Final%20-%20Copy/querydesk/querydesk-backend/experiments/run_context_ranking_audit.py#L71-L84), [Complaint.js](file:///f:/My%20Projects/QueryDesk%20Final%20-%20Copy/querydesk/querydesk-backend/models/Complaint.js#L81-L104).
- **Finding:**
  - `semantic_plus_location_subunit` omits `exp(-|t_a - t_b| / tau)`.
  - `lexical_only` in `run_context_ranking_audit.py:71–72` **also** omits `exp(-|t_a - t_b| / tau)`, unlike production `utils/hdps.js:301–302`.
  - `models/Complaint.js` has **no** `subunit` field; experimental `u_a` is regex-extracted from report text.

### Inconsistency #7 — Seed-Level Effective-Count Invariance & Statistical Validity (Task 4)
- **Verified Counts (`run_equation_consistency_audit.py`):**
  - `n_test_seeds = 30`
  - `unique_underlying_test_scenarios = 10` (`HN01–HN10`)
  - `unique_test_texts = 48` (5–6 sentence pool per scenario)
  - `distinct_seed_data_hashes = 30` (timestamps & historical stats vary across seeds)
  - `distinct_neff_vectors_semantic_plus_loc_sub = 1`
  - `distinct_neff_vectors_lexical_only = 1`
  - `distinct_neff_vectors_semantic_plus_temporal = 30`
  - `uniform12h` `C_minus_B` distinct paired diffs: **`1`** (`declared_sc_scope`, SD = `0.0`) vs. **`3`** (`first_report_text`, SD = `0.0427` for C / `0.0570` for B)
  - `het_age` `E_minus_C` distinct paired diffs: **`2`** (`declared_sc_scope`, `3/30` ties, `W = 0.0`, `p_raw = 2.03e-7`) vs. **`3`** (`first_report_text`, `27/30` ties, `W = 3.0`, `p_raw = 1.0`)
  - `het_age` `E_minus_A` distinct paired diffs: **`3`** (`declared_sc_scope`, `0/30` ties, `W = 0.0`, `p_raw = 1.97e-7`) vs. **`6`** (`first_report_text`, `10/30` ties, `W = 0.0`, `p_raw = 7.27e-5`)
- **Manuscript Guidance on Statistics:**
  - **Do NOT report** `p = 4.32e-8` / `p_holm = 3.02e-7` or degenerate `[x, x]` bootstrap CIs from **uniform-12h `declared_sc_scope`** comparisons — they represent 30 identical deterministic repetitions (`SD = 0.0`, `unique_diffs = 1`).
  - **Suitable with explicit caveats:** Report `first_report_text` heterogeneous-age `E_minus_A` (`mean_diff = +0.0468`, `SD = 0.0427`, `10/30` ties, `p_raw = 7.27e-5`, `r_rb = 1.0`) and `concat_cluster_text` results alongside exact `unique_scenarios = 10`, noting partial dependence across seeds sharing the same 48 sentences.
