# Expanded Synthetic Dataset Validation Report — QueryDesk (1,000 Complaints / 200 Incidents)

> **Synthetic Data Disclosure:** All 1,000 complaints, 200 incidents, timestamps, and anonymous reporter IDs are **100% synthetic** (`is_synthetic = True`, seed `42`). All `ground_truth_priority` and `ground_truth_scope` labels are **synthetic scenario-design labels** — not human-verified real-world annotations — and were assigned strictly by the documented policy independent of model output and raw complaint count.

## 1. Automated Validation Checks

| Check | Status | Observed Value |
|---|---|---|
| Exactly 1,000 complaints | ✅ PASS | `1000` |
| Exactly 200 unique incident IDs | ✅ PASS | `200` |
| No duplicate complaint IDs | ✅ PASS | `0` |
| No exact duplicate descriptions | ✅ PASS | `0` |
| Valid ISO-8601 timestamps | ✅ PASS | `0` |
| All required non-empty fields present | ✅ PASS | `0` |
| Zero incident-level split leakage | ✅ PASS | `0` |
| Split sizes 140 / 30 / 30 incidents | ✅ PASS | `{'test': 30, 'validation': 30, 'train': 140}` |
| All 4 priority classes represented | ✅ PASS | `{'Critical': 21, 'Medium': 81, 'Low': 36, 'High': 62}` |
| Both singleton & multi-report incidents present | ✅ PASS | `min=1, max=9` |
| Cluster sizes strictly within [1, 9] | ✅ PASS | `[1, 9]` |
| Zero PII detected (email/10-digit phone) | ✅ PASS | `0` |
| Zero ground-truth fields in model_inputs.csv | ✅ PASS | `[]` |

**Overall validation result:** **ALL 13 CHECKS PASSED**

## 2. Ground-Truth Annotation Policy

- `ground_truth_scope` ∈ `[0.15, 0.70]`: assigned from scenario design (e.g., `0.15` for local `unsupported_population_claim` despite exaggerated text, `0.20` for `negated_scope`, `0.55–0.70` for widespread Transport/Network/Mess disruptions).
- `ground_truth_priority`:
  - If `safety_risk = True` → `Critical` (independent of complaint count `n`).
  - Otherwise compute `policy_index = 0.45 * sev + 0.30 * urg + 0.25 * imp` (`Low=1, Medium=2, High=3, Critical=4`; `imp`: `<=0.20→1, <=0.35→2, <=0.55→3, >0.55→4`).
  - Thresholds: `>=3.25 → Critical`, `>=2.45 → High`, `>=1.65 → Medium`, else `Low`.
- Raw complaint count `n` is **never** used to assign `ground_truth_priority`.

## 3. Incident-Level Split Summary (Zero Leakage)

| Split | Incidents | Complaints |
|---|---:|---:|
| `train` | 140 | 725 |
| `validation` | 30 | 144 |
| `test` | 30 | 131 |

- `model_inputs.csv` columns (strictly inference-time): `complaint_id, reporter_id, description, category, location, subunit, report_timestamp, severity, urgency`.
- Excluded from `model_inputs.csv`: `incident_id`, `ground_truth_priority`, `ground_truth_scope`, `scenario_type`, `writing_style`, `split`, `is_synthetic`, `safety_risk`, `ranking_relevance`.

## 4. Category Distribution

| Category | Incidents | Complaints |
|---|---:|---:|
| Infrastructure | 20 | 100 |
| Electrical | 20 | 100 |
| Network | 20 | 100 |
| Sanitation | 20 | 100 |
| Transport | 20 | 100 |
| Mess | 20 | 100 |
| Safety | 20 | 100 |
| Classroom | 20 | 100 |
| Hostel | 20 | 100 |
| Library | 20 | 100 |

## 5. Ground-Truth Priority Distribution

| Priority | Incidents | Complaints |
|---|---:|---:|
| Critical | 21 | 54 |
| High | 62 | 349 |
| Medium | 81 | 403 |
| Low | 36 | 194 |

## 6. Cluster-Size Distribution (Complaints per Incident)

| Cluster Size `n` | Incidents | Total Complaints |
|---:|---:|---:|
| 1 | 20 | 20 |
| 2 | 20 | 40 |
| 3 | 10 | 30 |
| 4 | 30 | 120 |
| 5 | 30 | 150 |
| 6 | 30 | 180 |
| 7 | 30 | 210 |
| 8 | 20 | 160 |
| 9 | 10 | 90 |

## 7. Writing-Style Distribution (Across 1,000 Complaints)

| Writing Style | Complaints | Share |
|---|---:|---:|
| `formal` | 259 | 25.9% |
| `informal` | 214 | 21.4% |
| `tanglish` | 172 | 17.2% |
| `short` | 137 | 13.7% |
| `long` | 118 | 11.8% |
| `typo` | 100 | 10.0% |

## 8. Hard-Negative, Hard-Positive & Standard Scenario Counts (200 Incidents)

| Scenario Type | Incidents |
|---|---:|
| `diff_vocab_same_incident` | 20 |
| `same_vocab_diff_incident` | 20 |
| `standard_multi_independent` | 20 |
| `tanglish_english_paraphrase` | 20 |
| `missing_ambiguous_subunit` | 10 |
| `multi_report_low_severity` | 10 |
| `negated_scope` | 10 |
| `repeated_same_reporter` | 10 |
| `same_facility_diff_objects` | 10 |
| `same_issue_diff_rooms` | 10 |
| `same_subunit_diff_issues` | 10 |
| `similar_hours_apart` | 10 |
| `single_report_critical_safety` | 10 |
| `standard_singleton` | 10 |
| `unrelated_similar_timestamp` | 10 |
| `unsupported_population_claim` | 10 |
