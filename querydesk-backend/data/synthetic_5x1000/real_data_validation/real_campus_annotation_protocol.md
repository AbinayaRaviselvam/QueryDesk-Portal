# Real-World Anonymized Campus Validation & Annotation Protocol (Phase 5)

## 1. Privacy & Data Minimization
- **Included fields:** `anonymous_complaint_id` (salted hash), `redacted_description`, `category`, `location`, `subunit` (optional), `submission_timestamp` (ISO-8601 UTC or coarse bucket).
- **Strictly excluded PII:** reporter names, emails, phone numbers, student/roll IDs, staff IDs, exact residential room numbers where re-identifiable.
- Obtain institutional ethics/admin authorization before collecting or exporting any real campus records.

## 2. Independent Dual Annotation & Adjudication
- Two trained annotators (`annotator_1_id`, `annotator_2_id`, pseudonymous IDs) independently assign:
  - `verified_incident_cluster` (group complaints describing the exact same physical event)
  - `severity` ∈ `{Low, Medium, High, Critical}`
  - `scope` ∈ `{0.15 (room/individual), 0.35 (department/wing), 0.50 (building), 0.70 (campus-wide)}`
  - `priority` ∈ `{Low, Medium, High, Critical}` (must NOT rely on raw complaint count or model output)
- Set `disagreement_flag = TRUE` whenever annotators differ on cluster, severity, scope, or priority.
- A third adjudicator resolves disagreements using `adjudicated_*` fields and documents rationale in `adjudication_notes`.
- Measure inter-annotator agreement (Cohen's κ / Fleiss' κ) before running model evaluation.

## 3. Incident-Disjoint Evaluation Protocol
- Split strictly by `verified_incident_cluster` (70% train / 15% validation / 15% locked test), or chronologically for drift evaluation.
- Never split pairs from the same incident across train and test.
- Tune thresholds strictly on `train`; evaluate once on locked `test`.
