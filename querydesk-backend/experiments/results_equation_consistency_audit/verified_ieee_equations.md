# Verified IEEE Mathematical Equations & Classification — QueryDesk HDPS

> **Audit Status:** All equations below were numerically cross-checked across analytical hand derivations, Python (`run_scope_sla_study.py`, `run_equation_consistency_audit.py`), and production ES Modules (`querydesk-backend/utils/hdps.js`, `querydesk-backend/utils/nlp.js`, `querydesk-backend/utils/constants.js`). Zero new scoring formulas were introduced; zero production files were modified.

---

## 1. Taxonomy: Production vs. Experimental Separation (Task 5)

| Layer | Status | Components / Equations | Source File(s) |
|---|---|---|---|
| **Production Default (`BASELINE_HDPS`)** | Active default (`DEFAULT_MODE = "BASELINE_HDPS"`) | Lexical-temporal dependence $s_{ab}^{\mathrm{prod}}$, raw historical propensity $b_g$, $n_{\mathrm{cal}} = \max(1, n_{\mathrm{eff}}/b_g)$, `PROD_KEYWORD` scope $i_{\mathrm{scope}}^{\mathrm{kw}}$, `STEP_PRODUCTION` SLA aging $A_{\mathrm{step}}$ | `utils/constants.js` (L20, L63–94), `utils/nlp.js` (L29–46, L77–85), `utils/hdps.js` (L242–254, L283–323, L343–365, L447–588) |
| **Frozen Experimental Candidate** | Offline research only (not in production) | `semantic_plus_location_subunit` $s_{ab}^{\mathrm{exp}}$, `EFF_COUNT_ONLY` ($b = 1.0$), `CAPPED_KEYWORD` $i_{\mathrm{scope}}^{\mathrm{cap}}$ (requires text-input clarification; see §4), `CONTINUOUS_BOUNDED` SLA aging $A_{\mathrm{cb}}$ | `experiments/run_context_ranking_audit.py` (L61–114), `experiments/run_scope_sla_study.py` (L48–140) |
| **Shared Equations** | Identical in Production & Experimental | Effective count $n_{\mathrm{eff}}$, crowd impact $i_{\mathrm{crowd}}$, evidence confidence $c$, collective impact $i$, AHP base score $B_{\mathrm{raw}}$ (with $s = u = p$), safety floor ($B \ge 0.85$, $L = \text{Critical}$), unclipped final score $P(t) = B + A(B, \Delta t)$ | `utils/hdps.js` (L314–315, L490–492, L545–573), `experiments/run_scope_sla_study.py` (L126–140) |
| **Diagnostic-Only Calculations** | Must NOT be presented as production or frozen HDPS | Logistic `smooth_sla_hours()`, `VERIFIED_AFFECTED_USERS_DIAG`, `BOUNDED_CENTERED_CALIBRATION`, `[0, 1]`-clipped display scores, `REF_ORACLE`, `staffOverride` | `run_hard_negative_study.py` (L300–309), `run_scope_sla_study.py` (L79–83, L119–121), `utils/hdps.js` (L563–568) |
| **Obsolete / Superseded Experimental Variants** | Excluded from final manuscript claims | Shared-`TEXT_BANK` validation (`results_validation/`), `RAHC_HDPS`, `CONTROLLED_RAHC_HDPS` (linear), `GEOMETRIC_RAHC_HDPS`, `RB_GRAHC_HDPS`, `CENTERED_RAW_HIST`, `CENTERED_EFFECTIVE_HIST`, `SHRINKAGE_CENTERED_*`, `STRUCTURED_FACILITY_COUNT`, `HYBRID_EVIDENCE_BACKED` | `results_validation/`, `results_controlled/`, `results_geometric/`, `results_centered_calibration/` |

---

## 2. Shared Core Equations (Production & Experimental)

### Eq. (S1) — Effective Report Count
$$\bar{\rho} = \begin{cases} 0, & n \le 1 \\ \dfrac{2}{n(n-1)} \displaystyle\sum_{1 \le a < b \le n} s_{ab}, & n \ge 2 \end{cases}, \qquad n_{\mathrm{eff}} = \begin{cases} n, & n \le 1 \\ \dfrac{n}{1 + (n - 1)\bar{\rho}}, & n \ge 2 \end{cases}$$
- Valid ranges: $n \in \mathbb{Z}_{\ge 1}$, $s_{ab} \in [0, 1]$, $\bar{\rho} \in [0, 1]$, $n_{\mathrm{eff}} \in [1, n]$.
- Verified parity: `utils/hdps.js:314–315` and `run_context_ranking_audit.py:112–113`.

