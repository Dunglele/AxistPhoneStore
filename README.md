<div align="center">

# AxistPhoneStore

**Hệ Thống Quản Lý Cửa Hàng Smartphone & Bán Lẻ Đa Kênh trên MERN Stack + MongoDB 8.0 (Replica Set / Atlas)**

[![MongoDB](https://img.shields.io/badge/MongoDB-8.0_Replica_Set_%2F_Atlas-47A248?style=flat-square&logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![Express](https://img.shields.io/badge/Express-5.3-000000?style=flat-square&logo=express&logoColor=white)](https://expressjs.com/)
[![React](https://img.shields.io/badge/React-19.3-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8.3-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vite.dev/)
[![Tests](https://img.shields.io/badge/Integration_Tests-20%2F20_PASS-008009?style=flat-square)](#9-kiểm-thử-benchmark--nghiệm-thu)

*Thiết kế chuẩn Apple StoreKit · Danh mục thuộc tính động (Flexible Schema) · Truy xuất vòng đời từng IMEI · Giao dịch đa tài liệu ACID chống bán vượt tồn kho*

</div>

---

## Mục Lục

1. [Tổng Quan & Điểm Nhấn Kiến Trúc](#1-tổng-quan--điểm-nhấn-kiến-trúc)
2. [Công Nghệ Sử Dụng](#2-công-nghệ-sử-dụng)
3. [Khởi Chạy Nhanh (Local Development)](#3-khởi-chạy-nhanh-local-development)
4. [Cấu Hình Biến Môi Trường](#4-cấu-hình-biến-môi-trường)
5. [Tài Khoản Demo & Phân Quyền 7 Vai Trò (RBAC)](#5-tài-khoản-demo--phân-quyền-7-vai-trò-rbac)
6. [Bản Đồ Màn Hình (Storefront & Dashboard)](#6-bản-đồ-màn-hình-storefront--dashboard)
7. [Kiến Trúc Cơ Sở Dữ Liệu MongoDB 8.0](#7-kiến-trúc-cơ-sở-dữ-liệu-mongodb-80)
8. [Tổng Quan REST API & Bảo Mật](#8-tổng-quan-rest-api--bảo-mật)
9. [Kiểm Thử, Benchmark & Nghiệm Thu](#9-kiểm-thử-benchmark--nghiệm-thu)
10. [Cấu Trúc Thư Mục Dự Án](#10-cấu-trúc-thư-mục-dự-án)
11. [Triển Khai Production & Xử Lý Sự Cố](#11-triển-khai-production--xử-lý-sự-cố)

---

## 1. Tổng Quan & Điểm Nhấn Kiến Trúc

**AxistPhoneStore** là hệ thống quản lý bán lẻ thiết bị công nghệ toàn diện (Smartphone, Tablet, Smartwatch, Phụ kiện, Máy thu cũ) kết hợp cửa hàng trực tuyến (**Storefront**) và hệ thống vận hành nội bộ (**Dashboard**), giải quyết triệt để các bài toán cốt lõi của bán lẻ thiết bị theo số định danh:

- **Danh mục động & Sản phẩm đa hình (Flexible Schema & Polymorphic Pattern):** Thêm mới loại thiết bị (VD: Tai nghe, Laptop, Smartwatch) và bộ thông số động ngay trên giao diện quản trị — form nhập liệu, validation kiểu dữ liệu và bộ lọc storefront tự động thích ứng không cần sửa schema DB hay viết lại JSX.
- **Phân tách rõ ràng `Product` → `SKU (Variant)` → `Device (IMEI/Serial)`:** Theo dõi toàn bộ vòng đời vật lý của từng chiếc máy qua sổ sự kiện bất biến `device_events` (*nhập kho → giữ chỗ → bán/giao → bảo hành giữ hộ → thu cũ kiểm định → tái bán*).
- **Chống bán vượt tồn kho tuyệt đối (ACID Snapshot Transactions):** Giữ chỗ nguyên tử `stock >= qty` kết hợp cập nhật trạng thái `devices` trong cùng một MongoDB Replica Set Transaction; đã kiểm chứng tranh chấp `2/1` và `101/100` với **0 oversell**.
- **Tài chính chuẩn xác & Kiểm soát nội bộ (Maker-Checker):** Toàn bộ tiền tệ lưu bằng `Decimal128` (VND), giá do server quyết định (authoritative pricing), snapshot giá vốn theo từng thiết bị, tách bạch người lập / người duyệt trên PO, kiểm kê, chốt ca, đổi trả và thu cũ.
- **Trải nghiệm người dùng toàn diện, Storefront Builder & Hiệu năng mượt mà:** Giao diện Storefront theo hệ thống thiết kế Apple StoreKit (`#f5f5f7`, `28px` radius, `#0071e3`, logo thương hiệu monochrome tối giản, Mega Dropdown 60fps+), **Trung tâm tài khoản 6 phân hệ** cho khách đăng nhập, **Storefront CMS (`/dashboard/storefront`)** cho phép chỉnh sửa toàn bộ các section kệ **`sk-shelf`** (thêm mới theo 4 mẫu, sắp xếp thứ tự, bật/tắt, chọn nguồn sản phẩm động/thủ công, tùy biến thẻ Editorial & cột 2 thẻ xếp chồng `313×240`, tùy biến kệ sản phẩm liên quan) và **Hero Carousel** kèm xem trước WYSIWYG trực tiếp, **Upload ảnh Signed Cloudinary qua Backend** (không lộ secret), form thêm/sửa sản phẩm cô lập state (`ProductEditorModal`) không giật lag và **phân trang thống nhất (`PaginationBar`) trên toàn bộ 18 màn hình danh sách/bảng**.
- **Axist SEO Suite chuẩn Plugin WordPress (Yoast SEO / Rank Math — `/dashboard/seo`):** Quản trị toàn diện SEO On-page & Technical SEO gồm **SEO Audit tự động (chấm điểm 0–100)**, trình chỉnh sửa Snippet có **xem trước Google SERP Desktop/Mobile & thẻ chia sẻ Facebook/Zalo**, hộp tối ưu SEO riêng cho từng sản phẩm tích hợp sẵn trong `ProductEditorModal` (kèm nút tự động tối ưu hàng loạt), xuất **Schema.org JSON-LD** (`MobilePhoneStore`, `WebSite SearchAction`, `Product + Offer VND`, `CollectionPage`, `BreadcrumbList`), **XML Sitemap động (`/sitemap.xml`)**, **`robots.txt` động (`/robots.txt`)**, xác minh Google/Bing Webmaster và **Redirect Manager 301/302**.
- **Trợ lý AI Chat giao diện Facebook Messenger PC (`MessengerAiChat` + n8n Webhook):** Nút chat nổi mang biểu tượng Axist ở góc dưới phải toàn bộ Storefront, mở cửa sổ hội thoại chuẩn Messenger Desktop (bong bóng gom nhóm, hiệu ứng đang gõ, nút 👍/Gửi, gợi ý câu hỏi nhanh, thẻ sản phẩm bấm xem trực tiếp). Hỗ trợ kết nối thẳng workflow AI **n8n** qua biến môi trường `VITE_N8N_CHAT_WEBHOOK_URL` và tự động fallback về AI tra cứu trực tiếp API cửa hàng khi chưa cấu hình n8n.
- **Báo cáo tài chính & Phân tích trực quan:** Biểu đồ miền (AreaChart gradient) dòng tiền theo chuỗi ngày liên tục (`dailySeries`) & biểu đồ cột (BarChart) sản phẩm bán chạy bằng Recharts theo múi giờ `Asia/Ho_Chi_Minh`, đi kèm bộ lệnh seed 30 sản phẩm đa dạng và 26 ngày dữ liệu phân tích lịch sử.

```mermaid
flowchart LR
    UI["React 19 + Vite<br/>Storefront & Dashboard"] -->|HTTPS / Axios + CSRF Header| API["Express 5 REST API<br/>Auth, RBAC, Validation, Signed Upload"]
    API --> SVC["Domain Services<br/>Atomic Transactions & Idempotency"]
    API -->|Signed REST Upload| CDN["Cloudinary CDN<br/>(Fallback: Local Canvas)"]
    SVC --> DB[("MongoDB 8.0 (Local rs0 / Cloud Atlas)<br/>27 Collections · 11 Validators · 49 Indexes")]
    WORKER["Background Workers<br/>Reservation Expiry & Outbox"] --> SVC
    SVC --> AUDIT["Immutable Audit Logs<br/>& Device Events Timeline"]
```

---

## 2. Công Nghệ Sử Dụng

| Tầng hệ thống | Công nghệ & Phiên bản | Vai trò chính |
| :--- | :--- | :--- |
| **Frontend** | React `19.3`, TypeScript `7.0`, Vite `8.3`, Tailwind CSS `4.3` | SPA Storefront + Dashboard, React Router `7.18`, Recharts `3.8`, Sonner, Lucide Icons, Radix UI |
| **Backend** | Node.js `>=24.16`, Express `5.3`, Mongoose `9.11`, TypeScript `7.0` | REST API, Multi-document Transactions, RBAC, HMAC Webhooks, Outbox Workers |
| **Cơ sở dữ liệu** | MongoDB `8.0` (Docker Replica Set `rs0` hoặc **MongoDB Cloud Atlas**) | Native `$jsonSchema` / `$expr` strict validators, Wildcard & Partial Unique Indexes, Decimal128 |
| **Lưu trữ ảnh** | Cloudinary REST API (Backend Signed Upload) | Ký SHA-1 an toàn trên server (`POST /api/uploads/image`), fallback nén `<canvas>` khi offline |
| **Bảo mật** | `helmet`, `bcryptjs`, `jsonwebtoken`, `express-rate-limit`, `cors` | HttpOnly Cookie + Bearer JWT, `sessionVersion` revocation, chống NoSQL Injection & CSRF |
| **Chất lượng mã** | `oxlint --deny-warnings`, `tsc`, `node:test` (`tsx`) | Zero-warning linting, kiểm tra kiểu nghiêm ngặt, 20 bộ test tích hợp trên MongoDB thật |

---

## 3. Khởi Chạy Nhanh (Local Development)

### Yêu cầu hệ thống
- **Node.js** `>= 24.16.0` và **npm** `>= 10`
- **Docker** & **Docker Compose** (để khởi chạy MongoDB 8.0 Replica Set `rs0` hỗ trợ Transaction)

### Các bước cài đặt & chạy ứng dụng

```bash
# 1. Cài đặt toàn bộ dependencies cho cả monorepo (client + server)
npm install

# 2. Tạo file cấu hình môi trường (nếu chưa có)
cp -n server/.env.example server/.env
cp -n client/.env.example client/.env
# Lưu ý: điền chuỗi JWT_SECRET (tối thiểu 32 ký tự) vào server/.env

# 3. Khởi chạy MongoDB 8.0 Replica Set (rs0) trên 127.0.0.1:27017
docker compose up -d

# 4. Chạy migration áp dụng 11 native $jsonSchema validators & 49 indexes (idempotent)
npm --prefix server run migrate

# 5. Nạp dữ liệu mẫu nền (7 vai trò, 5 danh mục, 7 sản phẩm / 14 SKUs, 20 thiết bị)
npm --prefix server run seed

# 5b. (Khuyến nghị cho Demo) Mở rộng danh mục lên 30 sản phẩm đa dạng (5 danh mục, 118+ IMEI)
npm --prefix server run seed:catalog30

# 5c. (Khuyến nghị cho Biểu đồ Báo cáo) Nạp thêm 24 đơn hàng lịch sử trải đều 26 ngày, hoàn tiền, thu cũ & bảo hành
npm --prefix server run seed:analytics

# 6. Khởi chạy đồng thời Frontend (:3000) và Backend (:5000)
npm run dev
```

Sau khi khởi chạy thành công:
- **Storefront (Cửa hàng):** [http://localhost:3000](http://localhost:3000)
- **Dashboard (Quản trị):** [http://localhost:3000/dashboard](http://localhost:3000/dashboard)
- **API Health Check:** [http://localhost:5000/api/health](http://localhost:5000/api/health)

### Chuyển sang MongoDB Cloud Atlas

MongoDB Cloud Atlas mặc định đã chạy dưới dạng Replica Set nên hỗ trợ đầy đủ Multi-Document ACID Transactions mà không cần chạy Docker MongoDB cục bộ:

1. Trên **Atlas Dashboard**:
   - **Database Access:** tạo user có quyền `readWrite` trên database `axist_phone_store` (hoặc `readWriteAnyDatabase`).
   - **Network Access:** thêm IP máy hiện tại (hoặc `0.0.0.0/0` cho môi trường dev/demo).
2. Cập nhật `MONGO_URI` trong `server/.env` (chú ý ghi rõ tên database `/axist_phone_store` trước dấu `?`):
   ```env
   MONGO_URI=mongodb+srv://<username>:<password>@<cluster-host>.mongodb.net/axist_phone_store?retryWrites=true&w=majority&appName=AxistPhoneStore
   ```
3. Chạy tuần tự migration và seed trực tiếp lên Atlas:
   ```bash
   npm --prefix server run migrate
   npm --prefix server run seed
   npm --prefix server run seed:catalog30
   npm --prefix server run seed:analytics
   ```
   > Lưu ý: Các lệnh `migrate`, `seed:catalog30` và `seed:analytics` đều được thiết kế an toàn/idempotent. Riêng `npm --prefix server run seed` sẽ reset dữ liệu về 7 sản phẩm nền chuẩn phục vụ kiểm thử.

---

## 4. Cấu Hình Biến Môi Trường

### Backend (`server/.env`) — tham khảo [`server/.env.example`](./server/.env.example)

| Biến | Mặc định / Ví dụ | Mô tả |
| :--- | :--- | :--- |
| `PORT` | `5000` | Cổng lắng nghe của Express API |
| `NODE_ENV` | `development` | `development` hoặc `production` (bật cookie `Secure` trên production) |
| `CLIENT_ORIGIN` | `http://localhost:3000` | Origin frontend được phép CORS kèm credentials |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/axist_phone_store?replicaSet=rs0` | Chuỗi kết nối MongoDB 8.0 Replica Set cục bộ hoặc MongoDB Cloud Atlas (`mongodb+srv://.../axist_phone_store?...`) |
| `JWT_SECRET` | *(bắt buộc, >= 32 ký tự)* | Khóa ký JWT phiên đăng nhập (không dùng chung giữa môi trường) |
| `RESERVATION_MINUTES` | `15` | Thời hạn giữ chỗ IMEI cho đơn `pending_payment` (phút) |
| `PAYMENT_WEBHOOK_SECRET` | `dev-webhook-secret-change-me` | Khóa ký HMAC-SHA256 cho `/api/payments/webhook` |
| `OUTBOX_BATCH_SIZE` | `20` | Số lượng event mỗi lượt xử lý của Outbox worker |
| `CLOUDINARY_URL` | `cloudinary://<key>:<secret>@<cloud>` | *(Khuyến nghị)* Kết nối Cloudinary **Signed Upload** bảo mật ở tầng Backend (`POST /api/uploads/image`) |
| `LOGIN_LIMIT_STORE` | `memory` (`mongo` cho multi-replica) | Nơi lưu bộ đếm rate-limit đăng nhập |

### Frontend (`client/.env`) — tham khảo [`client/.env.example`](./client/.env.example)

| Biến | Mặc định / Ví dụ | Mô tả |
| :--- | :--- | :--- |
| `VITE_API_URL` | `/api` | Base URL gọi API (mặc định đi qua Vite proxy về `:5000`) |
| `VITE_CLOUDINARY_CLOUD_NAME` | *(tùy chọn, fallback)* | Cloud Name Cloudinary nếu muốn dùng Unsigned Upload phía client khi backend chưa cấu hình `CLOUDINARY_URL` |
| `VITE_CLOUDINARY_UPLOAD_PRESET` | *(tùy chọn, fallback)* | Unsigned Upload Preset của Cloudinary |
| `VITE_CLOUDINARY_FOLDER` | `axist-phone-store/products` | Thư mục lưu trữ ảnh khi dùng chế độ Unsigned Upload |
| `VITE_N8N_CHAT_WEBHOOK_URL` | `http://localhost:5678/webhook/axist-chatbot` | *(Tùy chọn)* URL Webhook n8n cho widget Trợ lý AI (để trống sẽ tự dùng AI tra cứu trực tiếp API cửa hàng) |

> **Lưu ý bảo mật:** Tuyệt đối không đưa `CLOUDINARY_URL` hay bất kỳ API secret nào vào biến tiền tố `VITE_*` hoặc commit lên Git. Thứ tự ưu tiên tải ảnh của Frontend là: **(1) Backend Signed Upload (`/api/uploads/image`) → (2) Unsigned Cloudinary Preset → (3) Nén ảnh `<canvas>` cục bộ**.

---

## 5. Tài Khoản Demo & Phân Quyền 7 Vai Trò (RBAC)

Toàn bộ 7 tài khoản vai trò được tạo tự động qua lệnh `npm --prefix server run seed` (có thể chọn nhanh ngay trên trang `/login`):

**Mật khẩu chung cho môi trường demo:** `Axist@2026`

| Vai trò | Họ tên | Email đăng nhập | Giá vốn (`reports:cost`) | Phạm vi nghiệp vụ & Hàng đợi chuyên biệt |
| :--- | :--- | :--- | :---: | :--- |
| **Quản trị viên (`admin`)** | Nguyễn Quản Trị | `admin@axist.vn` | Có | Toàn quyền hệ thống, quản trị User/RBAC, Nhật ký kiểm toán, Storefront `sk-shelf` & Hero CMS, Axist SEO Suite |
| **Quản lý (`manager`)** | Trần Minh Quản Lý | `manager@axist.vn` | Có | Danh mục động, Sản phẩm, Hàng đợi duyệt (PO / Đổi trả / Thu cũ / Kiểm kê / Ca), Báo cáo lãi gộp, Audit Logs, Storefront CMS & SEO |
| **Bán hàng (`sales`)** | Lê Thu Hà | `sales@axist.vn` | Không | Bán hàng POS, Đơn hàng, Khách hàng, Lập phiếu đổi trả, Xem khuyến mãi & tiến độ bảo hành |
| **Kho (`warehouse`)** | Phạm Quốc Kho | `warehouse@axist.vn` | Không | Tồn kho & IMEI, Lập PO, Quét lô nhập kho IMEI nguyên tử, Xuất kho tạo vận đơn, Lập kiểm kê |
| **Kỹ thuật (`technician`)** | Hoàng Kỹ Thuật | `tech@axist.vn` | Không | Bảo hành giữ hộ (custody), Kiểm định máy thu cũ, Kiểm định máy đổi trả, Tra cứu khách hàng |
| **Thu ngân (`cashier`)** | Vũ Mai Thu Ngân | `cashier@axist.vn` | Không | Mở/chốt ca, Thu tiền, Đối soát COD, Chi hoàn tiền đã duyệt, Chi mua lại thu cũ, Báo cáo dòng tiền (ẩn giá vốn) |
| **Khách hàng (`customer`)** | Đỗ Anh Tuấn | `customer@axist.vn` | Không | Mua hàng online, Trung tâm tài khoản 6 tab (Đơn hàng, Yêu thích, Sổ địa chỉ, Tra cứu IMEI, Bảo mật) |

---

## 6. Bản Đồ Màn Hình (Storefront & Dashboard)

### Khu vực Cửa hàng công khai & Thành viên (Storefront)
- `/` — Trang chủ Storefront (GlobalNav với logo monochrome tối giản & Mega Dropdown, Hero Carousel + tiêu đề/mô tả động từ CMS, Category Nav, các section kệ `sk-shelf` hoàn toàn động từ quản trị, Quick Links, Schema JSON-LD `MobilePhoneStore` & `WebSite`, nút chat Trợ lý AI kiểu Messenger PC)
- `/products` — Danh mục & Tìm kiếm đa điều kiện đồng bộ URL (lọc động theo thuộc tính danh mục, phân trang `PaginationBar`, meta SEO động & `CollectionPage` JSON-LD)
- `/products/:id` — Chi tiết sản phẩm (Gallery, chọn biến thể màu/dung lượng, tồn khả dụng, thông số động, kệ sản phẩm liên quan tùy biến từ CMS, Schema `Product` + `Offer` VND & `BreadcrumbList`)
- `/cart` & `/checkout` — Giỏ hàng & Đặt hàng online (tự điền sổ địa chỉ, kiểm tra giá authoritative, áp mã khuyến mãi, tự động `noindex, nofollow`)
- `/account` & `/account/orders` — Trung tâm tài khoản 6 phân hệ (*Tổng quan, Đơn hàng có phân trang, Mục đã lưu, Bảo hành & Tra cứu IMEI, Hồ sơ & Sổ địa chỉ, Bảo mật & Phiên*)
- `/login`, `/signup`, `/about`, `/contact`, `/design-system`, `/sitemap.xml`, `/robots.txt`

### Khu vực Quản trị vận hành (Dashboard `/dashboard/*`)
- `/dashboard` — Tổng quan vận hành + **Hàng đợi công việc sống theo vai trò** (Quản lý, Kỹ thuật, Thu ngân, Kho)
- `/dashboard/categories`, `/dashboard/products`, `/dashboard/promotions`, `/dashboard/storefront`, `/dashboard/seo` — Danh mục động (Attribute Builder), Sản phẩm & SKU (`ProductEditorModal` tối ưu không lag + upload ảnh Signed Cloudinary + Hộp tối ưu SEO từng sản phẩm), Khuyến mãi & Quota, **Storefront CMS** (tùy biến toàn bộ các section `sk-shelf` & Hero Carousel kèm xem trước live), **Axist SEO Suite** (6 tab chuẩn Yoast/Rank Math: Audit, Cài đặt Chung, SEO từng trang, SEO sản phẩm, Schema JSON-LD, Sitemap/Robots/Redirect 301-302)
- `/dashboard/inventory`, `/dashboard/devices/:id`, `/dashboard/suppliers`, `/dashboard/purchases`, `/dashboard/receipts`, `/dashboard/stock-counts` — Tồn kho 4 bucket (`stock`, `reserved`, `shipped`, `quarantined`) + phân trang server-side danh sách thiết bị IMEI, Timeline từng IMEI, Nhà cung cấp, Đơn mua hàng, Nhập kho quét lô IMEI, Kiểm kê kho
- `/dashboard/pos`, `/dashboard/orders`, `/dashboard/orders/:id`, `/dashboard/customers`, `/dashboard/shipments`, `/dashboard/shifts` — Quầy bán hàng POS, Quản lý đơn hàng, Khách hàng, Vận chuyển & Đối soát COD, Mở/Chốt ca thu ngân
- `/dashboard/warranties`, `/dashboard/trade-ins`, `/dashboard/returns` — Bảo hành giữ hộ (custody), Thu cũ đổi mới 5 bước, Đổi trả & Hoàn tiền
- `/dashboard/reports`, `/dashboard/users`, `/dashboard/audit-logs`, `/dashboard/settings` — Báo cáo Aggregation với biểu đồ miền & biểu đồ cột Recharts (múi giờ `Asia/Ho_Chi_Minh`), Quản trị người dùng & RBAC, Nhật ký kiểm toán, Cài đặt tài khoản nhân viên

> Toàn bộ **18 màn hình danh sách/bảng** trên Storefront và Dashboard đều đã tích hợp thanh phân trang thống nhất `PaginationBar` (chuyển trang, chọn số dòng/trang, hiển thị tổng bản ghi).

---

## 7. Kiến Trúc Cơ Sở Dữ Liệu MongoDB 8.0

Toàn bộ cơ sở dữ liệu được quản lý nhất quán bằng migration idempotent ([`server/src/db/migrate.ts`](./server/src/db/migrate.ts)):

- **27 collections `snake_case`:** `branches`, `locations`, `categories`, `products`, `devices`, `device_events`, `inventory`, `inventory_movements`, `customers`, `suppliers`, `purchase_orders`, `goods_receipts`, `orders`, `payments`, `warranties`, `trade_ins`, `returns`, `shipments`, `stock_counts`, `shift_closings`, `promotions`, `users`, `audit_logs`, `external_events`, `outbox`, `idempotency_keys`, `store_settings` (+ `schema_migrations`).
- **11 Native MongoDB `$jsonSchema` / `$expr` Validators (`validationLevel: 'strict'`):** Bảo vệ toàn vẹn trực tiếp ở tầng CSDL (chặn giá/tồn kho âm, giới hạn ≤ 10 thiết bị/đơn, bất biến `refundedAmount + refundReserved <= capturedAmount`, `usedCount + reservedCount <= quota`, định dạng tiền `Decimal128`).
- **49 Indexes tối ưu cho truy vấn & ràng buộc:**
  - Unique `products.variants.sku`, unique `devices.identifiers`, unique `(sku, branchId)` trên `inventory`.
  - **Wildcard Index** `specifications.$**` cho bộ lọc thuộc tính động không cần sửa index khi thêm danh mục.
  - **Partial Unique Index** `uq_returns_open_device_partial` chặn mở 2 phiếu đổi trả đồng thời cho cùng 1 thiết bị.
  - **TTL Index** dọn dẹp `idempotency_keys` đã hết hạn.

---

## 8. Tổng Quan REST API & Bảo Mật

Tất cả API gắn dưới tiền tố `/api` (trả định dạng lỗi thống nhất `{ code, message, fieldErrors, requestId }`):

| Nhóm API | Endpoints tiêu biểu |
| :--- | :--- |
| **Auth & Member Hub** | `POST /auth/signup`, `/auth/login`, `/auth/logout`, `/auth/logout-all`, `/auth/change-password`, `GET/PATCH /auth/profile`, `GET/POST/DELETE /auth/saved-products`, `GET /auth/imeis/lookup` |
| **Catalog & Storefront** | `GET/POST/PATCH /categories`, `GET/POST/PATCH /products`, `GET /skus`, `GET/PATCH /storefront/hero`, `GET/PATCH /storefront/shelves`, `GET/POST/PATCH /promotions` |
| **SEO Suite & Technical SEO** | `GET/PATCH /seo/config`, `GET /seo/audit`, `GET /sitemap.xml` (`/api/seo/sitemap.xml`), `GET /robots.txt` (`/api/seo/robots.txt`) |
| **Media Upload** | `GET /uploads/status`, `POST /uploads/image?folder=products\|hero\|general` (Signed Cloudinary Upload qua Backend, tối đa 8MB `image/*`) |
| **Purchasing & Inventory** | `GET/POST /purchase-orders`, `POST /purchase-orders/:id/approve`, `GET/POST /goods-receipts/post`, `GET /inventory`, `GET /inventory/reconcile`, `GET /devices`, `GET /devices/:id/events`, `GET/POST /stock-counts` |
| **POS, Orders & Cash** | `GET/POST /orders`, `POST /orders/:id/cancel`, `POST /orders/:id/handover`, `POST /payments`, `POST /payments/webhook`, `GET/POST /shifts/open`, `/shifts/:id/close`, `/shifts/:id/approve` |
| **Logistics & After-Sales** | `GET/POST /shipments`, `POST /shipping/events`, `POST /shipments/:id/settle-cod`, `GET/POST/PATCH /warranties`, `GET/POST /trade-ins`, `GET/POST /returns`, `POST /refunds/:id/confirm` |
| **Reports & Governance** | `GET /reports/summary`, `GET/POST/PATCH /users`, `GET/POST/PATCH /customers`, `GET/POST/PATCH /suppliers`, `GET /audit-logs`, `GET /health` |

**Cơ chế bảo mật bắt buộc:**
- Mọi request ghi (`POST`/`PUT`/`PATCH`/`DELETE`, trừ webhook đã ký HMAC) phải gửi header `X-Requested-With: mern-client` (đã cấu hình sẵn trong `client/src/api/client.ts`).
- Thu hồi phiên tức thì qua `sessionVersion` khi đổi mật khẩu, thay đổi vai trò, khóa tài khoản hoặc đăng xuất mọi thiết bị.
- Chặn NoSQL operator injection (`$gt`, `$ne`, `$where`...) và kiểm tra quyền sở hữu (ownership) trên từng chứng từ khách hàng.
- Hỗ trợ header `Idempotency-Key` cho tạo đơn, nhập kho, thu/hoàn tiền và xác nhận mua lại thu cũ.

---

## 9. Kiểm Thử, Benchmark & Nghiệm Thu

### Các lệnh kiểm định chất lượng

```bash
# Kiểm tra Lint toàn bộ Client & Server (0 warnings allowed)
npm run lint

# Build Production cho Client (tsc -b && vite build) và Server (tsc)
npm run build

# Chạy toàn bộ bộ kiểm thử tích hợp trên MongoDB 8.0 Replica Set thật (isolated DB)
TEST_MONGO_URI="mongodb://127.0.0.1:27017/?replicaSet=rs0" npm test

# Chạy bộ Benchmark tái lập Before/After Index & Concurrency (isolated DB axist_benchmark_db)
npm --prefix server run benchmark
```

### Kết quả đo thực tế gần nhất (`02/12/2026`)

| Hạng mục | Kết quả xác minh |
| :--- | :--- |
| **Oxlint (`--deny-warnings`)** | **PASS** — `0 warnings, 0 errors` (`106` file client + `71` file server) |
| **TypeScript & Vite Build** | **PASS** — `2,806` modules client + `0` lỗi server |
| **Real-DB Acceptance Suite (`npm test`)** | **20/20 PASS, 0 failed, 0 skipped** — phủ `T01–T37`, `N01–N09`, Member Hub, RBAC Audit Logs, Hero CMS & Reconciliation (`ok: true`) |
| **Benchmark Truy Vấn (50k products / 60k events)** | Lọc động `specifications.$**` nhanh hơn **14.6x** (giảm **99.56%** docs quét); Device timeline nhanh hơn **8.01x** |
| **Tranh Chấp Đồng Thời (`2/1` & `101/100`)** | `succeeded=100, outOfStock=1, transientConflict=0` — **0 oversell**, **0 tồn kho âm**, mỗi thiết bị gắn đúng 1 đơn hàng duy nhất |
| **Diễn Tập Backup & Restore (`T35`)** | Khớp **100%** collections, documents, indexes và 11 `$jsonSchema` validators (`0` sai lệch) |
| **Kiểm chứng trên MongoDB Cloud Atlas** | `30` sản phẩm / `118` thiết bị IMEI / `26` đơn hàng / `48` bản ghi tồn kho — `reconcileInventory: ok = true (0 sai lệch)` |

**Tài liệu kỹ thuật & bằng chứng đính kèm:**
- Nhật ký quyết định thiết kế G0: [`docs/G0_DECISION_LOG.md`](./docs/G0_DECISION_LOG.md)
- Biên bản nghiệm thu, T35 Backup/Restore & kịch bản demo: [`docs/G9_ACCEPTANCE_AND_HANDOFF.md`](./docs/G9_ACCEPTANCE_AND_HANDOFF.md)
- Báo cáo Benchmark & Biểu đồ SVG: [`benchmarks/BENCHMARK_REPORT.md`](./benchmarks/BENCHMARK_REPORT.md) · [`benchmarks/benchmark_chart.svg`](./benchmarks/benchmark_chart.svg)

---

## 10. Cấu Trúc Thư Mục Dự Án

```text
AxistPhoneStore/
├── docker-compose.yml            # MongoDB 8.0 single-node Replica Set (rs0)
├── package.json                  # npm workspaces root scripts (dev, lint, build, test)
├── .gitignore
├── docs/
│   ├── G0_DECISION_LOG.md        # Quyết định kiến trúc, schema & RBAC
│   └── G9_ACCEPTANCE_AND_HANDOFF.md
├── benchmarks/
│   ├── BENCHMARK_REPORT.md       # Kết quả đo Before/After Index & Concurrency
│   ├── benchmark_chart.svg
│   ├── results.json
│   └── results.csv
├── client/                       # Frontend SPA (React 19 + TypeScript + Vite 8 + Tailwind 4)
│   ├── .env.example
│   ├── public/
│   │   └── axist-logo.png        # Logo thương hiệu monochrome trên GlobalNav
│   └── src/
│       ├── api/                  # Axios client (credentials, CSRF header, idempotency)
│       ├── components/           # StoreKit UI, DynamicShelfSection, MessengerAiChat, PaginationBar, ProductEditorModal, SeoSnippetBox, shadcn/ui
│       ├── contracts/            # DTO types, RBAC permissions, formatters (VND, VN TZ)
│       ├── features/             # AuthContext, CartContext, seo/ (SeoContext, seoAnalyzer)
│       ├── layout/               # WebsiteLayout, DashboardLayout, Navbar, Footer, Sidebar
│       ├── pages/
│       │   ├── auth/             # Login & Signup
│       │   ├── website/          # Home, Catalog, ProductDetail, CartCheckout, AccountCenter, About, Contact
│       │   └── dashboard/        # 22 màn hình quản trị (bao gồm StorefrontShelvesEditor & SeoPluginPage)
│       ├── services/             # imageUpload.ts (Cloudinary + Fallback), aiChatService.ts (n8n Webhook + Store AI)
│       └── styles/               # Apple StoreKit design tokens & CSS (storekit.css)
└── server/                       # Backend API (Express 5 + Mongoose 9 + TypeScript)
    ├── .env.example
    ├── index.ts                  # Server bootstrap, Vercel serverless entrypoint & graceful shutdown
    ├── scripts/benchmark.ts      # Script sinh dữ liệu & đo hiệu năng tái lập
    ├── test/                     # api.test.js & acceptance.test.ts (20 integration suites)
    └── src/
        ├── contracts/            # Roles, Permissions, AppError, DTOs
        ├── controllers/          # HTTP handlers (bao gồm storefrontShelves.controller.ts & seo.controller.ts)
        ├── db/                   # Connection, migrate.ts, seed.ts, seedCatalog30.ts, seedAnalytics.ts
        ├── middlewares/          # Auth, RBAC, CSRF, Rate-limit, ErrorHandler
        ├── models/               # Mongoose schemas cho 27 collections
        ├── routes/               # REST API routes (bao gồm uploads.routes.ts & seo.routes.ts)
        ├── services/             # Nghiệp vụ giao dịch, workers, báo cáo aggregation, cloudinary.service.ts
        └── utils/                # Transaction retry, Decimal128, audit, sanitize, idempotency
```

---

## 11. Triển Khai Production & Xử Lý Sự Cố

### Triển khai lên Vercel (Client + Server Serverless)
Hệ thống đã cấu hình sẵn để deploy 2 project Vercel độc lập từ cùng repository GitHub:

1. **Backend Project (`Root Directory: server`):**
   - `server/index.ts` tự động kích hoạt chế độ Vercel Serverless (`process.env.VERCEL`), kết nối lazy tới MongoDB Atlas (`ensureServerlessReady`), bỏ qua `app.listen()` và export `default app`.
   - `server/tsconfig.json` không khai báo `compilerOptions.types` để tránh lỗi `TS2688` trên Vercel Build.
   - Biến môi trường trên Vercel Backend: `NODE_ENV=production`, `MONGO_URI` (MongoDB Atlas có `/axist_phone_store`), `JWT_SECRET` (≥ 32 ký tự), `CLIENT_ORIGIN` (domain Frontend Vercel), `PAYMENT_WEBHOOK_SECRET`, `CLOUDINARY_URL` (tùy chọn).
2. **Frontend Project (`Root Directory: client`):**
   - [`client/vercel.json`](./client/vercel.json) đã khai báo sẵn reverse-proxy cùng origin cho `/api/:path*`, `/sitemap.xml` và `/robots.txt` tới Backend Vercel trước SPA fallback `/(.*) → /index.html`, giúp cookie `HttpOnly` hoạt động ổn định và Googlebot đọc được Sitemap/Robots trực tiếp trên domain chính.
   - Biến môi trường Frontend: để mặc định `VITE_API_URL=/api` (đi qua rewrite của `client/vercel.json`) và tùy chọn `VITE_N8N_CHAT_WEBHOOK_URL` nếu kết nối workflow chatbot n8n.

### Lưu ý triển khai Production (Self-hosted / Docker)
1. Phục vụ thư mục `client/dist` với **SPA history fallback** (`index.html`), và reverse-proxy đường dẫn `/api/*`, `/sitemap.xml`, `/robots.txt` tới Express **trước** SPA fallback trên cùng một HTTPS origin (để cookie `HttpOnly` + `SameSite` hoạt động đúng).
2. Cấu hình `NODE_ENV=production`, `MONGO_URI` (Replica Set thật), `JWT_SECRET` (ngẫu nhiên >= 32 bytes), `PAYMENT_WEBHOOK_SECRET`, và chạy migration trước khi khởi động backend bằng `npm --prefix server start`.
3. Với nhiều API instance: đặt `LOGIN_LIMIT_STORE=mongo` và chỉ định `TRUSTED_PROXY_CIDRS` đúng địa chỉ ingress proxy tin cậy.

### Xử lý sự cố thường gặp
- **Lỗi `Transaction numbers are only allowed on a replica set member`:** Đảm bảo MongoDB cục bộ đang chạy ở chế độ Replica Set `rs0` (`docker compose up -d`) và `MONGO_URI` có tham số `?replicaSet=rs0`, hoặc dùng MongoDB Cloud Atlas (`mongodb+srv://...`).
- **Lỗi kết nối MongoDB Atlas (`MongooseServerSelectionError` / dữ liệu vào DB `test`):** Kiểm tra IP máy đã được thêm trong **Network Access** của Atlas và chuỗi `MONGO_URI` có chỉ định rõ `/axist_phone_store` trước dấu `?`.
- **Lỗi `403` khi gọi API ghi từ công cụ ngoài (Postman/curl):** Bổ sung header `X-Requested-With: mern-client`.
- **Refresh trang con bị `404` sau khi deploy:** Cấu hình static host fallback mọi route không phải `/api` về `index.html`, đặt `Cache-Control: no-cache` cho `index.html` và cache dài hạn cho `/assets/*`.
- **Đăng nhập thành công nhưng `/dashboard` báo `401` trên Production:** Đảm bảo Frontend và API chạy trên cùng origin HTTPS để trình duyệt gửi kèm cookie phiên bảo mật.
