# QueryDesk HDPS — Exact Mathematical Equations (IEEE Reference)

> **Integrity Notice:** Every equation below was extracted verbatim from the inspected source files without introducing new formulas, inferring missing equations, or modifying any existing file. Each equation is labeled **Production** (currently active default `BASELINE_HDPS`) or **Experimental Candidate** (frozen offline research framework: `semantic_plus_location_subunit` + `EFF_COUNT_ONLY` + `CAPPED_KEYWORD` + `CONTINUOUS_BOUNDED` + unchanged safety floor).

---

## 1. Existing `BASELINE_HDPS` Scoring (Production Default)

- **Classification:** Production (`DEFAULT_MODE = "BASELINE_HDPS"`)
- **Source files & functions:**
  - `querydesk-backend/utils/constants.js` (`HDPS_CONFIG`, lines 63–94; `SLA_HOURS`, line 20)
  - `querydesk-backend/utils/hdps.js`: `computeHistoricalPropensityStats()` (lines 242–254), `computeCopyScores()` (lines 283–323), `computePropensity()` (lines 343–360+), `computeCalibratedImpact()` (lines 447–517), `levelFromScore()` (lines 522–527), `computeAgedScore()` (lines 536–588)

### 1.1 Historical Group Reporting Mean & Empirical Bayes Propensity

$$y_g = \frac{1}{m_g}\sum_{i \in \mathcal{H}_g} n_i, \qquad \bar{y} = \begin{cases} \dfrac{1}{M}\sum_{i \in \mathcal{H}} n_i, & M > 0 \\ 1, & M = 0 \end{cases}$$

$$b_g = \max\!\left(10^{-6},\; \begin{cases} \dfrac{m_g y_g + k \bar{y}}{m_g + k}, & m_g > 0 \text{ and } y_g > 0 \\ \bar{y}, & m_g = 0 \end{cases}\right)$$

- **Variables & ranges:**
  - $\mathcal{H}$: eligible staff-verified clusters (`status = "confirmed"`, `verified = true`), excluding target cluster ID and clusters/reports after `cutoffDate`; $M = |\mathcal{H}| \in \mathbb{Z}_{\ge 0}$
  - $\mathcal{H}_g \subseteq \mathcal{H}$: verified clusters belonging to group $g$; $m_g = |\mathcal{H}_g| \in \mathbb{Z}_{\ge 0}$
  - $n_i \in \mathbb{Z}_{\ge 1}$: raw report count in verified cluster $i$
  - $y_g \in [1, \infty)$ (or `null` when $m_g = 0$): raw historical mean for group $g$
  - $\bar{y} \in [1, \infty)$: campus-wide raw historical mean (`1` when $M = 0$ or invalid)
  - $k$: empirical Bayes prior strength (**default `k = 5`**, range $[0, \infty)$)
  - $b_g \in [10^{-6}, \infty)$: shrunk historical propensity proxy (rounded to 6 decimals)

### 1.2 Calibrated Report Count, Crowd Impact, Evidence Confidence, and Collective Impact

$$n_{\mathrm{cal}} = \max\!\left(1,\; \frac{n_{\mathrm{eff}}}{b_g}\right)$$

$$i_{\mathrm{crowd}} = \min\!\left(1,\; \max\!\left(0,\; \frac{\log_2(n_{\mathrm{cal}})}{\log_2(d_{\max})}\right)\right)$$

$$c = \frac{n_{\mathrm{eff}}}{n_{\mathrm{eff}} + k_c}$$

$$i = 1 - (1 - i_{\mathrm{scope}})(1 - c \cdot i_{\mathrm{crowd}})$$

- **Variables & ranges:**
  - $n_{\mathrm{eff}} \in [1, n]$: effective report count (Section 3)
  - $n_{\mathrm{cal}} \in [1, \infty)$: calibrated report count
  - $d_{\max}$: crowd-impact normalization parameter (**default `d_max = 16`**, enforced $\ge 2$)
  - $k_c$: evidence-confidence parameter (**default `k_c = 2`**, enforced $\ge 10^{-6}$)
  - $i_{\mathrm{crowd}} \in [0, 1]$, $c \in (0, 1)$, $i_{\mathrm{scope}} \in [0, 1]$, $i \in [0, 1]$
