# Final Reproducibility Manifest — QueryDesk HDPS Research

## 1. Environment & Repository State
- **Git HEAD commit:** `2a41ee7d99ec14947d08b903321f0fa77a5598af` (prior validation baseline commit: `4ac697e50759c814209c67327ec2e51641aeb4a7`)
- **OS / Platform:** `Windows-10-10.0.26300-SP0`
- **Python:** `3.11.9`
- **Node.js:** `v26.15.0`
- **Python ML/Stats packages:** `numpy 2.4.6`, `scipy 1.17.1`, `scikit-learn 1.9.0`, `sentence-transformers 5.6.0`, `torch 2.12.1+cpu`, `transformers 5.12.1`
- **Offline embedding model:** `sentence-transformers/all-MiniLM-L6-v2` (384-dim, `local_files_only=True`, zero network calls)

## 2. Production Configuration (Unchanged)
- **Production default mode:** `BASELINE_HDPS` (`querydesk-backend/utils/constants.js`)
- **HDPS defaults:** `tau = 24h`, `prior_k = 5`, `k_c = 2`, `d_max = 16`, `aging_lambda = 0.35`, `safety_score_floor = 0.85` (`Critical`), `AHP = (0.45, 0.25, 0.30)`, `LEVEL_THRESHOLDS = {Critical: 0.8, High: 0.55, Medium: 0.3}`, `SLA_HOURS = {Critical: 8, High: 24, Medium: 72, Low: 120}`
- **Frozen experimental candidate:** `semantic_plus_location_subunit` + `EFF_COUNT_ONLY` + `CAPPED_KEYWORD` + `CONTINUOUS_BOUNDED` + unchanged safety floor

## 3. Execution Order, Scripts, SHA-256 (16-char prefix), Seeds & Outputs

| Order | Script | SHA-256 Prefix | Seeds | Dataset / Split | Output Directory |
|---:|---|---|---|---|---|
| 1 | `querydesk-backend/experiments/compareHdps.js` | `3eb0c1b5ebde035a` | `20261228` | Synthetic A–H (8 scenarios) + 21 hist clusters | `results/` |
| 2 | `querydesk-backend/experiments/compareControlledRahc.js` | `49fa816db7d05142` | `20260101..20260130` (30) | Synthetic A–H + S09–S18 (18 scenarios) | `results_controlled/` |
| 3 | `querydesk-backend/experiments/compareGeometricRahc.js` | `4b25f20405cad480` | `20260201..20260230` (30) | Synthetic A–H + S09–S19 (19 scenarios) | `results_geometric/` |
| 4 | `querydesk-backend/experiments/run_validation_study.py` | `bae44fccc36176ce` | Dev `20270001..10`, Val `20270101..10`, Test `20270201..30` | Synthetic G01–G10 *(shared TEXT_BANK)* | `results_validation/` |
| 5 | `querydesk-backend/experiments/run_hard_negative_study.py` | `4000030beb1b3f60` | Dev `20280001..08`, Val `20280101..08`, Test `20280201..30` | Template-disjoint HN01–HN10 (48 texts/split) | `results_hard_negative_validation/` |
| 6 | `querydesk-backend/experiments/run_context_ranking_audit.py` | `f83c43682c3b9feb` | Same as #5 | Same template-disjoint HN01–HN10 | `results_context_ranking_audit/` |
| 7 | `querydesk-backend/experiments/run_calibration_floor_study.py` | `738173c18c582dad` | Same as #5 + 450 factorial rows | Same template-disjoint HN01–HN10 | `results_calibration_floor_ranking/` |
| 8 | `querydesk-backend/experiments/run_centered_calibration_study.py` | `dd769e52a549f3af` | Same as #5 + 5,940 factorial rows | Same template-disjoint HN01–HN10 | `results_centered_calibration/` |
| 9 | `querydesk-backend/experiments/run_research_integrity_audit.py` | `fa233d3d11d591a2` | Same as #5 + read-only 13-row CSV | `post_migration_live/querydesk_calculation_trace.csv` | `results_integrity_audit/` |
| 10 | `querydesk-backend/experiments/run_scope_sla_study.py` | `abf16f8eee39a273` | Dev `20280001..08`, Test `20280201..30` | Same template-disjoint HN01–HN10 + 13-row CSV | `results_scope_sla_readiness/` |
| 11 | `querydesk-backend/experiments/run_final_ieee_audit.py` | `fff5ba97de838b9f` | Same as #5 | Same template-disjoint HN01–HN10 | `results_final_audit/` |

## 4. Seed Regeneration vs. Deterministic Repetition Disclosure
- **Data generation:** All 30 test seeds in `run_hard_negative_study.py` produce **30 distinct dataset hashes** (`distinct_seed_data_hashes = 30`) via independent timestamp draws and randomized historical cluster statistics.
- **CRITICAL AUDIT FINDING:** Because `semantic_plus_location_subunit` omits temporal decay and every seed samples all `k` templates without replacement from the same fixed 5–6 sentence pool per scenario, **`distinct_seed_neff_vectors = 1`**. Under **uniform aging (`12h`)**, all 30 seeds yield **identical rankings (`ndcg5_sd = 0.0`)** and must **NOT** be treated as 30 independent datasets. Under **heterogeneous aging** (per-seed oldest submission timestamps), rankings genuinely vary (`ndcg5_sd = 0.0153–0.0324`).

## 5. Exact Reproduction Commands
```powershell
# Backend unit tests (all 6 suites, zero DB connection)
npm --prefix querydesk-backend test

# Node.js historical calibration experiments
node querydesk-backend/experiments/compareHdps.js
node querydesk-backend/experiments/compareControlledRahc.js
node querydesk-backend/experiments/compareGeometricRahc.js

# Python offline validation & audit pipeline
python querydesk-backend/experiments/run_validation_study.py
python querydesk-backend/experiments/run_hard_negative_study.py
python querydesk-backend/experiments/run_context_ranking_audit.py
python querydesk-backend/experiments/run_calibration_floor_study.py
python querydesk-backend/experiments/run_centered_calibration_study.py
python querydesk-backend/experiments/run_research_integrity_audit.py
python querydesk-backend/experiments/run_scope_sla_study.py
python querydesk-backend/experiments/run_final_ieee_audit.py
```
