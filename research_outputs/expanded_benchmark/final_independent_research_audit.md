# Final Independent Research-Quality Audit — QueryDesk (Phases 1–6)

**Audit Date:** `2026-12-21`  
**Audit Method:** Independent Python 3 verification (`csv`, `json`, `math`, `statistics`, `xml.etree.ElementTree`) directly on exported files under `research_outputs/expanded_benchmark/`, plus a read-only Node.js H2 congestion diagnostic (`congestion_diag.mjs`). **Zero core HDPS formulas or existing deliverables were modified.**

> **Data-Origin Warning:** All 30-seed metrics audited below come from `SYNTHETIC_CONTROLLED_SIMULATION` (`Mulberry32`, seeds `1001–1030`). They verify mathematical behavior under controlled assumptions and are **not** real-world campus evidence. Live MongoDB (`research_outputs/post_migration_live/`) currently holds 13 migrated singleton records (`verified = false`, `0` multi-reporter clusters).

---

## 1. Verified Statistical Findings (Independent Python Reproduction)

- **Seed completeness & contiguity:** Verified `30` unique contiguous seeds (`1001..1030`), `240` baseline rows (`30 × 8` methods), and `150` ablation rows (`30 × 5` variants).
- **Mean, SD, and 95% Student-*t* CI (`df = 29`, `t_{0.975,29} = 2.04523`):** Independently reproduced across all `8` methods × `17` metrics with maximum absolute discrepancy:
  - `max |Δmean| = 4.81e-07`
  - `max |Δsd| = 4.92e-07`
  - `max |Δci95| = 1.72e-06`
  *(Exact agreement within 6-decimal rounding.)*
- **Paired Wilcoxon signed-rank tests (`Flood@20`, Baseline − Full HDPS):** Exact match on `W+`, `z`, and paired Cohen's `d_z` across all `7` baselines:

| Baseline | `n_nz` | `W+` | `z` | Reported `p` (no tie corr.) | Tie-Corrected `p` | Reported `p_holm` | Tie-Corrected `p_holm` | Cohen's `d_z` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Raw Count | 17 | 153.0 | 3.5977 | `3.2105e-04` | `1.4539e-04` | **`1.9263e-03`** | `8.7234e-04` | `+0.7597` |
| Distinct Requesters | 0 | 0.0 | 0.0000 | `1.0000` | `1.0000` | `1.0000` | `1.0000` | `0.0000` |
| `n_eff` Only | 0 | 0.0 | 0.0000 | `1.0000` | `1.0000` | `1.0000` | `1.0000` | `0.0000` |
| Propensity Only | 10 | 55.0 | 2.7521 | `5.9215e-03` | `4.1566e-03` | **`2.9608e-02`** | `2.0783e-02` | `+0.6383` |
| Static Priority | 0 | 0.0 | 0.0000 | `1.0000` | `1.0000` | `1.0000` | `1.0000` | `0.0000` |
| FCFS | 28 | 406.0 | 4.6112 | `4.0033e-06` | `3.1986e-06` | **`2.8023e-05`** | `2.2390e-05` | `+1.7557` |
| Earliest SLA | 4 | 10.0 | 1.6432 | `1.0035e-01` | `7.1861e-02` | `4.0139e-01` | `2.8744e-01` | `+0.3856` |

- **Exactness note:** The benchmark script omitted the Wilcoxon tie-correction term in `σ`, making reported `p`-values slightly **conservative** (larger than tie-corrected values). Conclusions do not flip on any comparison. Note also that `Earliest SLA` has only `n_nz = 4` non-zero pairs — exact permutation testing is preferable to the normal approximation when `n_nz < 10`.
- **Internal algebraic consistency:** `ablate_no_discount` matched `propensity_only` identically (`τ = 0.9126`, `Flood@20 = 2.17%`, `FloodRank = 78.73`), and `ablate_no_propensity` matched `n_eff_only` identically (`τ = 0.9798`, `Flood@20 = 0.00%`, `FloodRank = 93.39`).

---

## 2. Baseline Fairness & Warm-Up / Evaluation Data Isolation

