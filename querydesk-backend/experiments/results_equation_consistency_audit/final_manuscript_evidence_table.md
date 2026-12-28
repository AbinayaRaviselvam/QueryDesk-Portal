# Final Manuscript Evidence Table & Readiness Verdict

> **Research Integrity Rule:** Only entries classified **Valid (As-Is)** or **Corrected (Text-Based)** may be placed in the IEEE journal manuscript's Results tables. Entries under **Exclude / Qualify** must never be cited without the stated correction.

---

## 1. Curated Evidence Table for Manuscript

| Claim / Result | Equation | Exact Source & Dataset | Verified Value | Status | Manuscript Guidance |
|---|---|---|---|---|---|
| Production baseline `BASELINE_HDPS` equations & constants | Eq. (P1–P4), (S1–S5) | `utils/hdps.js`, `utils/nlp.js`, `utils/constants.js` (Node.js verified) | `tau=24h`, `k=5`, `k_c=2`, `d_max=16`, `lambda=0.35`, safety `0.85` | **Valid (As-Is)** | Report verbatim; disclose $s = u = p$ and unclipped $P(t)$ and `0.40`-before-`0.60` regex order |
| `semantic_plus_location_subunit` dependency detection | Eq. (E1) + (S1) | `run_context_ranking_audit.py`; template-disjoint HN01–HN10 test | `PR-AUC=0.7539`, `F1=0.7184`, `FPR=0.3333` (vs. lexical `PR-AUC=0.2823`, `F1=0.3619`) | **Valid (As-Is)** | Disclose no $\exp(-\Delta t/\tau)$ decay and regex-extracted unit token (not a DB field) |
| `BASELINE_HDPS` calibration-floor saturation | Eq. (P2) + (S2) | `run_final_ieee_audit.py`; HN01–HN10 test (30 seeds) | `95.33%` (lex) / `100.0%` (sem_ctx) vs. `0.0%` (`EFF_COUNT_ONLY`) | **Valid (As-Is)** | Independent of scope input mode; mathematically explained by $n_{\mathrm{eff}} < b_g$ |
| Keyword-stuffing base-score inflation reduction | Eq. (P3) vs. (E3) | `run_scope_sla_study.py:204–219`, `run_final_ieee_audit.py:252` (direct text) | `PROD=+0.1350` → `CAPPED=+0.0300` (`n_eff=1.0`, `category='Other'`) | **Valid (As-Is)** | Uses actual `keyword_scope_prod()` directly on text; exact JS–Python match |
| SLA continuity at `B = 0.55`, `Δt = 24h`, `ε = 1e-6` | Eq. (P4) vs. (E4) | `run_scope_sla_study.py:93–109`, `run_equation_consistency_audit.py` | Jump `0.233335` (`STEP`) → `0.000003` (`CONTINUOUS_BOUNDED`); cap `< 0.70` | **Valid (As-Is)** | Pure analytical/numerical property; independent of `smooth_sla_hours()` |
| Safety-floor preservation (`Low` → `Critical`, `B ≥ 0.85`) | Eq. (S4) | `utils/hdps.js:553–560`, `run_scope_sla_study.py:132–134` | `py_B = js_B = 0.85`, `level = Critical` | **Valid (As-Is)** | Exact analytical, Python, and Node.js parity |
| **Corrected** Config E vs. Config A ranking (`first_report_text`) | Eq. (E1–E4) vs. (P1–P4) | `corrected_results.csv` (`first_report_text`, test, 30 seeds) | `uNDCG@5`: `0.7265` → **`0.8178`** (`Rec@5`: `0.6933` → `0.8000`, `PWAcc`: `0.6624` → `0.7914`) | **Corrected (Use This)** | Report alongside `concat_cluster_text` (`0.8091` → `0.9329`) for transparency |
| **Corrected** Config E vs. Config A heterogeneous-age NDCG@5 (`first_report_text`) | Eq. (E1–E4) vs. (P1–P4) | `corrected_results.csv` + `run_equation_consistency_audit.py` | `0.6594` → **`0.7062`** (`diff=+0.0468`, `SD=0.0427`, `10/30` ties, `p_raw=7.27e-5`) | **Corrected (Use This)** | Valid non-degenerate variation (`6` unique diffs), caveat: 10 fixed scenarios / 48 sentences |
| **Corrected** `CONTINUOUS_BOUNDED` vs. `STEP_PRODUCTION` (`first_report_text`, het age) | Eq. (E4) vs. (P4) | `run_equation_consistency_audit.py` | `0.7062` vs. `0.7057` (`diff=+0.0005`, `27/30` ties, **`p=1.0`**) | **Corrected (Null Gain)** | Do **NOT** claim statistically significant ranking gain from `CONTINUOUS_BOUNDED` alone |
| Prior Config C/E `uNDCG@5 = 0.9398` (declared `sc["scope"]`) | Bypassed Eq. (P3) | `run_scope_sla_study.py:66–67` (`kw_from_text` discarded) | `0.9398` (`SD=0.0`) | **Exclude / Replace** | Replace with text-based `corrected_results.csv` values (`0.8178` first-report / `0.9329` concat) |
| Prior `HetNDCG5 = 0.7397` (`diff=+0.0340`, `p_holm=1.38e-6`) | Eq. (E4) + declared scope | `run_final_ieee_audit.py:221–229` | `0.7397` vs. `0.7057` (declared `sc["scope"]` only) | **Exclude / Qualify** | Disappears under `first_report_text` (`+0.0005`, `p=1.0`); `concat` gives `0.7277` vs `0.6977` |
| Uniform-12h p-values (`p = 4.32e-8`, `p_holm = 3.02e-7`) | Declared scope, `SD=0.0` | `final_statistical_integrity.csv` | `unique_diffs = 1` across 30 deterministic repetitions | **Exclude** | Pseudoreplication — never print p-values or `[x, x]` CIs when `SD = 0` |
| Legacy logistic `smooth_sla_hours()` | Diagnostic sigmoid | `run_hard_negative_study.py:300–309` | `hNDCG@5 = 0.7019` (decl) / `0.7032` (first) | **Exclude** | Unused in final experiments; do not confuse with `CONTINUOUS_BOUNDED` |
| Real-world validation / underreporting claims | N/A | Local snapshot (`13` singleton unverified rows) | No multi-report ground-truth pairs | **Exclude (Future Work)** | State clearly that all ranking evidence is synthetic, template-disjoint simulation |

