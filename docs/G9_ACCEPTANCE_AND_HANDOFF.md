# G9 — Biên Bản Nghiệm Thu, Benchmark, Backup/Restore & Bàn Giao Hệ Thống (AxistPhoneStore)

> **Dự án:** AxistPhoneStore — Hệ thống Quản lý Cửa hàng Smartphone & Bán lẻ Đa kênh (MERN + MongoDB 8.0 Replica Set)  
> **Ngày nghiệm thu:** `2026-12-02`  
> **Môi trường kiểm chứng:** MongoDB `8.0.38` Replica Set `rs0` (Docker `axist-mongodb-rs0`), Node.js `v26.11.1`, TypeScript `7.0.2`, Vite `8.4.1`, Linux `x64` (`Intel Xeon E3-1505M v5`, 8 cores, 14.69 GB RAM)

---

## 1. Hướng Dẫn Khởi Chạy Local Dev & Kiểm Thử

### 1.1. Khởi chạy hạ tầng & ứng dụng từ gốc dự án (`/home/qdung/Desktop/BaoCao_NoSQL/Project/AxistPhoneStore`)

```bash
# 1. Cài đặt dependencies (npm workspaces: client + server)
npm install

# 2. Khởi chạy MongoDB 8.0 Replica Set (rs0) trên 127.0.0.1:27017
docker compose up -d

# 3. Áp dụng 11 native $jsonSchema validators và 48+ indexes (idempotent)
npm --prefix server run migrate

# 4. Nạp dữ liệu mẫu nghiệp vụ (idempotent: 7 roles, 5 categories, 7 products/14 SKUs, 20 devices)
npm --prefix server run seed

# 5. Chạy đồng thời Client (Vite :3000) và Server (Express :5000)
npm run dev
```

### 1.2. Lệnh kiểm định chất lượng, kiểm thử & benchmark

```bash
# Lint toàn bộ client & server (oxlint --deny-warnings)
npm run lint

# Build production cho client (tsc -b && vite build) và server (tsc)
npm run build

# Chạy toàn bộ Automated Test Suite trên MongoDB 8.0 Replica Set thật (isolated DB)
TEST_MONGO_URI="mongodb://127.0.0.1:27017/?replicaSet=rs0" npm test

# Chạy bộ Benchmark tái lập (seed=20261202, isolated DB axist_benchmark_db)
npm --prefix server run benchmark
```

### 1.3. Danh Sách Tài Khoản Demo (7 Vai Trò — Mật khẩu chung: `Axist@2026`)

| Vai trò (`role`) | Họ tên | Email đăng nhập | Quyền xem giá vốn (`reports:cost`) | Phạm vi nghiệp vụ chính |
|---|---|---|---|---|
| `admin` | Nguyễn Quản Trị | `admin@axist.vn` | Có | Toàn quyền hệ thống, quản trị user/RBAC, duyệt PO/ca/khuyến mãi |
| `manager` | Trần Minh Quản Lý | `manager@axist.vn` | Có | Danh mục động, sản phẩm, duyệt PO/đổi trả/thu cũ/kiểm kê/chốt ca, báo cáo lãi gộp |
| `sales` | Lê Thu Hà (Bán hàng) | `sales@axist.vn` | Không | POS bán tại quầy, bàn giao máy, tạo phiếu đổi trả, kiểm định sơ bộ thu cũ |
| `warehouse` | Phạm Quốc Kho | `warehouse@axist.vn` | Không | Lập PO, ghi sổ nhập kho theo IMEI, tạo vận đơn xuất kho, kiểm kê kho |
| `technician` | Hoàng Kỹ Thuật | `tech@axist.vn` | Không | Tiếp nhận & cập nhật bảo hành (custody), kiểm định thu cũ, kiểm định hàng trả |
| `cashier` | Vũ Mai Thu Ngân | `cashier@axist.vn` | Không | Mở/chốt ca, thu tiền POS/chuyển khoản, hoàn tiền, mua lại thu cũ, xem báo cáo dòng tiền (ẩn giá vốn) |
| `customer` | Đỗ Anh Tuấn | `customer@axist.vn` | Không | Storefront mua hàng online, xem đơn hàng & phiếu bảo hành của chính mình |

