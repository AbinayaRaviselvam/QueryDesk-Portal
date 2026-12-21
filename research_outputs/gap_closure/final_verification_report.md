# Final Independent Verification Report — QueryDesk Sybil & H2 Experiments

**Verification Date:** `2026-12-21`  
**Verification Script:** `final_verify_10.py` (independent Python 3 script run directly on exported CSV/JSON/SVG/LaTeX files and source inspection of `run-gap-closure-experiments.js`).  
**Core Formula / Result Modification Check:** **NONE.** Zero changes were made to `utils/hdps.js`, `utils/constants.js`, or any previously exported CSV/JSON/XLSX/SVG result file.

> **Evidence Classification:** All metrics verified in this report come from **controlled synthetic discrete-event simulations** (`Mulberry32` PRNG; Exp 1 seeds `3001–3030`, Exp 2 seeds `4001–4030`). They are **not** real-world campus measurements. Live MongoDB (`research_outputs/post_migration_live/`) currently holds 13 migrated, unverified singleton records (`verified = false`).

---

## 1. Raw Count vs Distinct Requesters in Experiment 1 (Sybil Attack)

- **Source verification (`run-gap-closure-experiments.js`):**
  - Inside `generateSybilTrial()`, every Sybil report increments a strictly unique account ID: `user: ++nextSybilUser`.
  - Every other scenario (`safety_critical`, `independent_multi`, `correlated_multi`, `singleton`) likewise assigns distinct synthetic user IDs per report.
  - `nDistinct` is computed as `new Set(reports.map((r) => r.user)).size`.
- **Empirical check across all 30 seeds (`3001–3030`):** `raw_count` and `distinct_requesters` produced **bit-identical** values across all 9 tracked columns (`kendall_tau_vs_hdps`, `spearman_rho_vs_hdps`, `mean_abs_rank_shift`, `top10_flood_pct`, `top20_flood_pct`, `mean_flood_rank`, `mean_indep_rank`, `safety_top_tier_pct`, `crit_high_sla_pct`).
- **Interpretation:** Under a Sybil multi-account copy flood (`n_distinct == n_raw`), deduplicating solely by requester ID collapses mathematically to Raw Count and offers **zero** additional flood resistance.

---

## 2. Seed-Level Completeness & Paired Test Verification

- **Exp 1 (`exp1_sybil_per_trial.csv`):** `30/30` contiguous seeds (`3001..3030`), `240` baseline rows (`30 × 8`), `150` ablation rows (`30 × 5`).
- **Exp 2 (`exp2_h2_per_trial.csv`):** `30/30` contiguous seeds (`4001..4030`) across all `4` regimes `ρ ∈ {0.85, 0.95, 1.05, 1.15}` → `960` rows (`4 × 30 × 8`).
- **Independent summary reproduction (`mean`, `SD`, `95% Student-t CI`, `df = 29`, `t = 2.04523`):**
  - Exp 1 `max |Δ|`: `mean = 4.95e-7`, `sd = 4.51e-7`, `ci95 = 4.86e-7`.
  - Exp 2 `max |Δ|`: `mean = 4.89e-7`, `sd = 4.97e-7`, `ci95 = 4.99e-7`.
- **Paired Wilcoxon, zero differences, Holm-Bonferroni & effect sizes:**
  - Verified exact match for `n_nz`, `n_zero`, `W+`, tie-corrected `z`, `p`, `p_holm`, paired Cohen's `d_z`, and rank-biserial `r` (with `exact_sign_flip_permutation` used whenever `n_nz ≤ 15`).

---

## 3. Recalculated Exp 1 Metrics & 95% Confidence Intervals

| Method | `Flood@20` (%) `[95% CI]` | SD | Mean Flood Rank `[95% CI]` | Mean Indep. Rank `[95% CI]` | Safety (%) | C/H SLA (%) |
|---|---:|---:|---:|---:|---:|---:|
| **Full HDPS** | `0.00 [0.00, 0.00]` | `0.00` | `86.73 [84.75, 88.71]` | `42.51 [41.03, 43.99]` | `100.0` | `100.00` |
| **Raw Count** | `8.67 [6.53, 10.80]` | `5.71` | `61.86 [59.44, 64.29]` | `41.58 [40.09, 43.07]` | `100.0` | `100.00` |
| **Distinct Requesters** | `8.67 [6.53, 10.80]` | `5.71` | `61.86 [59.44, 64.29]` | `41.58 [40.09, 43.07]` | `100.0` | `100.00` |
| **`n_eff` Only** | `0.00 [0.00, 0.00]` | `0.00` | `87.39 [85.50, 89.28]` | `39.66 [38.32, 41.01]` | `100.0` | `100.00` |
| **Propensity Only** | `4.67 [2.84, 6.50]` | `4.90` | `70.85 [68.42, 73.28]` | `43.95 [42.27, 45.63]` | `100.0` | `100.00` |
| **Static Priority** | `0.00 [0.00, 0.00]` | `0.00` | `88.22 [86.32, 90.12]` | `43.24 [41.92, 44.57]` | `65.2` | `100.00` |
| **FCFS** | `15.33 [12.35, 18.31]` | `7.98` | `60.65 [58.16, 63.15]` | `61.66 [59.10, 64.21]` | `6.3` | `99.12` |
| **Earliest SLA** | `4.33 [2.65, 6.01]` | `4.50` | `78.85 [76.53, 81.17]` | `49.36 [47.20, 51.51]` | `27.9` | `100.00` |