---

## 2. Explicit Audit Answers

1. **Which equations are frozen?**
   - **Production default (unchanged):** `BASELINE_HDPS` — Eq. (P1–P4) and shared Eq. (S1–S5) in `utils/hdps.js`, `utils/nlp.js`, and `utils/constants.js`.
   - **Frozen experimental candidate:** `semantic_plus_location_subunit` Eq. (E1) + `EFF_COUNT_ONLY` Eq. (E2) + `CAPPED_KEYWORD` Eq. (E3, using actual text extraction, *not* `sc["scope"]`) + `CONTINUOUS_BOUNDED` Eq. (E4) + unchanged safety floor Eq. (S4).
   - **Not frozen (diagnostic/obsolete):** logistic `smooth_sla_hours()`, `VERIFIED_AFFECTED_USERS_DIAG`, `BOUNDED_CENTERED_CALIBRATION`, `RAHC`/`CB-RAHC`/`GEOMETRIC`/`RB-GRAHC`/`CENTERED_*`.

2. **Which reported results remain valid?**
   - `semantic_plus_location_subunit` dependency detection (`PR-AUC = 0.7539`, `F1 = 0.7184`, `FPR = 0.3333`).
   - Calibration floor saturation (`95.33%` lex / `100.0%` sem_ctx vs. `0.0%` `EFF_COUNT_ONLY`).
   - Scope keyword-stuffing inflation reduction (`+0.1350` → `+0.0300`, exact text-based match).
   - SLA continuity jump reduction (`0.233335` → `0.000003` at `B = 0.55`, `24h`, `ε = 1e-6`) and upper bound `< 0.70`.
   - Safety-floor preservation (`B = 0.85`, `Critical`) with exact analytical–Python–Node.js parity.

3. **Which results must be corrected or excluded?**
   - **Correct (replace with text-based `corrected_results.csv`):** `uNDCG@5 = 0.9398` (actually `0.8178` under `first_report_text`, `0.9329` under `concat_cluster_text` / `mean_across_cluster`), `PWAcc = 0.8857`, and `HN10` rank `7.00` — all were computed with declared `sc["scope"]` instead of `keyword_scope_prod()`.
   - **Correct / downgrade claim:** `HetNDCG5 = 0.7397` (`+0.0340`, `p_holm = 1.38e-6`) was genuine `CONTINUOUS_BOUNDED` provenance, **not** `smooth_sla_hours()`, but under `first_report_text` it drops to `0.7062` vs. `0.7057` (`+0.0005`, `27/30` ties, `p = 1.0`).
   - **Exclude:** Uniform-12h `p = 4.32e-8` / `p_holm = 3.02e-7` and degenerate `[x, x]` bootstrap CIs; `smooth_sla_hours()` results; real-world effectiveness or underreporting claims; unconstrained `dev`-only argmax claim for `CAPPED_KEYWORD`.

4. **Is the mathematical methodology ready for journal manuscript drafting?**
   - **YES — with explicit disclosures and corrected text-based numbers.** Every production and frozen experimental equation is now exact, unambiguous, analytically verified, and cross-checked between Python and Node.js. The remaining limitations (10 unique synthetic scenarios, 48 fixed sentences, omitted temporal decay in `s_ab^exp`, unavailable structured `subunit` field, `s = u = p`, unclipped `agedScore`, `0.40`-before-`0.60` regex order, and absence of annotated real-world multi-report incidents) are cleanly bounded and ready to be disclosed honestly in the manuscript's Limitations / Threats to Validity section.