---

## 2. Kết Quả Kiểm Định Tự Động (`lint`, `build`, `npm test`)

| Hạng mục | Lệnh thực thi | Kết quả đo thực tế |
|---|---|---|
| Client Lint | `npm --prefix client run lint` (`oxlint src --deny-warnings`) | **PASS** — 0 warnings, 0 errors (89 files, 144ms) |
| Server Lint | `npm --prefix server run lint` (`oxlint index.ts src --deny-warnings`) | **PASS** — 0 warnings, 0 errors (63 files, 40ms) |
| Test/Benchmark Lint | `npx --prefix server oxlint server/test/acceptance.test.ts server/scripts/benchmark.ts --deny-warnings` | **PASS** — 0 warnings, 0 errors (2 files, 17ms) |
| Client Build | `npm run build:client` (`tsc -b && vite build`) | **PASS** — 2,790 modules, built in 4.16s |
| Server Build | `npm run build:server` (`tsc`) | **PASS** — 0 TypeScript errors |
| Full Real-DB Test Suite | `TEST_MONGO_URI="mongodb://127.0.0.1:27017/?replicaSet=rs0" npm test` | **PASS — 18/18 tests passed, 0 failed, 0 skipped** (18.56s: 4 tests in `api.test.js` + 14 test suites in `acceptance.test.ts`) |

### Các Lỗi Thực Tế Phát Hiện & Đã Khắc Phục Trong G9

1. **Bug nghiêm trọng trong `server/src/services/reports.service.ts` (`$limit: 0` trong `$facet`):**
   - *Hiện tượng:* Khi người dùng có quyền `reports:read` nhưng **không** có `reports:cost` (ví dụ `cashier@axist.vn`) gọi `GET /api/reports/summary`, MongoDB 8.0 ném lỗi `MongoServerError (code 15958): the limit must be positive` trả về HTTP `500`.
   - *Khắc phục:* Xây dựng động đối tượng `facetStages`, chỉ thêm nhánh `costTotals` khi `canViewCost === true`. Đã xác minh lại bằng test T34/N09: `manager` nhận đủ `totalCost`/`grossProfit`, `cashier` nhận `200` và `totalCost === undefined`, `grossProfit === undefined`.
2. **Đồng bộ `ownership: 'customer'` khi bàn giao tại quầy (`server/src/services/orders.service.ts`):**
   - *Hiện tượng:* `handoverOrder` chuyển `status: 'sold'` nhưng chưa cập nhật `ownership: 'customer'` (trong khi `shipments.service.ts` và `seed.ts` đều set `ownership: 'customer'`).
   - *Khắc phục:* Bổ sung `ownership: 'customer'` trong câu lệnh `$set` nguyên tử của `handoverOrder`.
3. **Khả năng chịu tải tranh chấp cao (`server/src/utils/transaction.ts` & `server/src/middlewares/errorHandler.ts`):**
   - *Hiện tượng:* Khi 25–101 giao dịch đồng thời tranh chấp trên cùng 1 document `inventory`, giới hạn `MAX_TRANSACTION_RETRIES = 3` khiến các giao dịch chạm `WriteConflict (112)` trả về `500` thay vì thử lại hoặc trả về `409`.
   - *Khắc phục:* Tăng `MAX_TRANSACTION_RETRIES = 25` với backoff ngẫu nhiên có chặn trên (`20*attempt + random(0..40)ms`, trần 250ms) và ánh xạ `WriteConflict (112)` / `TransientTransactionError` còn sót sang HTTP `409 CONCURRENT_CONFLICT` trong `errorHandler.ts`. Kết quả `N04 (101/100)` đạt **100 thành công, 1 `OUT_OF_STOCK`, 0 conflict, 0 lỗi 500, 0 oversell**.

---

## 3. Ma Trận Nghiệm Thu Đầy Đủ (`T01–T38` & `N01–N12`)

### 3.1. Ma trận Ca Kiểm Thử Báo Cáo NoSQL (`T01–T38`)