- **Note (staff verification routing, `computeCalibratedImpact()`, line 494):** $\text{needsReview} = \mathbb{I}\!\left[i_{\mathrm{crowd}} \ge 0.45 \;\land\; c < 0.65\right]$ (`REVIEW_IMPACT_THRESHOLD = 0.45`, `REVIEW_CONFIDENCE_THRESHOLD = 0.65`).

### 1.3 Production Base Score, Discrete Priority Level, and Step-SLA Aging

$$B_{\mathrm{raw}} = w_s s + w_u u + w_i i$$

$$L(B) = \begin{cases} \text{Critical}, & B \ge 0.80 \\ \text{High}, & 0.55 \le B < 0.80 \\ \text{Medium}, & 0.30 \le B < 0.55 \\ \text{Low}, & B < 0.30 \end{cases}$$

$$P_{\mathrm{base}}(t) = B + \lambda_{\mathrm{age}} \cdot \frac{\max(0, t - t_0)}{\mathrm{SLA}(L(B))}$$

- **Parameters & ranges:**
  - AHP weights (`AHP_WEIGHTS`): $w_s = 0.45$, $w_u = 0.25$, $w_i = 0.30$ ($\sum w = 1$)
  - Priority mapping (`PRIORITY_SCORES`): `Low = 0.2`, `Medium = 0.5`, `High = 0.78`, `Critical = 1.0`
  - **Code fact (`utils/hdps.js`, lines 546–548):** $s = u = \text{PRIORITY\_SCORES}[\text{priority}]$ (default `Medium = 0.5`)
  - Aging weight (`AGING_LAMBDA`): $\lambda_{\mathrm{age}} = 0.35$
  - Step SLA hours (`SLA_HOURS`): `Critical = 8`, `High = 24`, `Medium = 72`, `Low = 120` (hours)
  - $t - t_0 \in [0, \infty)$: elapsed hours since `createdAt`; $P_{\mathrm{base}}(t) \in [0, \infty)$ (**unclipped**)

---

## 2. Report Dependency Estimation

### 2.A Production: Lexical-Temporal Dependence (`BASELINE_HDPS`)

- **Classification:** Production
- **Source files & functions:**
  - `querydesk-backend/utils/nlp.js`: `wordSet()` (line 29), `similarity()` (lines 31–41)
  - `querydesk-backend/utils/hdps.js`: `computeCopyScores()` (lines 283–323)

$$\mathrm{sim}_{\mathrm{lex}}(a, b) = \begin{cases} 0, & x_a = \emptyset \text{ or } x_b = \emptyset \\ 1, & \mathrm{norm}(x_a) = \mathrm{norm}(x_b) \\ \dfrac{|W(x_a) \cap W(x_b)|}{\min(|W(x_a)|, |W(x_b)|)}, & \text{otherwise (with } |W| > 0\text{)} \end{cases}$$

$$s_{ab}^{\mathrm{prod}} = \mathrm{sim}_{\mathrm{lex}}(x_a, x_b) \cdot \exp\!\left(-\frac{|t_a - t_b|}{\tau}\right)$$

- **Variables & parameters:**
  - $x_a$: trimmed concatenation `title + " " + description`
  - $W(x)$: unique lowercase word tokens split by `/\W+/` with length $> 3$
  - $\tau$: temporal decay constant (**default `TAU_HOURS = 24` h**, enforced $\ge 10^{-6}$)
  - $\mathrm{sim}_{\mathrm{lex}}(a, b) \in [0, 1]$, $s_{ab}^{\mathrm{prod}} \in [0, 1]$

### 2.B Experimental Candidate: `semantic_plus_location_subunit`

- **Classification:** Experimental Candidate (NOT in production `utils/hdps.js` or `utils/nlp.js`)
- **Source files & functions:**
  - `querydesk-backend/experiments/run_context_ranking_audit.py`: `pair_score()` (lines 61–84), `eval_cluster_pairs()` (lines 97–114)
  - `querydesk-backend/experiments/run_hard_negative_study.py`: `extract_unit_token()` (lines 274–277)

$$\mathrm{sim}_{\mathrm{sem}}(a, b) = \mathrm{clip}\!\left(\mathbf{e}_a^\top \mathbf{e}_b,\; 0,\; 1\right)$$

$$f_{\mathrm{loc}}(a, b) = \begin{cases} 1.0, & \mathrm{loc}_a = \mathrm{loc}_b \\ 0.25, & \mathrm{loc}_a \neq \mathrm{loc}_b \end{cases}$$

