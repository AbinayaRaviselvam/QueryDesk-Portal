# Research Methodology Correction Addendum (`hdps_parameter_sensitivity_v2`)

**Addendum Date:** `2026-12-22`  
**Status:** Non-destructive documentation correction.  
**Experiment Preserved Unchanged:** All original outputs under `research_outputs/hdps_parameter_sensitivity_v2/`, the runner script (`querydesk-backend/scripts/run-parameter-sensitivity-v2.js`), `reproducibility_manifest.json` SHA-256 hashes, and all production HDPS files (`utils/hdps.js`, `utils/constants.js`, `utils/nlp.js`, `utils/validation.js`) remain completely unmodified. The experiment was **not** rerun.

---

## 1. Correction of the Inaccurate `"equal severity/arrival share"` Label

- **Original inaccurate text:**
  - `querydesk-backend/scripts/run-parameter-sensitivity-v2.js`, line `904`
  - `research_outputs/hdps_parameter_sensitivity_v2/experiment_config.json`, line `140`
  - Exact text: `"E: propensity_normal (equal severity/arrival share, group Poisson reporting rates)"`
- **Corrected description:**
  - `"E: propensity_normal (equal severity distribution across groups, non-uniform group arrival weights documented below, group-specific Poisson reporting rates)"`
- **Context:** The inline comments inside `generateTrial()` (lines `151` and `255` of `run-parameter-sensitivity-v2.js`) only state *"equal severity across groups"*. The phrase `"equal severity/arrival share"` was carried over inaccurately into the exported metadata string from the separate H2 fairness script (`run-gap-closure-experiments.js`).

---

## 2. Actual Group Arrival Weights and Warm-Up Weights

From `GROUP_PROFILES` (`querydesk-backend/scripts/run-parameter-sensitivity-v2.js`, lines `116–123`):

| Group | Tier | `cold` | True `meanReports` | Warm-Up Weight (`warmW`) | Arrival Weight (`arrW`) |
|---|---|---|---:|---:|---:|
| `Hostel Block A` | `high_propensity` | `false` | `6.0` | `0.28` | `0.24` |
| `Mess Hall` | `medium_propensity` | `false` | `2.5` | `0.24` | `0.20` |
| `Lab Complex` | `low_propensity` | `false` | `1.5` | `0.24` | `0.20` |
| `Hostel Block C` | `low_propensity` | `false` | `1.2` | `0.24` | `0.22` |
| `Library` | `cold_start` | `true` | `2.0` | `0.00` | `0.07` |
| `Campus Grounds` | `cold_start` | `true` | `1.5` | `0.00` | `0.07` |
| **Total** | | | | **`1.00`** | **`1.00`** |

**Tier-level arrival shares (not uniform):**
- `high_propensity` (`Hostel Block A`): **`0.24`** (`24%`, ~`28.8` clusters/trial)
- `medium_propensity` (`Mess Hall`): **`0.20`** (`20%`, ~`24.0` clusters/trial)
- `low_propensity` (`Lab Complex` + `Hostel Block C`): **`0.42`** (`42%`, ~`50.4` clusters/trial)
- `cold_start` (`Library` + `Campus Grounds`): **`0.14`** (`14%`, ~`16.8` clusters/trial)

**Warm-up asymmetry:** `Hostel Block A` receives `warmW = 0.28` versus `0.24` for each of the other three warm-up groups, producing slightly larger verified problem counts `m_g` (and slightly less shrinkage toward `ȳ`) for `Hostel Block A`.

---

## 3. Multi-Scenario Aggregation in Group Waiting-Time Metrics

In `evaluateConfigOnTrial()` (`querydesk-backend/scripts/run-parameter-sensitivity-v2.js`, lines `457–458` and `482`):
- `high_prop_mean_wait_h`, `low_prop_mean_wait_h`, and `signed_gap_low_minus_high_h` aggregate over **all completed complaints in each tier across all six scenario types combined** — namely:
  1. Scenario A: `copy_flood`
  2. Scenario B: `paraphrased_flood`
  3. Scenario C: `delayed_copy_flood`
  4. Scenario D: `independent_multi`
  5. Scenario E: `propensity_normal`
  6. Scenario F: `cold_start` (plus `safety_critical` hazards)