| Mã | Nội dung kiểm thử | Trạng thái | Bằng chứng xác minh |
|---|---|---|---|
| **T01** | Đăng nhập active / sai mật khẩu / tài khoản bị khóa; đổi role tăng `sessionVersion` thu hồi token cũ ngay lập tức | **PASS** | `api.test.js` + `acceptance.test.ts` (Group 1) |
| **T02** | Customer chỉ đọc được đơn hàng của mình (ẩn `unitCosts`), bị chặn `403` khi đọc đơn người khác | **PASS** | `acceptance.test.ts` (Group 1) |
| **T03** | Phân quyền RBAC: `warehouse` gọi `/api/refunds` → `403`; `sales` gọi `/api/purchase-orders/:id/approve` → `403` | **PASS** | `acceptance.test.ts` (Group 1) |
| **T04** | Chặn trùng SKU trong cùng sản phẩm (`422`) và giữa hai sản phẩm khác nhau (`409` unique index `uq_products_variants_sku`) | **PASS** | `acceptance.test.ts` (Group 2) |
| **T05** | PO nháp → chặn người tạo tự duyệt (`403 SELF_APPROVAL_FORBIDDEN`); người khác duyệt → `approved`, không tăng tồn kho | **PASS** | `acceptance.test.ts` (Group 3) |
| **T06** | Nhập kho từng phần (2/5) tăng `receivedQty=2`, `stock +2`, PO `partially_received`; chặn nhập vượt (`422 OVER_RECEIPT_EXCEEDED`) | **PASS** | `acceptance.test.ts` (Group 3) |
| **T07** | Trùng IMEI trong cùng lô nhập bị chặn (`422 DUPLICATE_IDENTIFIER_IN_BATCH`), không ghi thiết bị nào | **PASS** | `acceptance.test.ts` (Group 3) |
| **T08** | Trùng IMEI đã có trong DB (`409 DUPLICATE_IMEI`) rollback **toàn bộ** transaction phiếu nhập (không ghi sót IMEI hợp lệ đi kèm) | **PASS** | `acceptance.test.ts` (Group 3) |
| **T09** | Tranh chấp `2/1` máy cuối cùng: 2 yêu cầu `Promise.all` → đúng 1 thắng (`201`), 1 thua (`409`), `stock=0, reserved=1`, không âm kho | **PASS** | `acceptance.test.ts` (Group 4) + `benchmark.ts` |
| **T10** | Giữ hàng nguyên tử theo SKU/branch (`stock >= qty`), kiểm tra toàn vẹn qua `GET /api/inventory/reconcile` (`ok: true`) | **PASS** | `acceptance.test.ts` (Groups 4 & 12) |
| **T11** | Client gửi giá/chiết khấu giả mạo bị bỏ qua hoàn toàn; server tính giá authoritative từ `products.variants[]` | **PASS** | `acceptance.test.ts` (Group 4) |
| **T12** | Gửi lại `Idempotency-Key` cùng payload trả về đúng đơn hàng cũ, không giữ kho 2 lần | **PASS** | `acceptance.test.ts` (Group 4) |
| **T13** | Tái sử dụng `Idempotency-Key` với payload khác bị từ chối `409 IDEMPOTENCY_CONFLICT` | **PASS** | `acceptance.test.ts` (Group 4) |
| **T14** | Cập nhật giá catalog không làm biến đổi snapshot `unitPrice`/`total` của đơn hàng đã tạo trước đó | **PASS** | `acceptance.test.ts` (Group 4) |
| **T15** | Tranh chấp quota khuyến mãi (`quota=1`, 2 đơn đồng thời) → tối đa 1 đơn thành công, `reservedCount + usedCount <= quota` | **PASS** | `acceptance.test.ts` (Group 4) |
| **T16** | Webhook HMAC hợp lệ gửi lặp 3 lần chỉ thu tiền 1 lần (`capturedAmount` chính xác, lần 2 & 3 trả `200 duplicate: true`) | **PASS** | `acceptance.test.ts` (Group 5) |
| **T17** | Webhook sai chữ ký HMAC → `401 INVALID_WEBHOOK_SIGNATURE`; sai số tiền → `422 AMOUNT_MISMATCH` | **PASS** | `acceptance.test.ts` (Group 5) |
| **T18** | Webhook đến muộn sau khi đơn đã `cancelled` không làm sống lại đơn/giữ lại máy; tạo outbox `refund.reconcile_late_payment` | **PASS** | `acceptance.test.ts` (Group 5) |
| **T19** | Worker `runReservationExpirySweep` hủy đơn quá hạn giữ chỗ, nhả máy `available`; chạy lặp lần 2 không nhả tồn 2 lần | **PASS** | `acceptance.test.ts` (Group 5) |
| **T20** | Quét sai IMEI khi tạo vận đơn bị chặn `422 IMEI_MISMATCH` | **PASS** | `acceptance.test.ts` (Group 6) |
| **T21** | Đơn COD giao thành công (`delivered`) → máy `sold`, đơn `delivered_pending_settlement` (`capturedAmount=0`) cho đến khi `settle-cod` | **PASS** | `acceptance.test.ts` (Group 6) |
| **T22** | Sự kiện giao thất bại (`failed`) chuyển đơn sang `returning`, tuyệt đối không tăng `inventory.stock` | **PASS** | `acceptance.test.ts` (Group 6) |
| **T23** | Hủy đơn hàng đã `shipped` bị từ chối `409 ORDER_CANNOT_BE_CANCELLED` | **PASS** | `acceptance.test.ts` (Group 6) |
| **T24** | Partial unique index `uq_returns_open_device_partial` chặn mở phiếu trả hàng thứ 2 trên cùng thiết bị (`409 DUPLICATE_OPEN_RETURN`) | **PASS** | `acceptance.test.ts` (Group 7) |
| **T25** | Tranh chấp trần hoàn tiền: 2 lệnh hoàn `6.000.000đ` đồng thời trên đơn thu `10.000.000đ` → đúng 1 thành công (`202`), 1 chặn (`409`), giữ bất biến `refunded + refundReserved <= captured` | **PASS** | `acceptance.test.ts` (Group 5) |
| **T26** | Xác nhận hoàn tiền (`POST /api/refunds/:id/confirm`) chuyển `refundReserved -> refundedAmount` (hoặc giải phóng khi thất bại); thanh toán qua cổng thật ở phạm vi mô phỏng cục bộ | **PASS (Simulated Provider)** | `acceptance.test.ts` (Group 5); cổng thanh toán đối tác thật ngoài phạm vi MVP |
| **T27** | Hàng khách trả chuyển về trạng thái cách ly `quarantined` (`LOC_QUARANTINE`), không tự quay lại `available`/`stock` | **PASS** | `acceptance.test.ts` (Group 7) |
| **T28** | Tiếp nhận bảo hành giữ trạng thái `sold` / `ownership: customer` (`custodyStatus: store_custody`), không tăng `inventory.stock` | **PASS** | `acceptance.test.ts` (Group 8) |
| **T29** | Kiểm kê kho đánh dấu máy `reserved`/`shipped` là `requires_reconciliation` và chặn mọi điều chỉnh ghi giảm (`409 FORBIDDEN_STOCK_ADJUSTMENT`) | **PASS** | `acceptance.test.ts` (Group 10) |
| **T30** | Maker-checker trên kiểm kê kho (`403 MAKER_CHECKER_VIOLATION`) và chốt ca (`403 SELF_APPROVAL_FORBIDDEN`, bắt buộc lý do khi lệch tiền `422`) | **PASS** | `acceptance.test.ts` (Group 10) |
| **T31** | Thu tiền mặt tại quầy gắn ca đang mở + bàn giao `handover`: `reserved` giảm đúng 1 lần, không giảm kép `stock` | **PASS** | `acceptance.test.ts` (Group 5) |
| **T32** | Outbox pattern: `runOutboxBatch` xử lý sự kiện ngoài transaction, cập nhật `sent` / retry / `dead_letter` | **PASS** | `acceptance.test.ts` (Group 5) |
| **T33** | Báo cáo dòng tiền & doanh thu theo múi giờ Việt Nam `Asia/Ho_Chi_Minh` `[startUtc, endUtc)` loại chính xác giao dịch lệch 1 giây ngoài ngày | **PASS** | `acceptance.test.ts` (Group 11) |
| **T34** | Báo cáo tách bạch doanh thu bán hàng, dòng tiền ròng (`captured - refunded`), chi thu cũ; ẩn `totalCost`/`grossProfit` với user không có `reports:cost` | **PASS** | `acceptance.test.ts` (Group 11) |
| **T35** | Diễn tập `mongodump` + `mongorestore` vào DB độc lập `axist_restore_verify`, đối chiếu 100% số document, index và `$jsonSchema` validator | **PASS** | Mục 5 bên dưới (27 collections, 100 docs, 75 indexes, 11 validators khớp 100%) |
| **T36** | Đổi quyền / vô hiệu hóa tài khoản thu hồi phiên đăng nhập (Cookie + Bearer JWT) tức thì | **PASS** | `api.test.js` + `acceptance.test.ts` (Group 1) |
| **T37** | Chặn NoSQL operator injection (`$gt`, `$where`, `$ne`) trong body và query (`422`) + bắt buộc CSRF header `X-Requested-With` (`403`) | **PASS** | `api.test.js` + `acceptance.test.ts` (Group 1) |
| **T38** | Diễn tập Failover Replica Set 3 node (Primary step-down & automatic election) | **OUT OF SCOPE (P2)** | Môi trường đồ án dùng single-node replica set `rs0` (đã chốt tại `G0_DECISION_LOG.md` & `KE_HOACH_TRIEN_KHAI_MERN.md`) |

