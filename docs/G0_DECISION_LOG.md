# G0 — Decision Log, Permission Matrix, State Machines & Data Dictionary

Ngày lập: 02/12/2026  
Dự án: **AxistPhoneStore** — Hệ thống quản lý cửa hàng smartphone trên MERN (MongoDB 8.0 + Express 5 + React 19 + Node.js 24 LTS + TypeScript).  
Nguồn tham chiếu: `KE_HOACH_TRIEN_KHAI_MERN.md`, `design.md`, `Y_Tuong_Do_An_NoSQL_Smartphone_MongoDB.md`, `BaoCao_NoSQL_QuanLyCuaHangSmartphone.docx`.

---

## 1. Baseline Audit (G0.1)

- **Runtime:** Node.js `v24.23.0`, npm `11.21.3`, Docker `29.9.3`.
- **Lint (`npm run lint`):** PASS (`oxlint --deny-warnings`: 0 warnings, 0 errors trên client 52 files & server 15 files).
- **Build (`npm run build`):** PASS (`tsc -b && vite build` và `tsc`).
- **Tests (`npm test`):** 3 passed, 1 skipped (do chưa cấu hình `TEST_MONGO_URI`).
- **Tái sử dụng scaffold:** Giữ `client/src/components/ui`, `client/src/api/client.ts`, cấu trúc Express/CSRF/Helmet/Rate-limit; thay thế toàn bộ nội dung demo bằng Design System theo `design.md` và các module nghiệp vụ P0 + P1.

---

## 2. Các Quyết Định Kiến Trúc Đã Chốt (G0.2 & G0.3)

| ID | Chủ đề | Quyết định |
|---|---|---|
| D01 | Schema Products & Variants | Nhúng `products.variants[]` theo `Y_Tuong`; mỗi `sku` là duy nhất toàn hệ thống (unique index + service check trùng trong cùng document). `GET /api/skus` trả projection từ `products.variants[]`. |
| D02 | Thuộc tính động | Dùng `categories.attributes[]` + `products.specifications` (object lồng nhau giới hạn độ sâu ≤ 3). Wildcard index `specifications.$**`. Chặn key bắt đầu `$` hoặc prototype pollution (`__proto__`, `constructor`, `prototype`). |
| D03 | Tồn kho & Thiết bị | Giữ `inventory` (unique `(sku, branchId)`) với 4 bucket `stock`, `reserved`, `shipped`, `quarantined` và `devices` (1 máy vật lý = 1 document). Hàng serialized (`trackingMode: 'serialized'`) bắt buộc đối chiếu khớp 1-1 giữa `inventory` và đếm `devices`; hàng phụ kiện (`trackingMode: 'bulk'`) quản lý bằng `inventory` + `inventory_movements`. |
| D04 | Định danh thiết bị | `devices.identifiers[]` lưu mảng chuẩn hóa có namespace (`imei:350...`, `serial:APPLE:...`) + `imei` chính (15 chữ số cho smartphone). Unique index trên `identifiers` chặn trùng chéo giữa IMEI chính và phụ. |
| D05 | Tiền tệ | MongoDB lưu `Decimal128` (`currency: "VND"`). API nhận và trả chuỗi số nguyên đồng (`"29990000"`). Server tính toán bằng `BigInt` nguyên đồng, không dùng float nhị phân. Frontend định dạng `29.990.000đ`. |
| D06 | Thời gian & Múi giờ | Lưu `BSON Date` UTC, trả ISO 8601. Gom nhóm báo cáo ngày theo `Asia/Ho_Chi_Minh` (`[startUtc, endUtc)`). |
| D07 | Chi nhánh & Vị trí kho | MVP mặc định `branchId: "CN01"`, giữ `locationId` phân biệt khu bán (`LOC_SALES`), kho lưu (`LOC_STORAGE`), khu cách ly (`LOC_QUARANTINE`). |
| D08 | Trạng thái chữ thường | Contract API và DB dùng `snake_case` chữ thường nhất quán (`available`, `reserved`, `shipped`, `sold`, `quarantined`, `return_to_supplier`, `written_off`; `pending_payment`, `confirmed_cod`, `paid`, `delivered_pending_settlement`, `completed`, `returning`, `cancelled`). |
| D09 | Giới hạn nghiệp vụ | Tối đa 50 thuộc tính/danh mục, 100 variants/product, 10 thiết bị serialized/đơn, 200 thiết bị/phiếu nhập, 5 địa chỉ/khách. |
| D10 | Toast & Frontend UI | Chuẩn hóa dùng `sonner` (bỏ trùng lặp với `react-toastify`). CSS gốc áp dụng tokens `design.md` (`#f5f5f7`, `#ffffff`, `#1d1d1f`, `#6e6e73`, `#0071e3`, `#b64400`, radius `28px`, fluid gutter). |
| D11 | Môi trường cấu hình | Chuẩn hóa `MONGO_URI` (hỗ trợ fallback `MONGODB_URI`), `JWT_SECRET`, `PORT`, `RESERVATION_MINUTES=15`, `PAYMENT_WEBHOOK_SECRET`, `OUTBOX_BATCH_SIZE=20`. |

---

## 3. Ma Trận Phân Quyền RBAC (7 Vai Trò)

