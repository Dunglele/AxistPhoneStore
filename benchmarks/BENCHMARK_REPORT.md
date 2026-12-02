# AxistPhoneStore — Reproducible MongoDB 8.0 Benchmark Report

## 1. Environment & Methodology

| Parameter | Value |
|---|---|
| Executed At (UTC) | `2026-12-02T08:15:06.958Z` |
| Isolated Benchmark DB | `axist_benchmark_db` (dropped & recreated cleanly; never touches `axist_phone_store`) |
| Deterministic PRNG Seed | `mulberry32(20261202)` |
| MongoDB Version | `8.0.38` (single-node replica set `rs0` in Docker) |
| Node.js Version | `v26.11.1` |
| Host OS / CPU / RAM | linux 7.0.0-44-generic (x64) · Intel(R) Xeon(R) CPU E3-1505M v5 @ 2.80GHz (8 cores) · 14.69 GB RAM |
| Dataset Size | 10 categories · 50,000 products · 20,000 devices · 60,000 device_events · 20,000 orders · 20,000 payments |
| Measurement Protocol | 3 warm-up runs + 20 measured runs per query (client-side wall clock p50/p95 + server `explain("executionStats")`) |
| Data Generation Time | 5907.43 ms |
| Index Build Time | 2095.24 ms |

## 2. Query & Aggregation Performance (Before vs After Indexing)

![AxistPhoneStore Benchmark Chart](./benchmark_chart.svg)

| Query | Collection | Before Stage | Before Docs Examined | Before p50 / p95 (ms) | After Stage (`Index`) | After Docs Examined | After p50 / p95 (ms) | Speedup (p95) | Docs Reduction |
|---|---|---|---:|---:|---|---:|---:|---:|---:|
| Dynamic Spec + Category (50k products) | `products` | `COLLSCAN` | 50,000 | 37.46 / 58.69 | `IXSCAN` (`idx_products_specs_wildcard`) | 220 | 3.48 / 4.02 | **14.6x** | **99.56%** |
| Wildcard Spec Filter (50k products) | `products` | `COLLSCAN` | 50,000 | 45.5 / 57.37 | `IXSCAN` (`idx_products_specs_wildcard`) | 220 | 5.6 / 10.04 | **5.71x** | **99.56%** |
| IMEI Exact Lookup (20k devices) | `devices` | `COLLSCAN` | 20,000 | 12.41 / 14.84 | `EXPRESS_IXSCAN` (`uq_devices_identifiers`) | 1 | 3.28 / 7.18 | **2.07x** | **100%** |
| Device Event Timeline (60k events) | `device_events` | `COLLSCAN` | 60,000 | 36.01 / 51.42 | `IXSCAN` (`idx_device_events_timeline`) | 3 | 1.77 / 6.42 | **8.01x** | **100%** |
| Cash-Flow Pipeline 7d VN TZ (20k pay) | `payments` | `COLLSCAN` | 20,000 | 33.89 / 54.56 | `IXSCAN` (`idx_payments_status_succeededAt`) | 1,476 | 10.11 / 13.33 | **4.09x** | **92.62%** |
| Revenue Pipeline 7d VN TZ (20k orders) | `orders` | `COLLSCAN` | 20,000 | 29.35 / 38.42 | `IXSCAN` (`idx_orders_status_fulfilledAt`) | 1,436 | 10.11 / 12.96 | **2.96x** | **92.82%** |

### `explain("executionStats")` Server-Side Snapshot

| Query ID | nReturned | Before `executionTimeMillis` | Before `totalKeysExamined` | After `executionTimeMillis` | After `totalKeysExamined` |
|---|---:|---:|---:|---:|---:|
| `Q1_DYNAMIC_SPEC_CAT` | 20 | 42 ms | 0 | 8 ms | 220 |
| `Q2_WILDCARD_SPEC` | 20 | 38 ms | 0 | 1 ms | 220 |
| `Q3_IMEI_LOOKUP` | 1 | 22 ms | 0 | 1 ms | 1 |
| `Q4_DEVICE_TIMELINE` | 3 | 43 ms | 0 | 3 ms | 3 |
| `Q5_AGG_CASHFLOW_VN` | 7 | 20 ms | 0 | 12 ms | 1476 |
| `Q6_AGG_REVENUE_VN` | 7 | 28 ms | 0 | 9 ms | 1436 |

## 3. Concurrency & Anti-Oversell Stress Benchmark (Snapshot Transactions)

| Scenario | Initial Stock | Requests | Parallelism | Succeeded | Out-of-Stock (409) | Transient Conflict | Other Errors | Final `stock` / `reserved` | Unique Orders | Oversell | Duration | Result |
|---|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|---|
| Concurrency 2/1 (Last Device Race) | 1 | 2 | 2 | 1 | 1 | 0 | 0 | 0 / 1 | 1 | **0** | 60.7 ms | **PASS** |
| Concurrency 101/100 (Oversell Stress) | 100 | 101 | 25 | 100 | 1 | 0 | 0 | 0 / 100 | 100 | **0** | 1478.18 ms | **PASS** |

## 4. Honest Notes & Scope Boundaries

- All measurements were collected against a real MongoDB 8.0 single-node replica set (`rs0`) running locally in Docker with WiredTiger snapshot transactions (`readConcern: "snapshot"`, `writeConcern: { w: "majority" }`).
- Single-node `rs0` accurately exercises WiredTiger locking, MVCC snapshot isolation, `WriteConflict` retries, `$jsonSchema` validators, and real B-tree/wildcard indexes, but does **not** incur cross-host network replication RTT of a 3-node production cluster.
- To reproduce identically: `npm --prefix server run benchmark` (outputs `benchmarks/results.json`, `benchmarks/results.csv`, `benchmarks/benchmark_chart.svg`, and `benchmarks/BENCHMARK_REPORT.md`).