### 3.2. Ma trận Ca Kiểm Thử Bổ Sung NoSQL & UI (`N01–N12`)

| Mã | Nội dung kiểm thử | Trạng thái | Bằng chứng xác minh |
|---|---|---|---|
| **N01** | Tạo danh mục động mới (`CAT_AUDIO`) với thuộc tính tùy biến chưa từng tồn tại, không đổi code/schema DB | **PASS** | `acceptance.test.ts` (Group 2) + UI `CategoriesPage`/`ProductsPage` |
| **N02** | Đa hình trong cùng collection `products` (smartphone, smartwatch, phụ kiện, audio), lọc `spec.*`, validator DB chặn dữ liệu lõi sai (code `121`) | **PASS** | `acceptance.test.ts` (Group 2) |
| **N03** | Chặn trùng SKU nội bộ & liên sản phẩm; chặn trùng định danh IMEI/Serial trên unique index `uq_devices_identifiers` | **PASS** | `acceptance.test.ts` (Groups 2 & 3) |
| **N04** | Tranh chấp `101/100`: 101 đơn đồng thời cho 100 thiết bị → **100 thành công, 1 `OUT_OF_STOCK`, 0 lỗi hệ thống, 0 oversell**, mỗi thiết bị gắn đúng 1 đơn duy nhất | **PASS** | `acceptance.test.ts` (Group 4) + `benchmark.ts` |
| **N05** | Bảo hành tính hạn theo tháng lịch từ snapshot đơn hàng lúc bán (bỏ qua thay đổi catalog về sau), máy khách không tăng tồn kho | **PASS** | `acceptance.test.ts` (Group 8) |
| **N06** | Thu cũ máy đã bán tại cửa hàng (`store_sold`) tái sử dụng đúng `Device._id` cũ, kiểm định + maker-checker duyệt giá | **PASS** | `acceptance.test.ts` (Group 9) |
| **N07** | Xác nhận mua lại thu cũ có `Idempotency-Key` gửi lặp 2 lần chỉ tăng `quarantined` đúng 1 lần (`X-Idempotent-Replayed: true`) | **PASS** | `acceptance.test.ts` (Group 9) |
| **N08** | Duyệt tái bán (`quarantined -> available`) giữ nguyên 100% snapshot đơn bán ban đầu (`unitPrice`, `unitCosts`, `total`) | **PASS** | `acceptance.test.ts` (Group 9) |
| **N09** | Báo cáo tổng hợp đối chiếu thủ công: `salesRevenue`, `totalCost`, `grossProfit`, `netCash`, `tradeInOutflow` và biên ngày Việt Nam `+07:00` | **PASS** | `acceptance.test.ts` (Group 11) |
| **N10** | Responsive viewport (Storefront & Dashboard), không tràn ngang, breakpoint thanh điều hướng 833/834px | **PASS (Verified G1–G4 / Build)** | Hoàn thiện trong G1–G4; `npm run lint` & `npm run build` sạch; chưa tích hợp automated Playwright visual regression trong G9 |
| **N11** | Truy cập bàn phím (drawer/modal/swatch), hiển thị lỗi từng field (`fieldErrors`), `prefers-reduced-motion` | **PASS (Verified G1–G4 / Build)** | Hoàn thiện trong G1–G4; UI primitives & `FeedbackStates` đã qua `tsc -b` + `oxlint` |
| **N12** | Trạng thái loading / empty / error / 403 / 409 / 422 / hết phiên (`401`) rõ ràng từ API đến UI | **PASS** | Error contract chuẩn `{ code, message, fieldErrors, requestId }` kiểm chứng xuyên suốt 18 test + `client/src/lib/api.ts` |