---

## 4. Exact Calculation of the Low / High Waiting-Time Ratio (Jensen's Inequality Disclosure)

The exported `wait_ratio_low_over_high` summary reports the **mean of per-seed ratios**, i.e., $\frac{1}{30}\sum_{s=1}^{30} \frac{\bar{W}_{L,s}}{\bar{W}_{H,s}}$. Because $L/H$ is right-skewed / convex in the denominator $H$, the **mean of per-seed ratios** is systematically higher than both the **median ratio** and the **ratio of aggregate means** $\bar{W}_L / \bar{W}_H$:

| `ρ` | Method | Mean of Per-Seed Ratios `mean(L/H)` *(exported)* | Median Ratio `median(L/H)` | Ratio of Aggregate Means `mean(L)/mean(H)` | Difference (`mean − ratio`) | Min Seed `H` Wait |
|---:|---|---:|---:|---:|---:|---:|
| `0.85` | **Full HDPS** | `1.1142` | `1.0404` | **`1.0118`** | `+0.1024` | `0.950h` |
| `0.85` | **Raw Count** | `1.9060` | `1.6828` | **`1.7252`** | `+0.1808` | `0.795h` |
| `0.95` | **Full HDPS** | `1.0997` | `0.9603` | **`1.0232`** | `+0.0764` | `2.282h` |
| `0.95` | **Raw Count** | `2.1515` | `1.9058` | **`1.9154`** | `+0.2360` | `1.291h` |
| `1.05` | **Full HDPS** | `1.0862` | `0.9846` | **`1.0006`** | `+0.0856` | `3.616h` |
| `1.05` | **Raw Count** | `2.1687` | `2.1443` | **`1.9721`** | `+0.1966` | `2.312h` |
| `1.15` | **Full HDPS** | `1.0762` | `1.0276` | **`1.0163`** | `+0.0599` | `8.147h` |
| `1.15` | **Raw Count** | `2.3662` | `2.1303` | **`2.0773`** | `+0.2888` | `3.088h` |

*Recommendation for IEEE reporting:* Report **both** the ratio of aggregate means (`mean(L)/mean(H)`) and the median per-seed ratio alongside the signed gap (`L − H`), noting that per-seed ratio means carry upward Jensen skew when a denominator seed is small.

---

## 5. Paired Design Parity & Propensity Generation Audit

- **Identical per-seed conditions verified:** Within each seed, all `8` methods receive the exact same `trial.items`, `trial.groupStats`, arrival timestamps (`[0.5, 167h]` / `[0.5, 166h]`), priority/severity draws, `SLA_HOURS`, and `serviceTime`.
- **Propensity generation verified (`generateH2Trial()`):**
  - Equal group arrival shares (`arrW = 0.25` each) and identical underlying severity distribution (`Low = 25%`, `Medium = 45%`, `High = 24%`, `Critical = 6%`).
  - Report counts per fault are drawn from `samplePoissonAtLeast1(rng, gProf.meanReports)` with `Hostel Block A = 6.0`, `Mess Hall = 2.5`, `Lab Complex = 1.5`, `Hostel Block C = 1.2`.
  - Warm-up historical verified problems (`60` per seed) are drawn independently from the evaluation arrivals (`120` per seed) with zero overlap.
- **Note on safety-override parity:** `Raw Count`, `Distinct Requesters`, `n_eff Only`, `Propensity Only`, and `Full HDPS` all include the safety-override top tier (`100.0%` preservation in Exp 1), whereas `Static Priority`, `Earliest SLA`, and `FCFS` do not.

---

## 6. Robustness of the `100.00%` Critical/High SLA Result

