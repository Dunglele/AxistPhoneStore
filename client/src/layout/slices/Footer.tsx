import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Plus, Smartphone } from 'lucide-react';

interface FooterColumn {
  id: string;
  title: string;
  links: Array<{ label: string; to: string }>;
}

const FOOTER_COLUMNS: FooterColumn[] = [
  {
    id: 'shop',
    title: 'Mua Sắm & Khám Phá',
    links: [
      { label: 'Cửa Hàng', to: '/' },
      { label: 'Tất Cả Sản Phẩm', to: '/products' },
      { label: 'Smartphone Chính Hãng', to: '/products?category=smartphone' },
      { label: 'Smartphone Thu Cũ', to: '/products?category=smartphone-thu-cu' },
      { label: 'Smartwatch', to: '/products?category=smartwatch' },
      { label: 'Phụ Kiện Chính Hãng', to: '/products?category=phu-kien' },
    ],
  },
  {
    id: 'services',
    title: 'Dịch Vụ Cửa Hàng',
    links: [
      { label: 'Thu Cũ Đổi Mới 24 Bước', to: '/products?category=smartphone-thu-cu' },
      { label: 'Bảo Hành Theo IMEI', to: '/account/orders' },
      { label: 'Giao Hàng & COD Toàn Quốc', to: '/cart' },
      { label: 'Kiểm Tra Đơn Hàng', to: '/account/orders' },
    ],
  },
  {
    id: 'account',
    title: 'Tài Khoản',
    links: [
      { label: 'Đăng Nhập', to: '/login' },
      { label: 'Đăng Ký Thành Viên', to: '/signup' },
      { label: 'Đơn Hàng Của Tôi', to: '/account/orders' },
      { label: 'Giỏ Hàng', to: '/cart' },
    ],
  },
  {
    id: 'ops',
    title: 'Vận Hành Nội Bộ',
    links: [
      { label: 'Cổng Quản Trị (RBAC)', to: '/dashboard' },
      { label: 'Bán Hàng Tại Quầy POS', to: '/dashboard/pos' },
      { label: 'Quản Lý Kho & IMEI', to: '/dashboard/inventory' },
      { label: 'Hệ Thống Thiết Kế', to: '/design-system' },
    ],
  },
  {
    id: 'about',
    title: 'Về AxistPhoneStore',
    links: [
      { label: 'Giới Thiệu Hệ Thống', to: '/about' },
      { label: 'Liên Hệ Tư Vấn', to: '/contact' },
      { label: 'Chi Nhánh CN01 — TP.HCM', to: '/contact' },
      { label: 'Chính Sách Bảo Mật', to: '/about' },
    ],
  },
];

export function Footer() {
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({});

  const toggleSection = (id: string) => {
    setOpenIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <footer id="global-footersection" className="sk-footer" aria-label="Chân trang">
      <div className="sk-footer-content">
        {/* 1. Sosumi Footnotes */}
        <section className="sk-footer-sosumi" aria-label="Chú thích chính sách">
          <p>
            1. Tất cả giá bán hiển thị trên AxistPhoneStore đã bao gồm thuế GTGT và được niêm yết theo đồng Việt Nam (VNĐ). Giá bán cuối cùng và tình trạng giữ thiết bị IMEI được xác nhận tại thời điểm lập đơn.
          </p>
          <p>
            2. Chương trình Thu Cũ Đổi Mới áp dụng quy trình kiểm định kỹ thuật 24 bước tại cửa hàng. Mỗi thiết bị đã qua sử dụng đều công khai dung lượng pin tối đa, tình trạng ngoại hình và bảo hành từ 6 tháng.
          </p>
          <p>
            3. Mọi smartphone và thiết bị quản lý theo số định danh (IMEI/Serial) đều được theo dõi vòng đời minh bạch từ nhập kho, bán hàng đến tiếp nhận bảo hành.
          </p>
        </section>

        {/* 2. Breadcrumbs */}
        <nav aria-label="Đường dẫn" className="sk-footer-breadcrumbs">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-inherit no-underline hover:text-[#1d1d1f]"
          >
            <Smartphone className="size-3.5" aria-hidden="true" />
            <span className="font-semibold">AxistPhoneStore</span>
          </Link>
          <ChevronRight className="size-3.5 text-[#86868b]" aria-hidden="true" />
          <span>Cửa Hàng Trực Tuyến</span>
        </nav>

        {/* 3. 5-Column Directory (Desktop) -> Accordion (<=833px) */}
        <nav aria-label="Danh mục chân trang" className="sk-footer-directory">
          {FOOTER_COLUMNS.map((col) => {
            const isOpen = Boolean(openIds[col.id]);
            return (
              <div key={col.id} className="sk-footer-col-section">
                <h3 className="sk-footer-col-title is-desktop">{col.title}</h3>
                <button
                  type="button"
                  className="sk-footer-accordion-btn"
                  aria-expanded={isOpen}
                  aria-controls={`footer-panel-${col.id}`}
                  onClick={() => toggleSection(col.id)}
                >
                  <span>{col.title}</span>
                  <Plus
                    className={`size-3.5 transition-transform duration-300 ${isOpen ? 'rotate-45' : ''}`}
                    aria-hidden="true"
                  />
                </button>
                <ul
                  id={`footer-panel-${col.id}`}
                  className={`sk-footer-links sk-footer-accordion-panel ${isOpen ? 'flex' : 'hidden min-[834px]:flex'}`}
                >
                  {col.links.map((link) => (
                    <li key={`${col.id}-${link.label}`}>
                      <Link to={link.to}>{link.label}</Link>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </nav>

        {/* 4. Mini-Footer */}
        <div className="sk-footer-mini">
          <p className="mb-3 pb-3 border-b border-[rgba(0,0,0,0.12)]">
            Cần tư vấn chọn máy hoặc tra cứu bảo hành IMEI? Gọi{' '}
            <a href="tel:18006068" className="text-[#0066cc] underline">
              1800 6068
            </a>{' '}
            (miễn phí cước) hoặc ghé{' '}
            <Link to="/contact" className="text-[#0066cc] underline">
              Chi nhánh CN01 AxistPhoneStore
            </Link>
            .
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>Bản quyền © {new Date().getFullYear()} AxistPhoneStore. Bảo lưu mọi quyền.</span>
              <span className="hidden sm:inline text-[rgba(0,0,0,0.3)]">|</span>
              <Link to="/about" className="text-inherit no-underline hover:underline">
                Chính sách bảo mật
              </Link>
              <Link to="/about" className="text-inherit no-underline hover:underline">
                Điều khoản sử dụng
              </Link>
              <Link to="/contact" className="text-inherit no-underline hover:underline">
                Chính sách đổi trả &amp; bảo hành
              </Link>
            </div>
            <span className="font-medium text-[#1d1d1f]">Việt Nam</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