---

## 4. Tóm Tắt Kết Quả Benchmark MongoDB 8.0 (`seed = 20261202`)

Chi tiết đầy đủ nằm tại:
- Báo cáo: [`benchmarks/BENCHMARK_REPORT.md`](../benchmarks/BENCHMARK_REPORT.md)
- Dữ liệu gốc: [`benchmarks/results.json`](../benchmarks/results.json) & [`benchmarks/results.csv`](../benchmarks/results.csv)
- Biểu đồ trực quan: [`benchmarks/benchmark_chart.svg`](../benchmarks/benchmark_chart.svg)

**Quy mô dữ liệu (DB độc lập `axist_benchmark_db`):** 10 danh mục · 50.000 sản phẩm đa hình · 20.000 thiết bị · 60.000 `device_events` · 20.000 đơn hàng · 20.000 thanh toán. (3 lần warm-up + 20 lần đo mỗi truy vấn).

| Truy vấn | Before Index (`COLLSCAN`) | After Index (`IXSCAN`) | Docs Examined (Before → After) | Tăng tốc (p95) |
|---|---|---|---|---:|
| Dynamic Spec + Category (50k `products`) | p50 `37.46ms` / p95 `58.69ms` | p50 `3.48ms` / p95 `4.02ms` (`idx_products_specs_wildcard`) | 50,000 → **220** (-99.56%) | **14.6x** |
| Wildcard Spec Filter (50k `products`) | p50 `45.50ms` / p95 `57.37ms` | p50 `5.60ms` / p95 `10.04ms` (`idx_products_specs_wildcard`) | 50,000 → **220** (-99.56%) | **5.71x** |
| IMEI Exact Lookup (20k `devices`) | p50 `12.41ms` / p95 `14.84ms` | p50 `3.28ms` / p95 `7.18ms` (`uq_devices_identifiers`) | 20,000 → **1** (-100%) | **2.07x** |
| Device Event Timeline (60k `device_events`) | p50 `36.01ms` / p95 `51.42ms` | p50 `1.77ms` / p95 `6.42ms` (`idx_device_events_timeline`) | 60,000 → **3** (-100%) | **8.01x** |
| Cash-Flow 7d VN TZ (20k `payments`) | p50 `33.89ms` / p95 `54.56ms` | p50 `10.11ms` / p95 `13.33ms` (`idx_payments_status_succeededAt`) | 20,000 → **1,476** (-92.62%) | **4.09x** |
| Daily Revenue 7d VN TZ (20k `orders`) | p50 `29.35ms` / p95 `38.42ms` | p50 `10.11ms` / p95 `12.96ms` (`idx_orders_status_fulfilledAt`) | 20,000 → **1,436** (-92.82%) | **2.96x** |