Checked across every single seed in both experiments:
- **Exp 1 (`30/30` seeds):** `min = 100.00%` for **all 7** priority/SLA-aware methods; only `FCFS` dropped (`mean = 99.12%`, `min = 89.58%`, `25/30` seeds at `100%`).
- **Exp 2 (`30/30` seeds per `ρ`):** `min = 100.00%` for **all 7** priority/SLA-aware methods across **every** `ρ ∈ {0.85, 0.95, 1.05, 1.15}` (`30/30` at every level). Only `FCFS` degraded sharply (`97.72% → 93.70% → 83.06% → 60.37%`, with `0/30` seeds at `100%` when `ρ = 1.15`).
- **Mechanistic explanation (important caveat):** Critical + High arrivals comprise `30%` of the stream (`0.214/h`). Even at overall overload `ρ = 1.15` (`serviceTime = 1.61h`), the C/H-only offered load is only **`0.30 × 1.15 = 0.345`**. Under any non-preemptive priority discipline that elevates C/H above M/L, C/H tickets easily meet their `8h / 24h` SLAs. Therefore, `100%` C/H SLA confirms HDPS **does not break** SLA protection, **not** that HDPS uniquely achieves SLA compliance where other priority baselines fail.

---

## 7. Trade-offs Across Maximum Wait, Tier-Midpoint Wait, Fairness & SLA

| `ρ` | Method | C/H SLA (`#100%`) | `0.5·(H+L)` Tier Midpoint | Signed Gap `L−H` | Mean Max Wait | Worst-Seed Max Wait |
|---:|---|---:|---:|---:|---:|---:|
| `1.15` | **Full HDPS** | `100.00% (30/30)` | `15.98h` | **`+0.26h`** | `89.72h` | `110.94h` |
| `1.15` | **Raw Count / Distinct** | `100.00% (30/30)` | `14.22h` | `+9.96h` | `102.41h` | `133.47h` |
| `1.15` | **`n_eff` Only** | `100.00% (30/30)` | `15.30h` | `+4.12h` | `92.98h` | `120.55h` |
| `1.15` | **Propensity Only** | `100.00% (30/30)` | `15.80h` | `+1.12h` | `90.75h` | `112.55h` |
| `1.15` | **Static Priority** | `100.00% (30/30)` | `16.01h` | *n/a* | `96.27h` | `132.88h` |
| `1.15` | **Earliest SLA** | `100.00% (30/30)` | `15.90h` | *n/a* | `73.35h` | `90.58h` |
| `1.15` | **FCFS** | `60.37% (0/30)` | `16.03h` | `−0.67h` | `34.20h` | `46.19h` |

*Key trade-off:* Removing Raw Count's volume bias slightly raises the **High+Low tier midpoint** (`14.22h → 15.98h` at `ρ = 1.15`) because High-propensity tickets are no longer artificially accelerated ahead of Medium/Low-propensity tickets — **in exchange**, Full HDPS shrinks the `L−H` fairness gap by **`97.4%`** (`+9.96h → +0.26h`) and reduces **maximum wait** by **`12.7h`** (`102.41h → 89.72h`). `Earliest SLA` and `FCFS` achieve lower maximum wait, but `Earliest SLA` drops safety preservation to `27.9%` in Exp 1 and `FCFS` collapses C/H SLA to `60.37%` and safety to `6.3%`.

---

## 8. Figure & LaTeX Table Reproduction Check

- **All 5 SVGs** (`fig1`–`fig5`) parsed cleanly as valid XML and reproduced exported JSON values exactly (`fig2`/`fig5` bar labels round half-up via JS `toFixed(1)`: `70.85 → 70.9`, `60.65 → 60.7`, `78.85 → 78.9`).
- **`ieee_tables.tex`:** Exact cell-for-cell match against JSON across all verified snippets, zero unescaped underscores outside math mode (`$n_{\mathrm{eff}}$ Only` properly escaped), and zero Unicode minus signs.

---

## 9. Overall Verdict

All calculations, paired statistics, fairness controls, and visual/table exports pass independent verification with **zero discrepancies**. The synthetic gap-closure evidence now cleanly isolates:
- **Coordination discount (`n_eff`)** as the mechanism defeating Sybil multi-account copy floods (where `Distinct Requesters` fails identically to `Raw Count`).
- **Propensity calibration (`b_g`)** as the mechanism eliminating reporting-habit wait-time disparity across rising congestion (`ρ = 0.85 → 1.15`) without degrading Critical/High SLA compliance.

**Remaining limitation before final paper submission:** Real-world **H1** validation (expert multi-annotator impact ratings on authentic campus complaints) is still pending and must remain explicitly disclosed as future empirical evaluation.
