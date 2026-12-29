# Controlled SLA Challenge Results (5 Independent Backlog Horizons × 40 Incidents)

> Identical dependency (`n_eff`), calibration (`EFF_COUNT_ONLY`), and scope (`CAPPED_KEYWORD`) across `STEP_PRODUCTION` and `CONTINUOUS_BOUNDED` at every horizon.

| Horizon | Variant | NDCG@5 | Recall@5 | PWAcc | Safety Mean (Worst) Rank | Max Aging Incr. | Jump @ `0.55` | Δ NDCG@5 (Paired 95% CI) | Δ PWAcc (Paired 95% CI) |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `24h` | `STEP_PRODUCTION` | 1.0000 | 0.2500 | 0.9983 | 6.57 (`11`) | 1.0192 | 0.233335 | — (ref) | — (ref) |
| `24h` | `CONTINUOUS_BOUNDED` | 1.0000 | 0.2500 | 0.9983 | 6.29 (`11`) | 0.3599 | 0.000003 | `+0.0000` `[+0.0000, +0.0000]` | `+0.0000` `[+0.0000, +0.0000]` |
| `72h` | `STEP_PRODUCTION` | 0.9250 | 0.2500 | 0.9517 | 10.14 (`18`) | 2.6630 | 0.233335 | — (ref) | — (ref) |
| `72h` | `CONTINUOUS_BOUNDED` | 0.9250 | 0.2500 | 0.9500 | 9.57 (`16`) | 0.6462 | 0.000003 | `+0.0000` `[-0.1584, +0.0000]` | `-0.0017` `[-0.0273, +0.0278]` |
| `168h` | `STEP_PRODUCTION` | 1.0000 | 0.2500 | 0.9383 | 7.86 (`21`) | 6.5477 | 0.233335 | — (ref) | — (ref) |
| `168h` | `CONTINUOUS_BOUNDED` | 1.0000 | 0.2500 | 0.9433 | 6.43 (`20`) | 0.6993 | 0.000003 | `+0.0000` `[+0.0000, +0.1584]` | `+0.0050` `[-0.0135, +0.0266]` |
| `336h` | `STEP_PRODUCTION` | 1.0000 | 0.2500 | 0.8967 | 9.00 (`32`) | 12.7387 | 0.233335 | — (ref) | — (ref) |
| `336h` | `CONTINUOUS_BOUNDED` | 1.0000 | 0.2500 | 0.9167 | 6.71 (`26`) | 0.7000 | 0.000003 | `+0.0000` `[+0.0000, +0.0902]` | `+0.0200` `[+0.0000, +0.0538]` |
| `672h` | `STEP_PRODUCTION` | 1.0000 | 0.2500 | 0.8867 | 11.29 (`32`) | 27.9820 | 0.233335 | — (ref) | — (ref) |
| `672h` | `CONTINUOUS_BOUNDED` | 1.0000 | 0.2500 | 0.9200 | 9.86 (`30`) | 0.7000 | 0.000003 | `+0.0000` `[+0.0000, +0.0000]` | `+0.0333` `[+0.0034, +0.0767]` |