$$f_{\mathrm{unit}}(a, b) = \begin{cases} 0.20, & u_a \neq \varnothing \;\land\; u_b \neq \varnothing \;\land\; u_a \neq u_b \\ 1.0, & \text{otherwise} \end{cases}$$

$$s_{ab}^{\mathrm{exp}} = \mathrm{sim}_{\mathrm{sem}}(a, b) \cdot f_{\mathrm{loc}}(a, b) \cdot f_{\mathrm{unit}}(a, b)$$

- **Variables & parameters:**
  - $\mathbf{e}_a \in \mathbb{R}^{384}$: L2-normalized embedding from `sentence-transformers/all-MiniLM-L6-v2` (`local_files_only=True`)
  - $\mathrm{loc}_a$: complaint facility/group string
  - $u_a$: regex-extracted unit token `/(room|desk|chair|bench|stool|sink|bay|table|suite|cabin) (\w+)/` (absent as a structured field in `models/Complaint.js`)
  - **Explicit note:** No temporal decay term $\exp(-|t_a - t_b|/\tau)$ is multiplied in `semantic_plus_location_subunit`.
  - Valid range: $s_{ab}^{\mathrm{exp}} \in [0, 1]$

---

## 3. Effective Report Count

- **Classification:** Shared formula — **Production** (using $s_{ab}^{\mathrm{prod}}$) and **Experimental Candidate** (using $s_{ab}^{\mathrm{exp}}$)
- **Source files & functions:**
  - Production: `querydesk-backend/utils/hdps.js`, `computeCopyScores()` (lines 314–315)
  - Experimental: `querydesk-backend/experiments/run_context_ranking_audit.py`, `eval_cluster_pairs()` (lines 112–113)

$$\bar{\rho} = \begin{cases} 0, & n \le 1 \\ \dfrac{2}{n(n - 1)} \sum_{1 \le a < b \le n} s_{ab}, & n \ge 2 \end{cases}$$

$$n_{\mathrm{eff}} = \begin{cases} n, & n \le 1 \\ \dfrac{n}{1 + (n - 1)\bar{\rho}}, & n \ge 2 \end{cases}$$

- **Variables & ranges:**
  - $n \in \mathbb{Z}_{\ge 1}$: number of reports in the cluster
  - $\bar{\rho} \in [0, 1]$: mean pairwise dependence score
  - $n_{\mathrm{eff}} \in [1, n]$ (rounded to 6 decimals in production)

---

## 4. `EFF_COUNT_ONLY` Aggregation

- **Classification:** Experimental Candidate (also implemented as ablation variant `M2_neff_only`)
- **Source files & functions:**
  - `querydesk-backend/utils/hdps.js`: `scoreAblationVariant()` (`variant === "M2_neff_only"`, line 701 area)
  - `querydesk-backend/experiments/run_scope_sla_study.py`: `score_item()` (`calib == "EFF_COUNT_ONLY"`, lines 117–118)

$$b_{\mathrm{eff\text{-}only}} = 1.0, \qquad n_{\mathrm{cal}}^{\mathrm{ECO}} = \max\!\left(1,\; \frac{n_{\mathrm{eff}}}{1.0}\right) = n_{\mathrm{eff}}$$

- **Variables & ranges:** $n_{\mathrm{eff}} \in [1, n]$, $n_{\mathrm{cal}}^{\mathrm{ECO}} \in [1, n]$ (floor is never strictly triggered because $n_{\mathrm{eff}} \ge 1$).
- Subsequent $i_{\mathrm{crowd}}$, $c$, and $i$ reuse the exact formulas in Section 1.2 with $n_{\mathrm{cal}} = n_{\mathrm{cal}}^{\mathrm{ECO}}$.

---

## 5. `CAPPED_KEYWORD` Scope Estimation

- **Classification:** Experimental Candidate (production uses `PROD_KEYWORD` via `estimateScopeImpact()` in `utils/nlp.js`, lines 77–85)
- **Source file & function:** `querydesk-backend/experiments/run_scope_sla_study.py`: `keyword_scope_prod()` (lines 48–61) and `compute_scope()` (lines 64–76)

### 5.1 Production Keyword Scope (`PROD_KEYWORD`)

