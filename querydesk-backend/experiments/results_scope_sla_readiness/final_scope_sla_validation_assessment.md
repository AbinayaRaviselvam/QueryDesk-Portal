# Scope Robustness, SLA Continuity & Factorial Scoring Assessment

- **Dev-selected deployable scope variant:** `STRUCTURED_FACILITY_COUNT` (dev NDCG@5 = `0.9398`)
- **Selected continuous aging variant:** `CONTINUOUS_BOUNDED`

## Phase 2: Scope Keyword-Stuffing Sensitivity
| Variant | Deployable? | Clean Minor | Stuffed Text | Δ Scope | Δ Base Score |
|---|:---:|---:|---:|---:|---:|
| `PROD_KEYWORD` | True | 0.25 | 0.7 | +0.4500 | +0.1350 |
| `CAPPED_KEYWORD` | True | 0.25 | 0.35 | +0.1000 | +0.0300 |
| `STRUCTURED_FACILITY_COUNT` | True | 0.2 | 0.2 | +0.0000 | +0.0000 |
| `VERIFIED_AFFECTED_USERS_DIAG` | False | 0.2 | 0.2 | +0.0000 | +0.0000 |
| `HYBRID_EVIDENCE_BACKED` | True | 0.2167 | 0.3167 | +0.1000 | +0.0300 |

## Phase 3: SLA Continuity (at 24h elapsed)
| Aging Variant | Max Jump | Max Local Slope | Monotonic? | 0% SLA | 50% SLA | 100% SLA | 150% SLA |
|---|---:|---:|:---:|---:|---:|---:|---:|
| `STEP_PRODUCTION` | 0.7002 | 3501.0 | True | 0.0 | 0.175 | 0.35 | 0.525 |
| `CONTINUOUS_LINEAR` | 0.00044 | 2.2 | True | 0.0 | 0.09074 | 0.18148 | 0.27222 |
| `CONTINUOUS_BOUNDED` | 0.000383 | 1.92 | True | 0.0 | 0.09024 | 0.17752 | 0.25928 |