- They are **not** restricted to `propensity_normal` arrivals alone.
- Combined with the paraphrased-flood limitation (Section 5 below), dividing a largely undiscounted paraphrased flood (`n_eff ≈ 11.78`) by a smaller `b_g` gives low-propensity groups a higher `n_cal` boost on Scenario B floods, contributing to the slightly negative signed gap observed under the default configuration (`raw_seed_results.csv`: `high = 10.0016h, SD = 4.0375h`; `low = 9.0039h, SD = 2.8561h`; `signed_gap L−H = −0.9977h, SD = 3.8443h`; `ratio_of_means = 0.9002`; `mean(L/H) = 1.0036`).
- **Interpretation boundary:** Do **not** cite `hdps_parameter_sensitivity_v2` as an equal-arrival-share fairness experiment or use its `signed_gap_low_minus_high_h` in isolation as primary H2 fairness proof. Its valid role is **paired within-seed OFAT parameter sensitivity** (every configuration reuses the exact same 30 generated trials, verified via identical `trial_input_hash` per seed).

---

## 4. Authoritative Source of Equal-Arrival Fairness Evidence (H2)

All **equal-arrival-share H2 reporting-propensity fairness claims** must cite the dedicated Experiment 2 outputs rather than `hdps_parameter_sensitivity_v2`:
- **Script:** `querydesk-backend/scripts/run-gap-closure-experiments.js` (`H2_GROUPS`, lines `84–89`)
- **Equal weights verified:** `warmW = 0.25` and `arrW = 0.25` across all 4 groups (`Hostel Block A = 6.0`, `Mess Hall = 2.5`, `Lab Complex = 1.5`, `Hostel Block C = 1.2`)
- **Design:** `30` paired seeds (`4001–4030`) per utilization regime (`ρ ∈ {0.85, 0.95, 1.05, 1.15}`), identical underlying severity/impact distributions, pure independent reporting counts drawn from group propensity
- **Artifacts:** `research_outputs/gap_closure/exp2_h2_per_trial.csv`, `exp2_h2_results.json`, `statistical_evaluation_report.md`, and `final_verification_report.md`

---

## 5. Paraphrased-Report Similarity Limitation

The production similarity function `similarity()` (`querydesk-backend/utils/nlp.js`, lines `29–41`) computes exact overlap on lowercased tokens longer than 3 characters (`|A ∩ B| / min(|A|, |B|)`). Under the default production configuration (`τ = 24h`, `k = 5`, `k_c = 2`, `d_max = 16`, `λ = 0.35`):

| Scenario | Description | Mean Copy Score `ρ̄` | Mean `n_eff` | `Flood@20` (%) | Mean Rank (`/120`) |
|---|---|---:|---:|---:|---:|
| **A (`copy_flood`)** | Near-identical burst (`0–0.8h`) | `0.9887` | `1.0106` | `0.00%` | `84.58` |
| **C (`delayed_copy_flood`)** | Near-identical spread (`16–48h`) | `0.6126` | `1.5579` | `0.00%` | `82.52` |
| **B (`paraphrased_flood`)** | Synonym-rewritten burst (no shared tags) | **`0.0075`** | **`11.7807`** | **`1.33%`** | **`66.79`** |

**Disclosure:** Lexical word-overlap similarity does **not** detect semantic paraphrases. Consequently, adversarial paraphrased campaigns bypass most of the coordination discount (`n_eff`), leaving `k_c` and `d_max` as the primary dampeners in `hdps_parameter_sensitivity_v2`. Addressing paraphrased campaigns requires future semantic-similarity work (e.g., sentence embeddings) outside the current production methodology.

---

## 6. Experiment Scale & Reproducibility Reference

- **Experiment ID:** `hdps_parameter_sensitivity_v2`
- **Data origin:** `SYNTHETIC_CONTROLLED_SIMULATION` (zero live MongoDB access)
- **PRNG & seeds:** Mulberry32, **`30` paired deterministic seeds (`5001–5030`)**
- **Configurations:** **`14` unique OFAT configurations** (`1` default production configuration + `13` single-factor variations):
  - `tau_hours ∈ {6, 12, 24*, 48}`
  - `prior_k ∈ {1, 3, 5*, 10}`
  - `confidence_kc ∈ {1, 2*, 5}`
  - `d_max ∈ {8, 16*, 32}`
  - `aging_lambda ∈ {0.15, 0.25, 0.35*, 0.50}`
  *(Asterisk `*` marks production defaults from `utils/constants.js`.)*
- **Total full-queue replays:** **`420`** (`30 seeds × 14 configurations`; `120` evaluation arrivals + `60` verified warm-up problems per trial, `168h` horizon, `serviceTime = 1.47h`, `ρ = 1.05`).
- **Existing manifest:** Original file checksums remain recorded and intact in `research_outputs/hdps_parameter_sensitivity_v2/reproducibility_manifest.json` (this addendum is stored alongside it without altering any checksummed file).