### Eq. (S2) — Crowd Impact, Evidence Confidence, and Collective Impact
$$i_{\mathrm{crowd}} = \min\!\left(1,\; \max\!\left(0,\; \frac{\log_2(n_{\mathrm{cal}})}{\log_2(d_{\max})}\right)\right), \qquad c = \frac{n_{\mathrm{eff}}}{n_{\mathrm{eff}} + k_c}$$
$$i = 1 - (1 - i_{\mathrm{scope}})\,(1 - c \cdot i_{\mathrm{crowd}})$$
- Frozen parameters (`utils/constants.js:78–79`): $d_{\max} = 16$, $k_c = 2$.
- Valid ranges: $n_{\mathrm{cal}} \ge 1$, $i_{\mathrm{crowd}} \in [0, 1]$, $c \in (0, 1)$, $i_{\mathrm{scope}} \in [0, 1]$, $i \in [0, 1]$.
- Staff-review trigger (production `utils/hdps.js:494`): $\text{needsReview} = \mathbb{I}[i_{\mathrm{crowd}} \ge 0.45 \land c < 0.65]$.

### Eq. (S3) — AHP Base Score *(Implementation Fact Disclosed)*
$$B_{\mathrm{raw}} = w_s s + w_u u + w_i i = (w_s + w_u)\,p + w_i i = 0.70\,p + 0.30\,i$$
- Weights (`utils/constants.js:87–91`): $w_s = 0.45$, $w_u = 0.25$, $w_i = 0.30$ ($\sum w = 1$).
- Priority scalar mapping (`utils/constants.js:92`): $p \in \{0.20, 0.50, 0.78, 1.00\}$ for $\{\text{Low}, \text{Medium}, \text{High}, \text{Critical}\}$ (default `Medium = 0.50`).
- **Disclosure (`utils/hdps.js:546–548`):** Both `severity` and `urgency` are assigned the same scalar `PRIORITY_SCORES[priority]`, so $w_s s + w_u u \equiv 0.70 p$ in production and all offline studies.

### Eq. (S4) — Discrete Priority Level & Unchanged Safety Floor
$$L(B) = \begin{cases} \text{Critical}, & B \ge 0.80 \\ \text{High}, & 0.55 \le B < 0.80 \\ \text{Medium}, & 0.30 \le B < 0.55 \\ \text{Low}, & B < 0.30 \end{cases}$$
$$\mathrm{safetyFlagged} = \mathbb{I}\!\left[\text{priority} = \text{Critical} \;\lor\; \text{matches } \texttt{fire|shock|danger|harass|injury|unsafe|gas leak}\right]$$
$$B = \begin{cases} \max(B_{\mathrm{raw}},\, 0.85), & \mathrm{safetyFlagged} = 1 \\ B_{\mathrm{raw}}, & \mathrm{safetyFlagged} = 0 \end{cases}, \qquad L = \begin{cases} \text{Critical}, & \mathrm{safetyFlagged} = 1 \\ L(B), & \mathrm{safetyFlagged} = 0 \end{cases}$$
- Verified: `utils/hdps.js:522–560`, `utils/nlp.js:10,43–46`, `run_scope_sla_study.py:132–134`.
- Note: Production `computeAgedScore()` (L563–568) also allows an explicit staff `override` after the safety floor; offline experiments do not trigger it.

### Eq. (S5) — Unclipped Final Priority Score
$$P(t) = B + A(B, \Delta t), \qquad \Delta t = \max(0, t - t_0)$$
- **Unclipped:** $P(t) \in [0, \infty)$ for `STEP_PRODUCTION` and $P(t) \in [0, B + 0.70)$ for `CONTINUOUS_BOUNDED`. Do **not** describe $P(t)$ as bounded to $[0, 1]$.

---

## 3. Production-Specific Equations (`BASELINE_HDPS`)

### Eq. (P1) — Lexical-Temporal Pairwise Dependence
$$\mathrm{sim}_{\mathrm{lex}}(a,b) = \begin{cases} 0, & x_a = \emptyset \text{ or } x_b = \emptyset \\ 1, & \mathrm{norm}(x_a) = \mathrm{norm}(x_b) \\ \dfrac{|W(x_a) \cap W(x_b)|}{\min(|W(x_a)|, |W(x_b)|)}, & \text{otherwise (with } |W|>0\text{)} \end{cases}$$
$$s_{ab}^{\mathrm{prod}} = \mathrm{sim}_{\mathrm{lex}}(x_a, x_b) \cdot \exp\!\left(-\frac{|t_a - t_b|}{\tau}\right), \qquad \tau = 24\text{ h}$$
- Tokens $W(x)$: lowercase words split on `/\W+/` with length $> 3$ (`utils/nlp.js:29–41`; `utils/hdps.js:299–302`).

