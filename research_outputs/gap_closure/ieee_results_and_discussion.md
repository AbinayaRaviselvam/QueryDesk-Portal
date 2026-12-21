# IEEE-Ready Results and Discussion Section

> **Scope Note for Authors:** Keep the explicit distinction between *controlled synthetic simulation evidence* (Hypotheses **H2** and **H3**) and *pending real-world campus annotation* (Hypothesis **H1**). Do not describe synthetic results as real-world campus performance.

---

## V. Experimental Results and Discussion

We evaluate the Propensity-Calibrated Collective Impact (HDPS) scheduling method through deterministic implementation verification on QueryDesk and two controlled, 30-seed synthetic discrete-event simulation studies (Mulberry32 PRNG; isolated from live application records). Core prioritization equations and safety-override rules are held fixed across all evaluations at IEEE-754 internal precision with 6-decimal storage and export rounding (validation tolerance $10^{-5}$).

*Dataset disclosure:* The current live QueryDesk MongoDB deployment contains 13 migrated application records (`0` missing schema fields) stored as unverified singleton clusters (`verified = false`); no historical correlations or group reporting propensities were fabricated. Consequently, the empirical experiments below test the mathematical mechanisms of **H2** (fairness) and **H3** (robustness) under controlled simulation, while real-world accuracy against multi-annotator expert impact ratings (**H1**) remains open pending ethics-approved campus data collection.

### A. Sybil Multi-Account Flood Robustness (H3)

To evaluate whether deduplicating by account ID suffices against coordinated copy campaigns, Experiment 1 simulates 30 independent 168-hour arrival streams (seeds `3001–3030`, 120 clusters/trial, 60 separate verified warm-up problems/trial, service time $1.15\text{ h}$, $\rho \approx 0.82$). Coordinated floods consist of 12–20 reports of `Low` or `Medium` severity submitted within $0.05\text{–}0.8\text{ h}$ by **strictly unique attacker accounts** ($n_{\mathrm{distinct}} = n_{\mathrm{raw}}$).

**Key results (Table I, Fig. 1–2):**
- **Full HDPS** keeps coordinated Sybil flood share in the top-20 queue at **`0.00%`** (`[0.00, 0.00]`, mean flood rank `86.73/120`, `100.0%` safety preservation, `100.00%` Critical/High SLA).
- Because every Sybil report uses a unique user ID, **Distinct Requesters** matches **Raw Count** identically across all 30 seeds: both allow **`8.67%`** `[6.53, 10.80]` flood share in the top-20 (mean flood rank `61.86/120`). Tie-corrected paired Wilcoxon tests confirm significant suppression by Full HDPS versus both baselines ($W^+ = 378$, $n_{\mathrm{nz}} = 27$, $n_{\mathrm{zero}} = 3$, $p_{\mathrm{holm}} = 2.63 \times 10^{-5}$, $d_z = 1.517$, $r = 1.000$).
- Full HDPS also reduces Flood@20 relative to **Propensity Only** (`4.67%`, $p_{\mathrm{holm}} = 8.98 \times 10^{-4}$, $d_z = 0.952$), **Earliest SLA** (`4.33%`, $p_{\mathrm{holm}} = 8.98 \times 10^{-4}$, $d_z = 0.963$), and **FCFS** (`15.33%`, $p_{\mathrm{holm}} = 1.58 \times 10^{-5}$, $d_z = 1.921$).
- **`n_eff` Only** (`0.00%`, rank `87.39`) and **Static Priority** (`0.00%`, rank `88.22`) tie Full HDPS on Flood@20 ($n_{\mathrm{nz}} = 0$, $p = 1.0$). However, **Static Priority** lacks the safety override and retains only `65.2%` of safety-flagged hazards in the top tier (vs `100.0%` for all five safety-override variants), while **`n_eff` Only** leaves reporting-habit wait disparity unaddressed (Section V-B).

### B. Group Reporting-Propensity Fairness Across Congestion (H2)

Experiment 2 evaluates 30 paired trials (seeds `4001–4030`) at each utilization level $\rho \in \{0.85, 0.95, 1.05, 1.15\}$ (120 clusters/trial, 60 separate verified warm-up problems/trial). All four groups share **identical arrival shares** ($0.25$ each) and **identical underlying severity/impact distributions** (`Low 25%`, `Medium 45%`, `High 24%`, `Critical 6%`), while per-fault independent report counts follow group reporting habits: `Hostel Block A` ($6.0$), `Mess Hall` ($2.5$), `Lab Complex` ($1.5$), and `Hostel Block C` ($1.2$).