**Kiểm thử tranh chấp đồng thời (Snapshot Transactions):**
- **`2/1` Last Device Race:** `succeeded = 1`, `outOfStock = 1`, `transientConflict = 0`, `oversell = 0`, `finalStock = 0`, `finalReserved = 1` (`60.70 ms`) → **PASS**.
- **`101/100` Oversell Stress (25 parallel workers):** `succeeded = 100`, `outOfStock = 1`, `transientConflict = 0`, `oversell = 0`, `finalStock = 0`, `finalReserved = 100`, `uniqueOrders = 100` (`1,478.18 ms`) → **PASS**.

---

## 5. Biên Bản Diễn Tập Backup & Restore Thực Tế (T35)

Đã thực thi trực tiếp bên trong container `axist-mongodb-rs0` (MongoDB `8.0.38`) trên cơ sở dữ liệu `axist_phone_store`, khôi phục vào cơ sở dữ liệu độc lập `axist_restore_verify`, đối chiếu toàn phần và dọn dẹp sạch sau kiểm chứng:

```bash
# Sao lưu nén gzip
docker exec axist-mongodb-rs0 mongodump \
  --uri="mongodb://127.0.0.1:27017/axist_phone_store?replicaSet=rs0" \
  --archive=/tmp/axist-backup-verify.archive.gz --gzip

# Khôi phục vào DB độc lập axist_restore_verify
docker exec axist-mongodb-rs0 mongorestore \
  --uri="mongodb://127.0.0.1:27017/?replicaSet=rs0" \
  --archive=/tmp/axist-backup-verify.archive.gz --gzip \
  --nsFrom="axist_phone_store.*" --nsTo="axist_restore_verify.*"
```

