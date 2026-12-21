# Research Methodology & Integrity Disclosure

## 1. Core Formulas (Unmodified)

- `s_ab = sim(x_a, x_b) × exp(−|t_a − t_b| / τ)` (`τ = 24h`, overlap similarity on lowercased words `> 3` chars)
- `ρ̄ = mean_{a<b}(s_ab)`
- `n_eff = n / [1 + (n − 1) × ρ̄]`
- `b_g = (m_g × y_g + k × ȳ) / (m_g + k)` (cold start `m_g = 0` → `b_g = ȳ`, `k = 5`)
- `n_cal = max(1, n_eff / b_g)`
- `i_crowd = min(1, max(0, log₂(n_cal) / log₂(d_max)))` (`d_max = 16`)
- `c = n_eff / (n_eff + k_c)` (`k_c = 2`)
- `i = 1 − (1 − i_scope) × (1 − c × i_crowd)`
- `B_raw = 0.45·severity + 0.25·urgency + 0.30·i`
- Safety override: if `safetyFlagged`, `B = max(B_raw, 0.85)`, `L = Critical`
- `P(t) = B + λ × (t − t₀) / SLA(L)` (`λ = 0.35`, `SLA = {Critical: 8, High: 24, Medium: 72, Low: 120}` h)

## 2. Precision Policy (Phase 1 Fix)

- Internal computation uses full **IEEE-754 double precision** with zero intermediate rounding.
- Storage, API JSON, CSV, and XLSX outputs serialize continuous metrics to **6 decimal places**.
- Automated validation enforces `tolerance = 1e-5` (eliminating the `0.00107` drift previously observed on `S2`).

## 3. Group Classification Fix (Phase 2)

- `detectGroup()` now evaluates specific buildings/facilities first, then specific services (`Transport`, `Academic Block`), then generic outdoor words (`gate`, `road`, `streetlight`, `campus`), and finally category fallback.
- Regression-tested on `QD-1004` (`Transport`, previously misclassified as `Campus Grounds`) and 8 additional ambiguous cases.
- Known heuristic limitation retained: `estimateScopeImpact()` still matches `campus` on `QD-1004` (`0.7`); documented transparently.

## 4. Strict Data-Origin Separation

- **Live MongoDB (`research_outputs/post_migration_live/`):** 13 migrated application records (`0` missing HDPS fields, backup at `research_outputs/backups/`). All 13 clusters remain **unverified singletons (`verified = false`)** — no historical correlations or propensities were fabricated.
- **Expanded Synthetic Benchmark (`research_outputs/expanded_benchmark/`):** 30 deterministic Mulberry32 trials (`seeds 1001–1030`), `60` warm-up verified problems + `120` evaluation arrivals per trial. Evaluated for mechanism verification only; **never** presented as real-world campus evidence.
- **H1 Gap:** Expert multi-annotator ground-truth impact ratings are not yet collected.