- **Identical experimental inputs verified:** Inside `run-expanded-benchmark.js`, all `8` methods receive the exact same `trial.items` and `trial.groupStats` per seed and the same `AS_OF` snapshot / `SERVICE_TIME_HOURS` (`1.15h`).
- **Warm-up vs evaluation isolation verified:** Each seed generates `60` historical verified warm-up problems (from the `5` non-cold-start groups only) solely to compute `m_g`, `y_g`, and `ȳ`, and then generates `120` separate evaluation clusters with distinct IDs (`1..120`), distinct report IDs (`seed * 10000 + ...`), and independent arrival timestamps in `[0.5h, 167.0h]`. Zero leakage occurs between warm-up and evaluation sets.
- **Important asymmetry to disclose explicitly:**
  - `Raw Count`, `Distinct Requesters`, `n_eff Only`, `Propensity Only`, and `Full HDPS` all share the **safety-override top tier**, which is why all five achieve `100.0%` safety preservation.
  - `Static Priority` (`50.8%`), `Earliest SLA` (`20.2%`), and `FCFS` (`2.0%`) do **not** implement the safety override; their lower safety scores reflect the absence of that safety rule, not ranking noise inside HDPS.

---

## 3. Why Full HDPS, Distinct Requesters, `n_eff` Only & Static Priority All Hit `0%` Flood@20

1. **Coordinated floods were generated as `Low` (72%) or `Medium` (28%) severity using only `3` repeating attacker accounts** (`attackers[j % 3]`).
   - **Distinct Requesters** capped every flood at `n_distinct = 3`, which kept `B` below the top-20 threshold (`High`/`Critical` items dominated the top 20).
   - **`n_eff` Only & Full HDPS** discounted near-identical copies (`ρ̄ ≈ 0.99`) to `n_eff ≈ 1.01`, achieving the same `0.00%` Flood@20 (and slightly better mean flood rank than Distinct Requesters: `92.94` / `93.39` vs `91.47`).
   - **Static Priority** ignores report counts completely, so `Low`/`Medium` floods can never overtake `Critical`/`High` complaints.
2. **Critical hidden interaction discovered in Trial `#1001` (`QD-10011092`):**
   - A `Medium` complaint with `n = 8` (`Mess Hall`, `b_g = 2.52`) scored `B_hdps = 0.531` (`L = Medium`, `SLA = 72h`, `P_hdps = 1.275`, rank `#33`), whereas under `Raw Count` (`b_g = 1.0`) it crossed the `0.55` threshold into `High` (`SLA = 24h`!), **tripling its aging term** and jumping to `P_raw = 2.830` (rank `#17`, **inside the top-20**).
   - This SLA step-discontinuity at `B = 0.55` (`Medium → High`) amplifies raw-count errors whenever `i_crowd` nudges a ticket across a discrete level threshold.
3. **Why `Flood@20` alone cannot separate `Full HDPS` from `Distinct Requesters`:** An adversarial **Sybil / unique-account copy flood** (e.g., `12–20` unique user IDs posting near-identical copied text) is required to demonstrate where `n_eff` beats `Distinct Requesters`.

---

## 4. Measurable Ablation Contributions (Paired Wilcoxon Across 30 Seeds)

| Ablation vs Full HDPS | Mean `Δ FloodRank` (`Full − Abl`) | `p` (tie-corr.) | `d_z` | Mean `Δ IndepRank` (`Abl − Full`) | `p` (tie-corr.) | `Flood@20` `p` | Practical Verdict |
|---|---:|---:|---:|---:|---:|---:|---|
| **−Coordination Discount** (`n_eff → n`) | **`+14.21`** | `1.824e-06` | **`+4.443`** | `+0.44` | `2.924e-02` | `4.157e-03` | **Large, critical contribution** (prevents flood jump into top-20) |
| **−Propensity Calibration** (`b_g → 1`) | `−0.45` | `1.822e-06` | `−1.038` | `−2.02` | `1.823e-06` | `1.000` | **Slightly hurts rank in current setup** because shrinkage (`k=5`, `ȳ≈2.9`) pulled low-propensity groups up to `b_g≈2.0`, dampening them relative to `1.0` |
| **−Evidence Confidence** (`c → 1`) | `−0.06` | `9.152e-03` | `−0.359` | `−0.20` | `4.281e-05` | `1.000` | **Statistically detectable, practically tiny** (`<0.2` slots); mainly drives review routing rather than mean rank |
| **−SLA Aging** (`λ → 0`) | `−8.93` | `1.825e-06` | `−2.046` | `−10.24` | `1.825e-06` | `1.000` | **Large tradeoff**: aging lifts older tickets to protect SLA/starvation but moves aged floods up `~9` slots |