| Chỉ số đo thực tế | Giá trị |
|---|---|
| Thời gian `mongodump` (`--gzip`) | **300 ms** |
| Kích thước file archive nén | **15,336 bytes** (14.98 KB) |
| Thời gian `mongorestore` (`axist_restore_verify`) | **4,948 ms** |
| Số collection đối chiếu khớp 100% | **27 / 27** |
| Số document đối chiếu khớp 100% | **100 / 100** (0 failed) |
| Số index đối chiếu khớp 100% (unique, partial, wildcard, compound, TTL) | **75 / 75** |
| Số native `$jsonSchema` validator khớp 100% byte-for-byte | **11 / 11** |
| Sai lệch phát hiện (`mismatches`) | **`[]` (0 sai lệch)** |
| Trạng thái dọn dẹp sau kiểm thử | Đã `dropDatabase()` `axist_restore_verify` & xóa `/tmp/axist-backup-verify.archive.gz` |

---

## 6. Kịch Bản Demo Trước Giảng Viên (Khớp `Y_Tuong` Mục 10)

1. **Bước 1 — Flexible Schema (Danh mục động không sửa DB/Code):**
   - Đăng nhập `manager@axist.vn` (`Axist@2026`) → vào **Quản trị → Danh mục** (`/dashboard/categories`).
   - Tạo danh mục mới `CAT_AUDIO` ("Tai nghe Hi-Res") với các thuộc tính động: `driverMm` (`number`, filterable), `anc` (`boolean`, filterable), `codec` (`enum: AAC, LDAC, aptX`, filterable).
2. **Bước 2 — Polymorphic Pattern & Bộ lọc tự thích ứng:**
   - Vào **Sản phẩm** (`/dashboard/products`) → tạo sản phẩm "Sony WH-1000XM6" thuộc `CAT_AUDIO`; chỉ rõ form thông số tự sinh từ định nghĩa thuộc tính động và thử nhập sai kiểu (ví dụ chữ vào `driverMm`) để thấy validation chặn `422`.
   - Mở Storefront (`/products`) → chọn danh mục mới → bộ lọc `spec.*` tự thích ứng và trả kết quả ngay qua Wildcard Index `specifications.$**`.