| Vai trò | Quyền chính | Giới hạn bắt buộc |
|---|---|---|
| `admin` | Quản lý tài khoản/vai trò, danh mục động, cấu hình hệ thống, xem audit, thao tác quản trị | Không mặc định tạo nhân viên khi khách đăng ký; đổi quyền tăng `sessionVersion` |
| `manager` | Duyệt PO, duyệt giá/khuyến mãi, duyệt thu cũ, duyệt đổi trả/hoàn tiền, duyệt kiểm kê, chốt ca, báo cáo (gồm giá vốn/lãi gộp) | Không tự duyệt chứng từ do chính mình lập (maker-checker) |
| `sales` | Tra cứu catalog/tồn, quản lý khách hàng, lập đơn POS, hủy đơn chưa xuất | Không sửa giá vốn, không duyệt hoàn tiền, không xem giá vốn trừ khi được cấp quyền |
| `warehouse` | Lập PO, nhận hàng & quét IMEI (Goods Receipt), xuất giao hàng (Shipment), lập kiểm kê | Không tự duyệt PO hoặc biên bản kiểm kê do mình lập |
| `technician` | Tiếp nhận & xử lý bảo hành, kiểm định máy thu cũ / đổi trả | Không chuyển máy khách gửi bảo hành sang `available` |
| `cashier` | Mở/chốt ca, xác nhận thu tiền mặt/chuyển khoản, lập yêu cầu hoàn đã duyệt | Tách khỏi quyền tự duyệt hoàn vượt hạn mức |
| `customer` | Xem catalog công khai, giỏ hàng/checkout online, xem đơn hàng & bảo hành của chính mình | Ownership check nghiêm ngặt; không đọc giá vốn, IMEI kho, hoặc dữ liệu khách khác |

---

## 4. Danh Mục Route Map (UI01–UI20)

- **Storefront (Public / Customer):**
  - `UI01` `/` — Trang chủ Apple Store Editorial (Hero, CategoryNav, Shelves sản phẩm mới / máy cũ / phụ kiện / dịch vụ, QuickLinks, Footer)
  - `UI02` `/products` — Danh mục & bộ lọc động theo `categories.attributes[]`, sort, phân trang, lưu URL query
  - `UI03` `/products/:id` — Chi tiết sản phẩm, chọn SKU/màu/dung lượng, thông số kỹ thuật động, tồn khả dụng
  - `UI16` `/cart`, `/checkout`, `/account/orders` — Giỏ hàng, đặt hàng online, theo dõi đơn & bảo hành của khách
  - `UI04` `/login`, `/signup` — Đăng nhập / đăng ký tài khoản
- **Dashboard (Staff / Admin):**
  - `UI04` `/dashboard` — Tổng quan công việc theo vai trò
  - `UI05` `/dashboard/categories` — Quản lý danh mục & Attribute Builder (kèm live preview form + filter)
  - `UI06` `/dashboard/products` — Quản lý sản phẩm, form thông số động, quản lý `variants[]`/SKU
  - `UI07` `/dashboard/inventory`, `/dashboard/devices/:id` — Tồn kho theo bucket, danh sách thiết bị, tra IMEI & timeline sự kiện
  - `UI08` `/dashboard/suppliers`, `/dashboard/purchases` — Nhà cung cấp, lập & duyệt đơn mua hàng (PO)
  - `UI09` `/dashboard/receipts` — Nhập kho (Goods Receipt), quét IMEI từng phần/đủ, phát hiện trùng
  - `UI10` `/dashboard/pos` — Bán hàng tại quầy (quét IMEI/chọn SKU, khách hàng, thanh toán, idempotency)
  - `UI11` `/dashboard/orders`, `/dashboard/orders/:id` — Quản lý đơn hàng, snapshot, thanh toán, bàn giao, hủy
  - `UI12` `/dashboard/customers` — Hồ sơ khách hàng, lịch sử mua và bảo hành
  - `UI13` `/dashboard/warranties` — Tiếp nhận, chẩn đoán, sửa chữa và bàn giao bảo hành
  - `UI14` `/dashboard/trade-ins` — Thu cũ đổi mới (Kiểm định → Định giá → Duyệt → Mua lại → Tái bán)
  - `UI15` `/dashboard/reports` — Báo cáo Aggregation (Doanh số, Lãi gộp, Dòng tiền, Top sản phẩm, Tồn kho, Thu cũ, Tỷ lệ bảo hành)
  - `UI17` `/dashboard/returns` — Đổi trả, nhận cách ly, duyệt hoàn tiền có hạn mức `refundReserved`
  - `UI18` `/dashboard/shipments` — Xuất giao đúng IMEI, vận đơn, trạng thái giao & đối soát COD
  - `UI19` `/dashboard/stock-counts`, `/dashboard/shifts` — Kiểm kê tồn kho có duyệt & Mở/Chốt ca bán hàng
  - `UI20` `/dashboard/promotions`, `/dashboard/users` — Khuyến mãi có quota & Quản trị người dùng/RBAC

---

## 5. Error & Response Contract

```json
{
  "code": "CONFLICT_OUT_OF_STOCK",
  "message": "Thiết bị không còn khả dụng hoặc tồn kho không đủ.",
  "fieldErrors": { "imei": "IMEI này đang được giữ cho đơn khác." },
  "requestId": "req_01J..."
}
```
- HTTP Codes: `200`, `201`, `202`, `400`, `401` (hết phiên), `403` (sai quyền/ownership), `404`, `409` (xung đột trạng thái/trùng/idempotency mismatch), `422` (validation).
- List Response: `{ "data": [...], "pageInfo": { "page": 1, "limit": 20, "total": 120, "hasNext": true, "nextCursor": null } }`.