$$i_{\mathrm{scope}}^{\mathrm{kw}}(t, \mathrm{cat}) = \begin{cases} 0.70, & \text{matches } \texttt{campus|entire|all students|all blocks|whole|everyone} \\ 0.40, & \text{matches } \texttt{block|floor|hall|section|library|mess|kitchen|hostel|route|lab} \\ 0.60, & \text{matches } \texttt{(\textbackslash d\{2,\}) (students|people|residents|users)} \\ 0.15, & \text{matches } \texttt{room \textbackslash d+|my |single} \\ 0.35, & \mathrm{cat} \in \{\text{Infrastructure}, \text{Mess}, \text{Transport}\} \\ 0.25, & \text{otherwise} \end{cases}$$

*(Evaluated sequentially top-to-bottom; first match returns. Note: `0.40` rule precedes `0.60` rule in code.)*

### 5.2 Experimental `CAPPED_KEYWORD`

$$i_{\mathrm{scope}}^{\mathrm{cap}} = \begin{cases} \min\!\left(i_{\mathrm{scope}}^{\mathrm{raw}},\; 0.35\right), & n_{\mathrm{eff}} < 2.0 \\ \min\!\left(i_{\mathrm{scope}}^{\mathrm{raw}},\; 0.50\right), & n_{\mathrm{eff}} \ge 2.0 \end{cases}$$