### Eq. (P2) — Raw Historical Empirical-Bayes Propensity & Calibrated Count
$$y_g = \frac{1}{m_g}\sum_{i \in \mathcal{H}_g} n_i, \qquad \bar{y} = \begin{cases} \dfrac{1}{M}\sum_{i \in \mathcal{H}} n_i, & M > 0 \\ 1, & M = 0 \end{cases}$$
$$b_g = \max\!\left(10^{-6},\; \begin{cases} \dfrac{m_g y_g + k \bar{y}}{m_g + k}, & m_g > 0 \land y_g > 0 \\ \bar{y}, & m_g = 0 \end{cases}\right), \qquad n_{\mathrm{cal}}^{\mathrm{prod}} = \max\!\left(1,\; \frac{n_{\mathrm{eff}}}{b_g}\right)$$
- Prior strength (`utils/constants.js:77`): $k = 5$. Verified: `utils/hdps.js:242–254, 358–361, 467–468`.

### Eq. (P3) — Production Keyword Scope (`PROD_KEYWORD`)
$$i_{\mathrm{scope}}^{\mathrm{kw}}(t, \mathrm{cat}) = \begin{cases} 0.70, & \texttt{campus|entire|all students|all blocks|whole|everyone} \\ 0.40, & \texttt{block|floor|hall|section|library|mess|kitchen|hostel|route|lab} \\ 0.60, & \texttt{(\textbackslash d\{2,\})\textbackslash s*(students|people|residents|users)} \\ 0.15, & \texttt{room\textbackslash s*\textbackslash d+|my |single} \\ 0.35, & \mathrm{cat} \in \{\text{Infrastructure}, \text{Mess}, \text{Transport}\} \\ 0.25, & \text{otherwise} \end{cases}$$
- **Verified rule-order fact (`utils/nlp.js:79–84`):** Evaluated sequentially; the `0.40` rule fires **before** the `0.60` rule (e.g., `"Block A water leak affecting 50 students"` returns `0.40`, verified identically in JS and Python).

### Eq. (P4) — Production Step-SLA Aging (`STEP_PRODUCTION`)
$$A_{\mathrm{step}}(L, \Delta t) = \lambda_{\mathrm{age}} \cdot \frac{\Delta t}{\mathrm{SLA}(L)}, \qquad \lambda_{\mathrm{age}} = 0.35$$
- Step SLA map (`utils/constants.js:20`): `Critical = 8`, `High = 24`, `Medium = 72`, `Low = 120` h.
- Discontinuity verified at $B = 0.55$, $\Delta t = 24$ h, $\varepsilon = 10^{-6}$: jump $= \mathbf{0.233335}$.

---

## 4. Frozen Experimental Candidate Equations

> **Freeze Scope:** These equations define the *offline research candidate* only and do **not** replace `BASELINE_HDPS` in production.

### Eq. (E1) — Context-Aware Semantic Dependence (`semantic_plus_location_subunit`)
$$\mathrm{sim}_{\mathrm{sem}}(a,b) = \mathrm{clip}(\mathbf{e}_a^\top \mathbf{e}_b, 0, 1)$$
$$f_{\mathrm{loc}}(a,b) = \begin{cases} 1.0, & \mathrm{loc}_a = \mathrm{loc}_b \\ 0.25, & \mathrm{loc}_a \neq \mathrm{loc}_b \end{cases}, \qquad f_{\mathrm{unit}}(a,b) = \begin{cases} 0.20, & u_a \neq \varnothing \land u_b \neq \varnothing \land u_a \neq u_b \\ 1.0, & \text{otherwise} \end{cases}$$
$$s_{ab}^{\mathrm{exp}} = \mathrm{sim}_{\mathrm{sem}}(a,b) \cdot f_{\mathrm{loc}}(a,b) \cdot f_{\mathrm{unit}}(a,b)$$
- Embeddings: L2-normalized `sentence-transformers/all-MiniLM-L6-v2` (384-dim, local offline).
- **Explicit disclosure:** Omits temporal decay $\exp(-|t_a - t_b|/\tau)$. Unit token $u_a$ is regex-extracted from complaint text (`run_hard_negative_study.py:274–277`); `models/Complaint.js` has no structured `subunit` field.

