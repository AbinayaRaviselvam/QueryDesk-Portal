# QueryDesk Real-World Complaint-Pair Annotation Guidelines

## Purpose
Annotate pairs of anonymized campus complaints to establish ground-truth incident equivalence for validating dependency estimators (lexical, semantic, hybrid, and context-aware). **Do not infer ground truth from existing application duplicate clusters.**

## Allowed Labels (Tri-State — Never Force Binary Labels)
- **`SAME_INCIDENT`**: Both complaints refer to the exact same physical event, outage, defect, or hazard occurring at the same location/subunit within a plausible incident window.
- **`DIFFERENT_INCIDENT`**: The two complaints describe distinct physical defects, separate rooms/subunits, different campus locations, or unrelated recurring events—even if they share identical boilerplate wording.
- **`INSUFFICIENT_EVIDENCE`**: Redacted text, location, or timestamps do not provide enough evidence to distinguish same vs. different incidents. **Use this label whenever unsure.**

## Required Fields
1. `label_annotator_1` / `label_annotator_2`: One of `SAME_INCIDENT`, `DIFFERENT_INCIDENT`, `INSUFFICIENT_EVIDENCE`.
2. `annotator_1_confidence`: `LOW`, `MEDIUM`, or `HIGH`.
3. `supporting_evidence`: Short phrase explaining *why* (e.g., `"same outage window and wing"`, `"different room/subunit"`, `"missing location detail"`).
4. `adjudicated_label`: Filled only after resolving disagreements between Annotator 1 and Annotator 2 (prefer third reviewer or consensus discussion).

## Privacy & Redaction Rules
- Never record reporter names, emails, phone numbers, registration numbers, or exact residential room numbers in exported research CSVs.
- Report `same_reporter_known` strictly as `YES`, `NO`, or `UNKNOWN_IN_ANONYMIZED_EXPORT`.

## Target Candidate Strata (8 Required)
1. Same facility and similar wording
2. Different facility and similar wording
3. Same facility and different subunit
4. Repeated boilerplate complaints
5. Delayed paraphrases
6. Same-reporter repetition
7. Temporally close but independent incidents
8. Temporally distant reports of the same incident
