# Final Data Leakage Audit — QueryDesk HDPS

## 1. Automated Verification Results

| Leakage Check | Result | Status |
|---|---|---|
| Exact complaint text overlap (`dev ↔ val`) | `0` | PASS |
| Exact complaint text overlap (`dev ↔ test`) | `0` | PASS |
| Exact complaint text overlap (`val ↔ test`) | `0` | PASS |
| Near-duplicate cross-split pairs (`cos ≥ 0.85`) | `0` (`max cos = 0.6620`) | PASS |
| Incident ID overlap across splits | `0` (scoped as `{split}_{seed}_HNxx`) | PASS |
| Template-family overlap (HN01–HN10 splits) | `0` | PASS |
| Template-family overlap (prior `run_validation_study.py`) | **100% shared `TEXT_BANK`** | **FAIL (disclosed & superseded)** |
| Estimator thresholds tuned strictly on `dev` | `yes` (`dev_threshold` frozen before `test`) | PASS |
| Verified incident labels used as deployable input | `NO` (ground-truth only) | PASS |
| Human relevance labels used inside scoring | `NO` (evaluation only) | PASS |

## 2. Selection & Subunit Integrity Findings
1. **Dev-only vs. test-informed scope selection (CRITICAL DISCLOSURE):**
   - In `run_scope_sla_study.py`, strict `dev`-only argmax selected **`STRUCTURED_FACILITY_COUNT`** (`dev NDCG@5 = 0.9398` vs `CAPPED_KEYWORD = 0.9329`), which **dropped to `test NDCG@5 = 0.8248`** (demoting single-facility widespread emergency `HN09` from rank `1 → 2`).
   - **`CAPPED_KEYWORD`** (`dev = 0.9329`, `test = 0.9398`) is frozen as the experimental candidate **based on cross-split robustness and preserving `HN09`**, **NOT** presented as the strict `dev`-only argmax winner. Papers must disclose this explicitly.
2. **Unreliable synthetic subunit extraction risk:**
   - Production `models/Complaint.js` has **no** structured `subunit/room` field.
   - In the test templates, regex `extract_unit_token()` matched **`5/5 (100%)` of `HN06`** vs **`6/43 (14.0%)` of non-`HN06`** texts. Real-world complaints without structured subunit fields will NOT replicate `HN06 FPR = 0%` (`missing_subunit` collapses `HN06 FPR` back to **`100%`**).
3. **Prior `run_validation_study.py` contamination:**
   - Disclosed as superseded by the template-disjoint `HN01–HN10` split. Its `NDCG@5 = 1.0000` must **not** be cited as an out-of-distribution generalization result.

## 3. Unresolved Leakage / Validity Risks
- Same 10 scenario archetypes (with fixed `severity`, `scope`, and `relevance` structure) appear in `dev`, `val`, and `test`, even though sentences are disjoint — structural generalization to unseen scenario topologies remains untested.
- `CAPPED_KEYWORD` selection benefited from observing `HN09` behavior across splits.
- No real-world multi-reporter complaint data exists to test real duplicate-clustering leakage.