**Key results (Table II, Fig. 3–4):**
- Under **Raw Count**, habitual over-reporting progressively starves the low-propensity groups as congestion grows: the signed waiting-time gap ($\bar{W}_{\mathrm{low}} - \bar{W}_{\mathrm{high}}$) widens from **`+1.40 h`** at $\rho = 0.85$ (ratio of aggregate means `1.73`, mean per-seed ratio `1.91`) to **`+9.96 h`** at $\rho = 1.15$ (ratio of means `2.08`, mean per-seed ratio `2.37`).
- Under **Full HDPS**, propensity normalization collapses the signed gap near zero across every regime: **`+0.03 h`** at $\rho = 0.85$ (`ratio of means 1.01`, `mean per-seed 1.11`, $p_{\mathrm{holm}} = 0.0142$, $d_z = 0.600$), **`+0.12 h`** at $\rho = 0.95$ ($p_{\mathrm{holm}} = 0.0052$, $d_z = 0.697$), **`+0.01 h`** at $\rho = 1.05$ ($p_{\mathrm{holm}} = 0.0013$, $d_z = 0.837$), and **`+0.26 h`** at $\rho = 1.15$ (`ratio of means 1.02`, `mean per-seed 1.08`, $p_{\mathrm{holm}} = 8.27 \times 10^{-5}$, $d_z = 1.297$, $r = 0.918$).
- **Notice the nuance on ratio aggregation:** Because per-seed ratios $L/H$ exhibit upward Jensen skew when a seed's high-propensity mean wait is small, we report both the ratio of aggregate means (`1.02` vs `2.08` at $\rho = 1.15$) and the mean/median per-seed ratios (`1.08 / 1.03` vs `2.37 / 2.13`).
- **`n_eff` Only** leaves a substantial gap (`+1.16 h` to `+4.12 h`), demonstrating that coordination discounting alone does **not** eliminate habitual reporting bias when witnesses are genuinely independent.
- **SLA compliance:** Full HDPS achieves `100.00%` Critical/High SLA compliance across all `30/30` seeds at every $\rho$. Importantly, all other priority/SLA-aware baselines also achieve `100.00%` because Critical and High arrivals represent $30\%$ of traffic (offered load $0.30 \times 1.15 = 0.345$); only **FCFS** deteriorates (`97.72%` at $\rho = 0.85$ down to `60.37%` at $\rho = 1.15$, `0/30` seeds at `100%`). Thus, this result verifies that propensity calibration *preserves* SLA protection rather than outperforming other priority rules on SLA.

### C. Ablation Analysis and Design Trade-offs

Table III (Fig. 5) isolates each component on the Sybil benchmark:
1. **Coordination discount (`n_eff`):** Removing it (`−Discount`, equivalent to `Propensity Only`) increases Flood@20 from `0.00%` to `4.67%` and pulls mean flood rank up by `15.88` slots (`86.73 → 70.85`). It is the dominant driver of Sybil robustness.
2. **Propensity calibration (`b_g`):** Its contribution is modest in the Sybil-only snapshot (`−Propensity` shifts independent rank slightly from `42.51` to `39.66`) but decisive in multi-group fairness under congestion (Exp 2: gap shrinks from `+4.12 h` under `n_eff` Only to `+0.26 h` under Full HDPS at $\rho = 1.15$).
3. **Evidence confidence (`c`):** Removing `c` causes negligible mean rank movement (`τ = 0.9973`, flood rank `86.73 → 86.79`). Its practical role is **operational review routing** (flagging high-impact, low-evidence clusters for staff inspection) rather than shifting average queue rank.
4. **SLA-relative aging (`λ`):** Removing aging pushes both floods (`86.73 → 93.08`) and genuine independent complaints (`42.51 → 30.40`) further apart, reflecting the expected anti-starvation trade-off.

**Queue trade-offs (Exp 2, $\rho = 1.15$):** Equalizing wait times across reporting propensities reduces maximum queue wait relative to Raw Count (`89.72 h` vs `102.41 h`; worst seed `110.94 h` vs `133.47 h`) while raising the unweighted High/Low tier midpoint slightly (`15.98 h` vs `14.22 h`). `Earliest SLA` (`73.35 h`) and `FCFS` (`34.20 h`) achieve lower maximum waits at the expense of safety override parity (`27.9%` / `6.3%` in Exp 1) or Critical/High SLA collapse (`60.37%` for FCFS).

### D. Limitations and Threats to Validity

- **Synthetic evidence boundary:** Experiments 1 and 2 validate mechanism behavior under controlled assumptions and cannot establish real-world impact-ranking accuracy (**H1**). Real campus data annotated by $\ge 3$ independent raters is required before making accuracy claims.
- **Similarity & scope heuristics:** QueryDesk currently uses word-overlap similarity (`> 3` chars) and keyword-based `scopeImpact` estimation; adversarial paraphrasing attacks beyond near-identical copies remain untested.
- **Discrete SLA thresholds:** Mapping continuous base score $B$ to discrete SLA targets (`72 h` vs `24 h` at $B = 0.55$) can amplify small score perturbations near boundaries, a known trade-off of the retained Draft v1 baseline rule.
- **Safety-override parity:** Five evaluated methods share the safety-override top tier, while `Static Priority`, `Earliest SLA`, and `FCFS` do not; comparisons on safety preservation reflect inclusion of that safety rule rather than collective-impact calibration alone.
- **Statistical scope:** All Wilcoxon tests are tie-corrected with Holm-Bonferroni adjustment, and exact sign-flip permutation testing is applied when $n_{\mathrm{nz}} \le 15$. Comparisons where `n_eff` Only or Static Priority tie Full HDPS at `0%` Flood@20 yield zero variance and are reported transparently as non-significant ties.