### Eq. (E2) — Effective-Count-Only Aggregation (`EFF_COUNT_ONLY`)
$$b_{\mathrm{eff\text{-}only}} = 1.0, \qquad n_{\mathrm{cal}}^{\mathrm{ECO}} = \max\!\left(1,\; \frac{n_{\mathrm{eff}}}{1.0}\right) = n_{\mathrm{eff}}$$
- Verified: `run_scope_sla_study.py:117–118`. Zero floor saturation (`floor_activation_pct = 0.0%`).

### Eq. (E3) — Corroboration-Capped Keyword Scope (`CAPPED_KEYWORD`)
$$i_{\mathrm{scope}}^{\mathrm{cap}}(x, \mathrm{cat}, n_{\mathrm{eff}}) = \begin{cases} \min\!\big(i_{\mathrm{scope}}^{\mathrm{kw}}(x, \mathrm{cat}),\; 0.35\big), & n_{\mathrm{eff}} < 2.0 \\ \min\!\big(i_{\mathrm{scope}}^{\mathrm{kw}}(x, \mathrm{cat}),\; 0.50\big), & n_{\mathrm{eff}} \ge 2.0 \end{cases}$$
- **Critical Provenance Note:** In `run_scope_sla_study.py:66–67`, `i_scope^kw` was bypassed in favor of scenario-declared `sc["scope"]` during ranking evaluation (`0.9398`). The manuscript must use the text-extracted form above and report the corrected text-based evaluation (`corrected_results.csv`).

### Eq. (E4) — Continuous Bounded SLA Aging (`CONTINUOUS_BOUNDED`)
$$\mathrm{SLA}_{\mathrm{cont}}(B) = \mathrm{interp}\!\big(B;\; [0.0, 0.20, 0.50, 0.78, 1.0],\; [120, 120, 72, 24, 8]\big)$$
$$A_{\mathrm{cb}}(B, \Delta t) = 2\lambda_{\mathrm{age}} \cdot \tanh\!\left(\frac{\Delta t}{2 \cdot \mathrm{SLA}_{\mathrm{cont}}(B)}\right), \qquad \lambda_{\mathrm{age}} = 0.35$$
- Continuous across all $B$ (jump at $B = 0.55$, $\Delta t = 24$ h, $\varepsilon = 10^{-6}$ is $3 \times 10^{-6}$, smooth linear slope only), strictly monotone in $\Delta t \ge 0$, bounded above by $2\lambda_{\mathrm{age}} = 0.70$.
- **Provenance confirmed:** This exact equation (NOT `smooth_sla_hours()`) produced `HetNDCG5 = 0.7397` under declared scope and `0.7062` under `first_report_text`.

---

## 5. Numerical Cross-Verification Summary (Task 3)

| Test Case | Hand Derivation | Python | Node.js (`utils/hdps.js` / `nlp.js`) | Match |
|---|---:|---:|---:|---|
| `n_eff` (4 reports, `meanRho = 0.6`) | `1.428571` | — | — | Analytical ref |
| `copyScores` (2 identical reports, `dt=12h`, `tau=24h`) | `rho=0.606531`, `nEff=1.244919` | — | `rho=0.606531`, `nEff=1.244919` | ✅ Exact |
| `EFF_COUNT_ONLY` (`nEff=4`, `iScope=0.35`, `High`, `dt=24h`) | `impact=0.566667`, `base=0.716000`, `SLA_cont=34.971429`, `A_cb=0.231193` | `impact=0.566667`, `base=0.716000`, `SLA_cont=34.971429`, `A_cb=0.231193` | `impact=0.566667`, `base=0.716000`, `agedStep=1.066000` (unclipped) | ✅ Exact |
| Safety floor (`Low`, `iScope=0.15`, `nEff=1`, `safety=True`, `dt=12h`) | `base=0.850000`, `SLA_cont=18.909091`, `A_cb=0.214949` | `base=0.850000`, `level=Critical`, `SLA_cont=18.909091`, `A_cb=0.214949` | `base=0.850000`, `level=Critical`, `agedStep=1.375000` (unclipped) | ✅ Exact |
| Regex precedence (`"Block A water leak affecting 50 students"`, `Hostel`) | `0.40` (current rule order) | `0.40` | `0.40` | ✅ Exact (`0.40` fires before `0.60`) |
| Keyword stuffing (`""` vs `"URGENT whole campus everyone..."`, `nEff=1`) | `PROD=+0.1350`, `CAPPED=+0.0300` | `PROD=+0.1350`, `CAPPED=+0.0300` | `clean=0.25`, `stuffed=0.70` → `+0.1350` | ✅ Exact |