- **Variables & ranges:** $i_{\mathrm{scope}}^{\mathrm{raw}} \in [0, 1]$, $n_{\mathrm{eff}} \in [1, n]$, $i_{\mathrm{scope}}^{\mathrm{cap}} \in [0, 0.50]$.
- **See Section 9 (Inconsistency #1):** in `run_scope_sla_study.py`, `raw_kw` is read from `sc["scope"]`, not `kw_from_text`.

---

## 6. `CONTINUOUS_BOUNDED` SLA Aging

- **Classification:** Experimental Candidate (production uses `STEP_PRODUCTION`, Section 1.3)
- **Source file & function:** `querydesk-backend/experiments/run_scope_sla_study.py`: `compute_aging()` (lines 93–109)

$$\mathrm{SLA}_{\mathrm{cont}}(B) = \mathrm{interp}\!\Big(B;\; [0.0, 0.20, 0.50, 0.78, 1.0],\; [120, 120, 72, 24, 8]\Big)$$

$$A_{\mathrm{cb}}(B, t - t_0) = \left(2 \lambda_{\mathrm{age}}\right) \cdot \tanh\!\left(\frac{\max(0, t - t_0)}{2 \cdot \mathrm{SLA}_{\mathrm{cont}}(B)}\right)$$

- **Parameters & ranges:**
  - $\mathrm{interp}$: piecewise linear interpolation, clamped to endpoints (`120` h for $B \le 0.20$, `8` h for $B \ge 1.0$)
  - $\lambda_{\mathrm{age}} = 0.35 \implies 2\lambda_{\mathrm{age}} = 0.70$
  - $\mathrm{SLA}_{\mathrm{cont}}(B) \in [8, 120]$ h (continuous, monotone non-increasing in $B$)
  - $A_{\mathrm{cb}}(B, \Delta t) \in [0, 0.70)$ (strictly monotone increasing in $\Delta t \ge 0$; bounded above by `0.70` as $\Delta t \to \infty$)

---

## 7. Safety-Floor Application

- **Classification:** Shared rule — **Production** and **Experimental Candidate** (unchanged)
- **Source files & functions:**
  - Production: `querydesk-backend/utils/hdps.js`, `computeAgedScore()` (lines 553–560) and `utils/nlp.js`, `isSafetyFlagged()` (lines 43–46)
  - Experimental: `querydesk-backend/experiments/run_scope_sla_study.py`, `score_item()` (lines 132–134)

$$\mathrm{safetyFlagged} = \mathbb{I}\!\left[\text{priority} = \text{Critical} \;\lor\; \text{matches } \texttt{fire|shock|danger|harass|injury|unsafe|gas leak}\right]$$

$$B = \begin{cases} \max\!\left(B_{\mathrm{raw}},\; B_{\mathrm{safety}}\right), & \mathrm{safetyFlagged} = 1 \\ B_{\mathrm{raw}}, & \mathrm{safetyFlagged} = 0 \end{cases}$$

$$L = \begin{cases} \text{Critical}, & \mathrm{safetyFlagged} = 1 \\ L(B), & \mathrm{safetyFlagged} = 0 \end{cases}$$

- **Parameters & ranges:** $B_{\mathrm{safety}} = 0.85$ (`SAFETY_SCORE_FLOOR`), `SAFETY_PRIORITY_FLOOR = "Critical"`, $B \in [0.85, \infty)$ when safety-flagged.
- **Note (production manual override, `utils/hdps.js`, lines 563–568):** If `override.active === true`, staff override replaces `priorityLevel` and/or `baseScore` **after** the safety floor check.

---

## 8. Final Priority Score

### 8.A Production (`BASELINE_HDPS`)

$$P_{\mathrm{prod}}(t) = B + \lambda_{\mathrm{age}} \cdot \frac{\max(0, t - t_0)}{\mathrm{SLA}(L)}$$

- Source: `querydesk-backend/utils/hdps.js`, `computeAgedScore()` (lines 570–573). Unclipped; range $[0, \infty)$.

### 8.B Frozen Experimental Candidate (`E_EFF_PLUS_CAPPED_AND_CONT`)

$$P_{\mathrm{exp}}(t) = B_{\mathrm{exp}} + 2\lambda_{\mathrm{age}} \cdot \tanh\!\left(\frac{\max(0, t - t_0)}{2 \cdot \mathrm{SLA}_{\mathrm{cont}}(B_{\mathrm{exp}})}\right)$$

where $B_{\mathrm{exp}}$ substitutes $s_{ab}^{\mathrm{exp}}$ (Section 2.B), $n_{\mathrm{cal}} = n_{\mathrm{eff}}$ (Section 4), $i_{\mathrm{scope}}^{\mathrm{cap}}$ (Section 5.2), and the unchanged safety floor (Section 7).
- Source: `querydesk-backend/experiments/run_scope_sla_study.py`, `score_item()` (lines 112–140). Unclipped; range $[0, B_{\mathrm{exp}} + 0.70)$.

---

## 9. Verified Inconsistencies Between Implementation and Experiment Reports

1. **Unused `kw_from_text` in `run_scope_sla_study.py` (lines 66–67):** `compute_scope()` computes `kw_from_text = keyword_scope_prod(text, ...)` but discards it and sets `raw_kw = float(sc["scope"])` (scenario's manually declared scope). By contrast, `scope_robustness.csv` and `run_final_ieee_audit.py` call `keyword_scope_prod()` directly on text.
2. **Two distinct smooth-SLA formulas across scripts:**
   - `run_hard_negative_study.py` (`smooth_sla_hours()`, lines 300–309) uses a logistic transition centered at `LEVEL_THRESHOLDS = [0.30, 0.55, 0.80]` with width `w = 0.025`.
   - `run_scope_sla_study.py` (`compute_aging()`, lines 102, 106) uses piecewise linear interpolation anchored at `PRIORITY_SCORES = [0.20, 0.50, 0.78, 1.0]`. These two curves must **not** be conflated.
3. **`urgency` identical to `severity` in code (`utils/hdps.js`, lines 546–548):** Although `AHP_WEIGHTS` lists `severity = 0.45` and `urgency = 0.25` separately, both receive the same scalar `PRIORITY_SCORES[priority]`, making their combined contribution identically $0.70 \cdot p$.
4. **Unclipped `agedScore` in production vs. clipped diagnostic reports:** Production `computeAgedScore()` (line 573) does **not** clip $P(t)$ to $[0, 1]$; any $[0, 1]$-clipped score appearing in audit CSVs (`final_clipped_diag`, `clipped_01_*`) is a diagnostic only.
5. **Regex ordering in `estimateScopeImpact()` (`utils/nlp.js`, lines 80–81):** The `0.40` block/floor/hall rule executes **before** the `0.60` `(\d{2,}) (students|people|...)` rule, so a text matching both returns `0.40`, not `0.60`.
6. **Subunit token & missing temporal decay in experimental estimator:** Production `utils/nlp.js` and `models/Complaint.js` have **no** `subunit` field or `extract_unit_token()`. Experimental `semantic_plus_location_subunit` uses a single `text` field and omits `exp(-|t_a - t_b| / tau)`.
7. **Seed-level effective count invariance under uniform age:** Because `semantic_plus_location_subunit` omits temporal decay and samples from fixed 5–6 sentence pools, `distinct_seed_neff_vectors = 1` across all 30 test seeds (`ndcg5_sd = 0.0` at uniform `12h` aging).