3. **Bước 3 — Vòng đời IMEI, Nhập kho, Bán hàng, Bảo hành & Thu cũ:**
   - Đăng nhập `warehouse@axist.vn` → tạo & nhập kho theo IMEI (thử nhập trùng IMEI để thấy transaction rollback toàn phiếu).
   - Đăng nhập `sales@axist.vn` / `cashier@axist.vn` → tạo đơn POS, thu tiền mặt trong ca mở, bàn giao máy (`reserved -> sold`).
   - Đăng nhập `tech@axist.vn` → tiếp nhận bảo hành (chứng minh hạn bảo hành lấy theo snapshot đơn hàng & không tăng tồn kho) hoặc kiểm định thu cũ máy đã bán → `manager@axist.vn` duyệt → `cashier@axist.vn` xác nhận mua lại → `manager@axist.vn` duyệt tái bán.
   - Mở **Chi tiết thiết bị** (`/dashboard/devices/:id`) để xem toàn bộ timeline `device_events` (`import -> reserve -> sale -> warranty_in/trade_in -> resale_approved`).
4. **Bước 4 — Chống bán vượt tồn kho (Concurrency `2/1` & `101/100`):**
   - Chạy trực tiếp `TEST_MONGO_URI="mongodb://127.0.0.1:27017/?replicaSet=rs0" npm test` trên terminal và chỉ vào log `T09 Concurrency 2/1` (đúng 1 thắng / 1 `409`) và `N04 Concurrency 101/100` (`succeeded=100, outOfStock=1, oversell=0`), sau đó gọi `GET /api/inventory/reconcile` cho thấy `ok: true, discrepancies: []`.
5. **Bước 5 — Báo cáo Aggregation Pipeline & Phân quyền Giá vốn:**
   - Mở **Báo cáo** (`/dashboard/reports`) bằng `manager@axist.vn` (thấy đầy đủ Doanh thu, Giá vốn, Lãi gộp, Dòng tiền ròng, Chi thu cũ tách biệt theo múi giờ Việt Nam `+07:00`).
   - Đăng nhập `cashier@axist.vn` vào cùng màn hình để chứng minh API ẩn hoàn toàn `totalCost` và `grossProfit`.
6. **Bước 6 — Trình bày Benchmark & Giải thích Kiến trúc MongoDB:**
   - Mở [`benchmarks/benchmark_chart.svg`](../benchmarks/benchmark_chart.svg) và [`benchmarks/BENCHMARK_REPORT.md`](../benchmarks/BENCHMARK_REPORT.md): trình bày sự khác biệt `COLLSCAN` (50.000–60.000 docs, 51–59ms) vs `IXSCAN` (1–220 docs, 4–10ms, tăng tốc lên tới **14.6x**) và lý giải quyết định *Embed* (`variants`, `specifications`, `order.items` snapshot) vs *Reference* (`devices`, `device_events`, `payments`).

---

## 7. Giới Hạn Còn Mở & Phạm Vi Ngoài MVP (Ghi Nhận Trung Thực)

- **Replica Set 1 node (`rs0`):** Hỗ trợ đầy đủ multi-document snapshot transaction và xác minh tính nhất quán ACID cục bộ, nhưng **chưa** kiểm thử failover nhiều node (**T38**) hoặc độ trễ mạng replication liên máy chủ (phạm vi P2).
- **Cổng thanh toán & Vận chuyển đối tác:** Endpoint webhook HMAC-SHA256 (`/api/payments/webhook`) và webhook vận chuyển (`/api/shipping/events`) cùng Outbox pattern đã hoàn chỉnh và kiểm thử tự động, nhưng sử dụng chữ ký/payload mô phỏng nội bộ (chưa đấu nối tài khoản merchant thật của VNPay/MoMo/GHN).
- **Kiểm thử E2E trình duyệt tự động:** Các tiêu chí UI/accessibility (`N10–N12`) đã được rà soát ở G1–G4 và xác minh qua TypeScript/Vite/Oxlint; dự án chưa cấu hình thêm suite Playwright E2E tự động ở G9.
- **Đa chi nhánh:** Schema và unique index `(sku, branchId)` đã sẵn sàng cho đa chi nhánh; MVP vận hành chuẩn trên chi nhánh `CN01` và chưa triển khai luồng điều chuyển hàng liên chi nhánh.
