# Final Publication & Deployment Readiness Assessment — QueryDesk HDPS

## 1. Readiness Verdict
- **Ready for IEEE manuscript drafting?** **YES (with strict scope framing).** Frame the paper as a *methodology, structural diagnosis, and controlled synthetic benchmark study*—**not** a real-world deployment evaluation. Use only claims marked *Mathematically established*, *Synthetic experimentally supported*, or *Real-world supported* in `ieee_results_evidence_matrix.md`.
- **Ready for production deployment?** **NO.** Production `BASELINE_HDPS`, `models/Complaint.js`, and MongoDB remain intentionally unchanged until real multi-reporter annotated campus data is collected and evaluated.

## 2. Final Defensible Research Contributions
1. **Structural diagnosis of HDPS calibration floor saturation** (`n_eff / b_raw` scale mismatch, `68.6%–100%` saturation, and algebraic inertness of absolute `λ·n_eff` bounds vs active baseline-relative `λ·n_cal_base` bounds).
2. **Evidence-preserving comparison of 10 historical calibration variants** (raw, RAHC, linear, log-space geometric, RB-GRAHC, centered, shrinkage-centered, bounded-centered), honestly demonstrating that `EFF_COUNT_ONLY` outperforms more complex historical calibration on synthetic hard negatives.
3. **Template-disjoint hard-negative benchmark (`HN01–HN10`)** proving dense embeddings alone measure topical similarity rather than coordination (`PR-AUC 0.297`) while location + subunit context drives discrimination (`PR-AUC 0.754`).
4. **Scope-stuffing and SLA-discontinuity audits** demonstrating exact threshold step jumps (`up to 0.7002` at `24h`), negation/stuffing vulnerabilities in keyword scope, and verified `CONTINUOUS_BOUNDED` + `CAPPED_KEYWORD` mitigations.
5. **Reproducible, privacy-preserving real-world validation kit** (tri-state annotation protocol, anonymized template, proposed `subunitHash` schema, chronological/incident-disjoint split rules).

## 3. Final Experimental Candidate Framework
- **Dependency estimator:** `semantic_plus_location_subunit` (offline `all-MiniLM-L6-v2` + location + optional hashed subunit)
- **Calibration:** `EFF_COUNT_ONLY` (pausing further historical calibration formulas)
- **Scope:** `CAPPED_KEYWORD` (with explicit disclosure of cross-split selection & remaining negation gap)
- **Aging:** `CONTINUOUS_BOUNDED` (`tanh`-saturated continuous SLA interpolation)
- **Safety floor:** Unchanged (`B ≥ 0.85`, level `Critical`)
- **Production default:** `BASELINE_HDPS` (unchanged)

## 4. Remaining Methodological Blockers & Required Real-World Validation
1. **No real multi-reporter ground truth:** Collect at least one full academic term of consent-authorized complaints containing multi-reporter clusters (`n > 1`), resolution timestamps, and post-intake staff incident verification.
2. **Dual-annotator incident-pair labeling:** Annotate all 8 candidate strata with tri-state labels (`SAME_INCIDENT`, `DIFFERENT_INCIDENT`, `INSUFFICIENT_EVIDENCE`), report inter-annotator agreement (`κ`), and evaluate on incident-disjoint / chronological splits.
3. **No structured subunit field in production:** Add optional `facilityCode` and salted `subunitHash` fields only after schema/privacy review.
4. **Negation-aware scope & SLA policy sign-off:** Add negation handling to keyword scope before production use, and obtain stakeholder sign-off on continuous aging allowing older Medium tickets to overtake newer High tickets.
5. **Diverse scenario generator:** Expand synthetic tests beyond fixed 5–6 sentence banks so uniform-age seed repetitions vary textually (`distinct_seed_neff_vectors > 1`).

## 5. Minimum Real-World Dataset Requirements
- **Pairwise dependency evaluation:** Dual-annotated real complaint pairs spanning all 8 strata, split by **incident ID** (zero overlapping incidents across tune/test). Exact minimum count depends on real coordination prevalence, class imbalance, and target CI width—no arbitrary universal constant is guaranteed.
- **Cluster `n_eff` & ranking evaluation:** Multi-report verified clusters across chronological windows with independently adjudicated severity/relevance labels.
- **Population underreporting:** Cannot be estimated from complaint logs alone; requires external denominator data (e.g., independent facility audits or surveys).