---

## 5. Review of H2 Fairness Experiment & Recommended Congestion Configuration

**Why the 30-seed H2 fairness test showed `p_holm = 1.0`:**
1. In `run-expanded-benchmark.js`, evaluation clusters used the **same scenario count distribution across all groups** instead of applying each group's true reporting propensity (`meanReports = 6.0` vs `1.2`). Consequently, `Hostel Block A` did not actually flood normal faults more than `Hostel Block C` during evaluation.
2. Signed wait disparity was actually slightly positive (`low − high = +0.252h` under Full HDPS vs `+0.040h` under Raw Count) at light-to-moderate utilization (`ρ = 0.82`, `avg wait ≈ 2.0h`, `100%` C/H SLA).

**Independent Read-Only Congestion Diagnostic (10 seeds `2001–2010`, equal severity across groups, group-specific `Poisson(meanReports)` per fault):**

| Service Time (`ρ`) | Raw Count `high` / `low` | Raw Gap (`L − H`) | Full HDPS `high` / `low` | HDPS Gap (`L − H`) | C/H SLA (Both) |
|---|---:|---:|---:|---:|---:|
| `1.15h` (`ρ = 0.82`) | `1.48h` / `2.49h` | `+1.02h` | `2.12h` / `2.07h` | **`−0.05h`** | `100.0%` |
| `1.35h` (`ρ = 0.96`) | `3.26h` / `6.19h` | `+2.94h` | `5.04h` / `4.94h` | **`−0.10h`** | `100.0%` |
| `1.50h` (`ρ = 1.07`) | `6.99h` / `13.47h` | `+6.48h` | `11.02h` / `11.07h` | **`+0.05h`** | `100.0%` |
| `1.65h` (`ρ = 1.18`) | `12.18h` / `23.28h` | `+11.11h` | `18.72h` / `19.31h` | **`+0.59h`** | `100.0%` |

**Recommended H2 Configuration for the Final Paper Experiment:**
- Generate evaluation faults using each group's true reporting propensity (`Hostel Block A`: `6.0`, `Mess Hall`: `2.5`, `Lab Complex`: `1.5`, `Hostel Block C`: `1.2`) with identical underlying severity/impact distributions across groups.
- Run **30+ seeds** across utilization regimes `ρ ∈ {0.85, 0.95, 1.05, 1.15}` (e.g., `serviceTime ∈ {1.20, 1.35, 1.50, 1.65}h` at `0.714/h` arrival rate) and report signed gap (`low − high`), ratio, max wait, and Critical/High SLA compliance with tie-corrected Wilcoxon + Holm-Bonferroni correction.

---

## 6. Chart, Table & Export Consistency Audit

- **All 4 SVG charts** (`fig1`–`fig4`): Valid XML, well-formed text labels (`25`, `25`, `19`, `40` labels respectively), directly generated from the verified 30-seed summary JSON.
- **CSV / XLSX / JSON parity:** Confirmed earlier via Python `zipfile.testzip()` and XML parsing; zero schema/row mismatches.
- **Minor LaTeX bug caught in `ieee_tables.tex` (line 13):** Contains unescaped `n_eff Only`, which will fail LaTeX compilation unless changed to `$n_{\mathrm{eff}}$ Only` (or `n\_eff Only`). Also use standard ASCII minus `$-$` rather than Unicode `−` in LaTeX rows (`−Discount`, `−Propensity`, `−Confidence`, `−SLA Aging`).
- **Missing minor disclosure in `statistical_evaluation_report.md`:** Document that `Wilcoxon` used the no-tie-correction normal approximation (slightly conservative) and explicitly note `n_nz = 4` for `Earliest SLA`.

---

## 7. Threats to Validity

