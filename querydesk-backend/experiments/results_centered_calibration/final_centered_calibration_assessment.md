# Centered Historical Calibration (CHC) & Information Preservation Assessment

- **Dev-selected alpha (`SHRINKAGE_CENTERED_RAW`):** `0.0` (dev NDCG@5 = `0.8392`)
- **Dev-selected alpha (`SHRINKAGE_CENTERED_EFFECTIVE`):** `0.0` (dev NDCG@5 = `0.8392`)

## Exact Formulas
- `b_centered_raw = b_raw / global_raw_mean`
- `b_centered_eff = b_eff / global_effective_mean`
- `b_shrink = b_centered ** alpha`, `n_cal = max(1.0, n_eff / b_shrink)`

## Factorial Invariant Summary (alpha=0.5 for Shrinkage)
| Variant | Floor % | b<1 % | n_cal>n_raw % | Single Amp | Mono % | Mean Amp | Mean Comp | Max n_cal |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `RAW_COUNT_ONLY` | 3.03 | 0.0 | 0.0 | 0 | 100.0 | 8.1235 | 1.0 | 40.0 |
| `EFF_COUNT_ONLY` | 21.21 | 0.0 | 0.0 | 0 | 100.0 | 1.0 | 1.0 | 20.0 |
| `EFF_PLUS_RAW_HIST` | 68.64 | 0.0 | 0.0 | 0 | 100.0 | 1.0 | 0.4586 | 20.0 |
| `EFF_PLUS_RAHC` | 55.54 | 0.0 | 0.0 | 0 | 100.0 | 1.0 | 0.5165 | 20.0 |
| `GEOMETRIC_RAHC` | 61.72 | 0.0 | 0.0 | 0 | 100.0 | 1.0 | 0.4943 | 20.0 |
| `RB_GRAHC` | 61.72 | 0.0 | 0.0 | 0 | 100.0 | 1.0 | 0.4943 | 20.0 |
| `CENTERED_RAW_HIST` | 28.54 | 27.78 | 8.22 | 50 | 100.0 | 1.9298 | 0.5511 | 140.0 |
| `CENTERED_EFFECTIVE_HIST` | 27.07 | 27.78 | 7.81 | 50 | 100.0 | 1.8522 | 0.5748 | 130.0 |
| `SHRINKAGE_CENTERED_RAW` | 21.6 | 27.78 | 6.04 | 50 | 100.0 | 1.3488 | 0.675 | 52.915 |
| `SHRINKAGE_CENTERED_EFFECTIVE` | 20.52 | 27.78 | 5.91 | 50 | 100.0 | 1.324 | 0.6978 | 50.9902 |

## End-to-End Ranking (`semantic_plus_location_subunit`, TEST n=30)
| Variant | Alpha | NDCG@5 | NDCG@10 | Rec@5 | PWAcc | Floor % | Chg vs ECO | Chg vs Base |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `RAW_COUNT_ONLY` | 0.5 | 0.8091 | 0.9603 | 0.6 | 0.6714 | 0.0 | 5.0 | 2.0 |
| `EFF_COUNT_ONLY` | 0.5 | 0.8994 | 0.9752 | 0.8 | 0.8 | 0.0 | 0.0 | 4.0 |
| `EFF_PLUS_RAW_HIST` | 0.5 | 0.8091 | 0.9553 | 0.6 | 0.6286 | 100.0 | 4.0 | 0.0 |
| `EFF_PLUS_RAHC` | 0.5 | 0.8091 | 0.9521 | 0.6 | 0.6105 | 81.33 | 4.73 | 2.0 |
| `GEOMETRIC_RAHC` | 0.5 | 0.8091 | 0.9553 | 0.6 | 0.6286 | 100.0 | 4.0 | 0.0 |
| `RB_GRAHC` | 0.5 | 0.8091 | 0.9553 | 0.6 | 0.6286 | 100.0 | 4.0 | 0.0 |
| `CENTERED_RAW_HIST` | 0.5 | 0.8755 | 0.97 | 0.7333 | 0.7895 | 0.0 | 0.73 | 4.07 |
| `CENTERED_EFFECTIVE_HIST` | 0.5 | 0.8552 | 0.9718 | 0.6533 | 0.779 | 10.0 | 1.47 | 4.0 |
| `SHRINKAGE_CENTERED_RAW` | 0.0 | 0.8994 | 0.9752 | 0.8 | 0.8 | 0.0 | 0.0 | 4.0 |
| `SHRINKAGE_CENTERED_EFFECTIVE` | 0.0 | 0.8994 | 0.9752 | 0.8 | 0.8 | 0.0 | 0.0 | 4.0 |