1. **Construct validity:** `sim(x_a, x_b)` is word-overlap similarity (`> 3` chars), and `i_scope` is keyword-estimated; semantic paraphrases and real user phrasing behave differently from synthetic disjoint word pools.
2. **Internal validity (SLA step discontinuity):** Because `L(B)` maps continuous `B` into discrete SLA targets (`72h → 24h` at `B = 0.55`), small score shifts near thresholds cause large jumps in `aging` and `P(t)`.
3. **Internal validity (shrinkage bias for low-propensity groups):** With `k = 5`, high-propensity groups inflate `ȳ`, pulling small low-propensity groups upward (`b_g ≈ 2.0 > 1.2`).
4. **External validity:** All 30-seed metrics are synthetic. Real campus data with ≥3 human annotators (H1) and verified historical clusters is still required.
5. **Statistical conclusion validity:** Only `3` repeating attacker accounts were used in the H3 flood generator, preventing separation from `Distinct Requesters`; `H2` arrival generation did not couple evaluation report counts to group propensity.

---

## 8. Supported vs Unsupported Research Claims

### ✅ Supported Today
- End-to-end QueryDesk HDPS implementation preserves all core formulas at 6-decimal storage/export precision with `0` validation failures (`tolerance = 1e-5`) and deterministic SHA-256 reproducibility.
- On the 30-seed synthetic benchmark, the **coordination discount** produces a large, statistically significant reduction in coordinated flood intrusion vs `Raw Count` (`0.00%` vs `4.50%`, `p_holm = 1.93e-3` / tie-corrected `8.72e-4`, `d_z = 0.76`) and `Propensity Only` (`2.17%`, `p_holm = 2.96e-2`), shifting mean flood rank down by `14.21` slots (`p = 1.82e-6`, `d_z = 4.44`).
- The **safety override** guarantees `100.0%` top-tier retention of safety-flagged hazards in both unit tests and 30-seed simulation.
- A read-only congestion diagnostic demonstrates the exact mechanism by which propensity calibration eliminates `high`- vs `low`-propensity wait-time bias (`+11.11h → +0.59h` at `ρ = 1.18`) when evaluation reporting rates differ across groups.

### ❌ Unsupported Today (Do Not Claim in Paper)
- Real-world accuracy superiority over expert ratings (**H1** — no annotated campus ground truth yet).
- Statistically significant H2 fairness improvement from the *existing* 30-seed `statistical_evaluation_report.json` (`p_holm = 1.0`).
- Superiority of `Full HDPS` over `Distinct Requesters` against *copy-only* floods with few repeating attackers (requires a Sybil multi-account flood experiment).
- Practical ranking impact of **evidence confidence `c`** alone (currently `<0.2` slots; position it as a **staff review-routing safeguard**).

---

## 9. Recommended Final IEEE Paper Tables & Figures

1. **Table I — Problem Formulation & System Parameters:** Exact formulas (`s_ab`, `n_eff`, `b_g`, `n_cal`, `c`, `i_crowd`, `i`, `B`, `P(t)`), precision policy (`6` decimals), and hyperparameters (`τ, k, k_c, d_max, λ, w`).
2. **Table II — Controlled Baseline Comparison (30 Seeds, Synthetic):** Report `Flood@20 [95% CI]`, `Flood Rank`, `Indep. Rank`, `Safety (%)`, `C/H SLA (%)`, plus **footnote** distinguishing safety-override vs non-override baselines and fixing `$n_{\mathrm{eff}}$ Only` LaTeX escaping.
3. **Table III — Component Ablation Study (30 Seeds, Synthetic):** Include paired Wilcoxon `p`-values and Cohen's `d_z` showing both strengths (`−Discount`) and honest tradeoffs (`−Propensity`, `−Confidence`, `−SLA Aging`).
4. **Table IV — H2 Congestion & Reporting-Propensity Fairness (Recommended New 30-Seed Run):** `ρ ∈ {0.85, 0.95, 1.05, 1.15}` with group-specific reporting habits (building on the diagnostic in Section 5).
5. **Recommended Figures:** `Fig. 1` (Flood@20 with 95% CI), `Fig. 2` (Safety preservation — explicitly noting override parity), `Fig. 3` (Ablation flood-rank comparison), `Fig. 4` (Hyperparameter sensitivity panels), **plus** one new figure showing **Wait-Time Gap (`L − H`) vs Congestion `ρ`** once the updated H2 run is executed.
