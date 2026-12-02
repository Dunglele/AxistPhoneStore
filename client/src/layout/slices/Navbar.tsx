import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  ChevronRight,
  Heart,
  LayoutDashboard,
  LogOut,
  Menu,
  ShoppingBag,
  Smartphone,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useCart } from '../../features/cart/CartContext';
import { useAuth } from '../../features/auth/AuthContext';
import { ROLE_LABELS } from '../../contracts/permissions';

interface NavDropdownColumn {
  heading: string;
  primary?: boolean;
  links: Array<{ label: string; to: string }>;
}

interface NavMenuItem {
  id: string;
  label: string;
  to: string;
  dropdown?: NavDropdownColumn[];
}

const PRIMARY_NAV_ITEMS: NavMenuItem[] = [
  {
    id: 'store',
    label: 'Cửa Hàng',
    to: '/',
    dropdown: [
      {
        heading: 'Mua Sắm',
        primary: true,
        links: [
          { label: 'Mua Sản Phẩm Mới Nhất', to: '/' },
          { label: 'Tất Cả Danh Mục', to: '/products' },
          { label: 'Smartphone Chính Hãng', to: '/products?category=smartphone' },
          { label: 'Thu Cũ Kiểm Định', to: '/products?category=smartphone-thu-cu' },
          { label: 'Phụ Kiện & Thiết Bị', to: '/products?category=phu-kien' },
        ],
      },
      {
        heading: 'Liên Kết Nhanh',
        links: [
          { label: 'Tra cứu đơn hàng của tôi', to: '/account/orders' },
          { label: 'Giỏ hàng & Thanh toán', to: '/cart' },
          { label: 'Hệ thống thiết kế StoreKit', to: '/design-system' },
          { label: 'Liên hệ chuyên gia', to: '/contact' },
        ],
      },
      {
        heading: 'Dịch Vụ Tại Axist',
        links: [
          { label: 'Kiểm định 24 bước minh bạch', to: '/products?category=smartphone-thu-cu' },
          { label: 'Bảo hành điện tử theo IMEI', to: '/account/orders' },
          { label: 'Giao hàng & Đối soát COD', to: '/about' },
        ],
      },
    ],
  },
  {
    id: 'smartphone',
    label: 'Smartphone',
    to: '/products?category=smartphone',
    dropdown: [
      {
        heading: 'Khám Phá Smartphone',
        primary: true,
        links: [
          { label: 'Tất cả Smartphone', to: '/products?category=smartphone' },
          { label: 'Apple iPhone', to: '/products?category=smartphone&brand=Apple' },
          { label: 'Samsung Galaxy', to: '/products?category=smartphone&brand=Samsung' },
          { label: 'Xiaomi Leica', to: '/products?category=smartphone&brand=Xiaomi' },
        ],
      },
      {
        heading: 'Lọc Nhanh Theo Nhu Cầu',
        links: [
          { label: 'Giá tốt từ thấp đến cao', to: '/products?category=smartphone&sort=price_asc' },
          { label: 'Flagship cao cấp nhất', to: '/products?category=smartphone&sort=price_desc' },
          { label: 'Mới nhất tại cửa hàng', to: '/products?category=smartphone&sort=newest' },
        ],
      },
      {
        heading: 'Cam Kết Minh Bạch',
        links: [
          { label: 'Quản lý từng IMEI 15 số', to: '/about' },
          { label: 'Bảo hành theo snapshot đơn', to: '/account/orders' },
        ],
      },
    ],
  },
  {
    id: 'tradein',
    label: 'Thu Cũ',
    to: '/products?category=smartphone-thu-cu',
    dropdown: [
      {
        heading: 'Smartphone Thu Cũ',
        primary: true,
        links: [
          { label: 'Xem tất cả máy thu cũ', to: '/products?category=smartphone-thu-cu' },
          { label: 'iPhone Thu Cũ 99%', to: '/products?category=smartphone-thu-cu&brand=Apple' },
          { label: 'Đặt lịch định giá tại quầy', to: '/contact' },
        ],
      },
      {
        heading: 'Tiêu Chuẩn Kiểm Định',
        links: [
          { label: 'Công khai dung lượng pin (%)', to: '/products?category=smartphone-thu-cu' },
          { label: 'Truy xuất lịch sử vòng đời IMEI', to: '/about' },
          { label: 'Bảo hành tối thiểu 6 tháng', to: '/account/orders' },
        ],
      },
      {
        heading: 'Nghiệp Vụ Nội Bộ',
        links: [
          { label: 'Quản lý phiếu Thu Cũ', to: '/dashboard/trade-ins' },
          { label: 'Khu cách ly kiểm định', to: '/dashboard/inventory' },
        ],
      },
    ],
  },
  {
    id: 'wearables',
    label: 'Đồng Hồ & Tablet',
    to: '/products?category=smartwatch',
    dropdown: [
      {
        heading: 'Thiết Bị Thông Minh',
        primary: true,
        links: [
          { label: 'Smartwatch', to: '/products?category=smartwatch' },
          { label: 'Tablet & iPad', to: '/products?category=tablet' },
          { label: 'Apple Ecosystem', to: '/products?brand=Apple' },
        ],
      },
      {
        heading: 'Phụ Kiện Đi Kèm',
        links: [
          { label: 'Củ sạc nhanh GaN', to: '/products?category=phu-kien' },
          { label: 'Tất cả sản phẩm', to: '/products' },
        ],
      },
      {
        heading: 'Hỗ Trợ',
        links: [
          { label: 'Tra cứu bảo hành', to: '/account/orders' },
          { label: 'Tư vấn cấu hình', to: '/contact' },
        ],
      },
    ],
  },
  {
    id: 'accessories',
    label: 'Phụ Kiện',
    to: '/products?category=phu-kien',
    dropdown: [
      {
        heading: 'Phụ Kiện Chính Hãng',
        primary: true,
        links: [
          { label: 'Tất cả Phụ Kiện', to: '/products?category=phu-kien' },
          { label: 'Sạc nhanh Anker GaN', to: '/products?category=phu-kien&brand=Anker' },
        ],
      },
      {
        heading: 'Mua Sắm Nhanh',
        links: [
          { label: 'Giỏ hàng hiện tại', to: '/cart' },
          { label: 'Đơn hàng của tôi', to: '/account/orders' },
        ],
      },
      {
        heading: 'Chính Sách',
        links: [
          { label: 'Bảo hành 18 tháng', to: '/about' },
          { label: 'Liên hệ hỗ trợ', to: '/contact' },
        ],
      },
    ],
  },
  {
    id: 'orders',
    label: 'Đơn của tôi',
    to: '/account/orders',
  },
];

const ADMIN_DROPDOWN: NavDropdownColumn[] = [
  {
    heading: 'Vận Hành Cửa Hàng',
    primary: true,
    links: [
      { label: 'Tổng quan Dashboard', to: '/dashboard' },
      { label: 'Bán hàng tại quầy (POS)', to: '/dashboard/pos' },
      { label: 'Đơn hàng & Thanh toán', to: '/dashboard/orders' },
      { label: 'Tồn kho & Vòng đời IMEI', to: '/dashboard/inventory' },
    ],
  },
  {
    heading: 'NoSQL & Kho Vận',
    links: [
      { label: 'Danh mục thuộc tính động', to: '/dashboard/categories' },
      { label: 'Sản phẩm & Biến thể SKU', to: '/dashboard/products' },
      { label: 'Đơn mua & Nhập kho IMEI', to: '/dashboard/receipts' },
      { label: 'Kiểm kê & Chốt ca', to: '/dashboard/shifts' },
    ],
  },
  {
    heading: 'Sau Bán & Quản Trị',
    links: [
      { label: 'Thu cũ đổi mới', to: '/dashboard/trade-ins' },
      { label: 'Bảo hành & Đổi trả', to: '/dashboard/warranties' },
      { label: 'Báo cáo Aggregation', to: '/dashboard/reports' },
      { label: 'Người dùng & Phân quyền RBAC', to: '/dashboard/users' },
    ],
  },
];

export function Navbar() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { itemCount } = useCart();
  const { user, isAuthenticated, isStaff, savedProductIds, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileExpandedId, setMobileExpandedId] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [lastMenuId, setLastMenuId] = useState<string>('store');
  const closeTimerRef = useRef<number | null>(null);
  const toggleBtnRef = useRef<HTMLButtonElement>(null);
  const firstDrawerLinkRef = useRef<HTMLAnchorElement>(null);

  const currentFull = `${pathname}${search}`;

  const userDropdownColumns: NavDropdownColumn[] = [
    {
      heading: user ? `Xin chào, ${user.name}` : 'Tài khoản của tôi',
      primary: true,
      links: [
        { label: 'Tổng quan tài khoản', to: '/account' },
        { label: 'Đơn hàng của tôi', to: '/account?tab=orders' },
        { label: `Mục đã lưu (${savedProductIds.length})`, to: '/account?tab=saved' },
        { label: 'Bảo hành & Tra cứu IMEI', to: '/account?tab=warranties' },
      ],
    },
    {
      heading: 'Cài đặt cá nhân',
      links: [
        { label: 'Hồ sơ & Sổ địa chỉ giao hàng', to: '/account?tab=profile' },
        { label: 'Đổi mật khẩu & Bảo mật phiên', to: '/account?tab=security' },
        { label: 'Giỏ hàng hiện tại', to: '/cart' },
      ],
    },
    ...(isStaff
      ? [
          {
            heading: `Quyền nội bộ (${user ? ROLE_LABELS[user.role] : ''})`,
            links: [
              { label: 'Vào bảng quản trị (Dashboard)', to: '/dashboard' },
              { label: 'Bán hàng tại quầy (POS)', to: '/dashboard/pos' },
              { label: 'Kho hàng & IMEI', to: '/dashboard/inventory' },
            ],
          },
        ]
      : [
          {
            heading: 'Hỗ trợ thành viên',
            links: [
              { label: 'Thu cũ đổi mới minh bạch', to: '/products?category=smartphone-thu-cu' },
              { label: 'Liên hệ chuyên gia tư vấn', to: '/contact' },
            ],
          },
        ]),
  ];

  const renderedMenuId = openMenuId ?? lastMenuId;
  const renderedFlyoutColumns: NavDropdownColumn[] =
    renderedMenuId === 'admin'
      ? ADMIN_DROPDOWN
      : renderedMenuId === 'account'
        ? userDropdownColumns
        : PRIMARY_NAV_ITEMS.find((i) => i.id === renderedMenuId)?.dropdown ?? ADMIN_DROPDOWN;
  const isFlyoutOpen = Boolean(openMenuId);

  const handleLogoutClick = async () => {
    setOpenMenuId(null);
    setMobileOpen(false);
    await logout();
    navigate('/');
  };

  const userInitials = user?.name
    ? user.name
        .trim()
        .split(/\s+/)
        .slice(-2)
        .map((w) => w[0]?.toUpperCase() ?? '')
        .join('')
    : 'U';

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleCloseFlyout = () => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpenMenuId(null);
    }, 120);
  };

  const handleOpenFlyout = (id: string) => {
    clearCloseTimer();
    setLastMenuId(id);
    setOpenMenuId(id);
  };

  useEffect(() => {
    setMobileOpen(false);
    setOpenMenuId(null);
  }, [pathname, search]);

  useEffect(() => {
    return () => clearCloseTimer();
  }, []);

  useEffect(() => {
    if (!openMenuId) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenuId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [openMenuId]);

  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    firstDrawerLinkRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileOpen(false);
        toggleBtnRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileOpen]);

  const closeDrawer = () => {
    setMobileOpen(false);
    toggleBtnRef.current?.focus();
  };

  return (
    <>
      <header
        id="globalnav"
        className={`sk-globalnav ${mobileOpen || openMenuId ? 'is-open' : ''}`}
        onMouseLeave={scheduleCloseFlyout}
        onMouseEnter={clearCloseTimer}
      >
        <nav aria-label="Điều hướng toàn cầu" className="sk-globalnav-inner">
          <Link
            to="/"
            className="sk-globalnav-link font-semibold text-[#1d1d1f] shrink-0"
            aria-label="AxistPhoneStore — Trang chủ"
            onMouseEnter={() => setOpenMenuId(null)}
          >
            <Smartphone className="size-4 text-[#1d1d1f]" aria-hidden="true" />
            <span className="text-[13px] font-semibold tracking-tight text-[#1d1d1f]">
              AxistPhoneStore
            </span>
          </Link>

          {/* Desktop nav >= 834px */}
          <div className="sk-globalnav-desktop">
            <div className="flex items-center justify-center gap-4 flex-1">
              {PRIMARY_NAV_ITEMS.map((item) => {
                const isActive =
                  item.to === '/'
                    ? pathname === '/'
                    : item.to.includes('?')
                      ? currentFull === item.to
                      : pathname === item.to && !search;
                const isDropdownOpen = openMenuId === item.id;

                if (item.dropdown) {
                  return (
                    <div
                      key={item.id}
                      className="relative flex items-center"
                      onMouseEnter={() => handleOpenFlyout(item.id)}
                    >
                      <Link
                        to={item.to}
                        aria-current={isActive ? 'page' : undefined}
                        aria-expanded={isDropdownOpen}
                        aria-haspopup="true"
                        onFocus={() => handleOpenFlyout(item.id)}
                        className={`sk-globalnav-link ${isDropdownOpen ? 'text-black font-semibold' : ''}`}
                      >
                        <span>{item.label}</span>
                        <ChevronDown
                          className={`size-3 opacity-60 transition-transform duration-200 ${
                            isDropdownOpen ? 'rotate-180 opacity-100' : ''
                          }`}
                          aria-hidden="true"
                        />
                      </Link>
                    </div>
                  );
                }

                return (
                  <Link
                    key={item.id}
                    to={item.to}
                    aria-current={isActive ? 'page' : undefined}
                    onMouseEnter={() => setOpenMenuId(null)}
                    className="sk-globalnav-link"
                  >
                    {item.label}
                  </Link>
                );
              })}
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {isAuthenticated && (
                <Link
                  to="/account?tab=saved"
                  className="sk-globalnav-link relative"
                  aria-label={`Mục đã lưu, ${savedProductIds.length} sản phẩm`}
                  title="Mục đã lưu"
                  onMouseEnter={() => setOpenMenuId(null)}
                >
                  <Heart className="size-4" aria-hidden="true" />
                  {savedProductIds.length > 0 && (
                    <span className="inline-flex min-w-[16px] h-[16px] items-center justify-center rounded-full bg-[#1d1d1f] px-1 text-[10px] font-semibold text-white">
                      {savedProductIds.length}
                    </span>
                  )}
                </Link>
              )}

              <Link
                to="/cart"
                className="sk-globalnav-link relative"
                aria-label={`Giỏ hàng, ${itemCount} sản phẩm`}
                onMouseEnter={() => setOpenMenuId(null)}
              >
                <ShoppingBag className="size-4" aria-hidden="true" />
                <span>Giỏ hàng</span>
                {itemCount > 0 && (
                  <span className="inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-[#0071e3] px-1 text-[10px] font-semibold text-white">
                    {itemCount}
                  </span>
                )}
              </Link>

              {isAuthenticated && user ? (
                <>
                  <div onMouseEnter={() => handleOpenFlyout('account')}>
                    <Link
                      to="/account"
                      aria-expanded={openMenuId === 'account'}
                      aria-haspopup="true"
                      onFocus={() => handleOpenFlyout('account')}
                      className={`sk-globalnav-link rounded-full bg-black/[0.05] px-2.5 py-1 ${
                        openMenuId === 'account' ? 'bg-black/[0.09] text-black font-semibold' : ''
                      }`}
                    >
                      <span className="inline-flex size-5 items-center justify-center rounded-full bg-[#1d1d1f] text-[10px] font-semibold text-white">
                        {userInitials}
                      </span>
                      <span className="max-w-[100px] truncate font-medium text-[#1d1d1f]">
                        {user.name}
                      </span>
                      <ChevronDown
                        className={`size-3 opacity-60 transition-transform duration-200 ${
                          openMenuId === 'account' ? 'rotate-180 opacity-100' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </Link>
                  </div>

                  {isStaff && (
                    <div onMouseEnter={() => handleOpenFlyout('admin')}>
                      <Link
                        to="/dashboard"
                        aria-expanded={openMenuId === 'admin'}
                        aria-haspopup="true"
                        onFocus={() => handleOpenFlyout('admin')}
                        className="sk-globalnav-link font-medium text-[#0066cc] hover:text-[#0071e3]"
                      >
                        <LayoutDashboard className="size-3.5" aria-hidden="true" />
                        <span>Quản trị</span>
                        <ChevronDown
                          className={`size-3 transition-transform duration-200 ${
                            openMenuId === 'admin' ? 'rotate-180' : ''
                          }`}
                          aria-hidden="true"
                        />
                      </Link>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <Link
                    to="/login"
                    className="sk-globalnav-link"
                    onMouseEnter={() => setOpenMenuId(null)}
                  >
                    Đăng nhập
                  </Link>
                  <Link
                    to="/signup"
                    className="sk-globalnav-link font-medium text-[#0066cc] hover:text-[#0071e3]"
                    onMouseEnter={() => setOpenMenuId(null)}
                  >
                    Đăng ký
                  </Link>
                </>
              )}
            </div>
          </div>

          {/* Mobile actions <= 833px */}
          <div className="sk-globalnav-mobile-actions">
            <Link
              to="/cart"
              className="relative inline-flex size-11 items-center justify-center rounded-full text-[#1d1d1f]"
              aria-label={`Giỏ hàng, ${itemCount} sản phẩm`}
            >
              <ShoppingBag className="size-5" aria-hidden="true" />
              {itemCount > 0 && (
                <span className="absolute right-1.5 top-1.5 inline-flex min-w-[17px] h-[17px] items-center justify-center rounded-full bg-[#0071e3] px-1 text-[10px] font-semibold text-white">
                  {itemCount}
                </span>
              )}
            </Link>
            <button
              ref={toggleBtnRef}
              type="button"
              className="inline-flex size-11 items-center justify-center rounded-full text-[#1d1d1f] bg-transparent border-0 cursor-pointer"
              aria-label={mobileOpen ? 'Đóng menu điều hướng' : 'Mở menu điều hướng'}
              aria-expanded={mobileOpen}
              aria-controls="mobile-globalnav-drawer"
              onClick={() => setMobileOpen((prev) => !prev)}
            >
              {mobileOpen ? (
                <X className="size-5" aria-hidden="true" />
              ) : (
                <Menu className="size-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </nav>

        {/* Desktop Mega Flyout Dropdown Panel — stays mounted for GPU-only 60fps+ transitions */}
        <div
          role="region"
          aria-label="Menu danh mục mở rộng"
          aria-hidden={!isFlyoutOpen}
          className={`sk-globalnav-flyout hidden md:block ${isFlyoutOpen ? 'is-open' : ''}`}
          onMouseEnter={clearCloseTimer}
          onMouseLeave={scheduleCloseFlyout}
        >
          <div className="sk-globalnav-flyout-inner">
            {renderedFlyoutColumns.map((col) => (
              <div key={col.heading}>
                <p className="sk-globalnav-flyout-eyebrow">{col.heading}</p>
                <ul className="m-0 list-none p-0 space-y-1">
                  {col.links.map((link) => (
                    <li key={`${col.heading}-${link.to}-${link.label}`}>
                      <Link
                        to={link.to}
                        tabIndex={isFlyoutOpen ? 0 : -1}
                        onClick={() => setOpenMenuId(null)}
                        className={
                          col.primary
                            ? 'sk-globalnav-flyout-primary'
                            : 'sk-globalnav-flyout-link'
                        }
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {renderedMenuId === 'account' && isAuthenticated && (
            <div className="mx-auto max-w-[980px] border-t border-black/8 px-[22px] py-3 flex items-center justify-between">
              <span className="text-xs text-[#6e6e73]">
                Đang đăng nhập: <strong className="text-[#1d1d1f]">{user?.email}</strong> ({user ? ROLE_LABELS[user.role] : ''})
              </span>
              <button
                type="button"
                tabIndex={isFlyoutOpen ? 0 : -1}
                onClick={() => void handleLogoutClick()}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#fdecec] px-3.5 py-1.5 text-xs font-semibold text-[#c40000] hover:bg-[#fbd5d5] border-0 cursor-pointer"
              >
                <LogOut className="size-3.5" aria-hidden="true" />
                Đăng xuất
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Lightweight GPU-composited Curtain behind Desktop Mega Dropdown */}
      <div
        aria-hidden="true"
        className={`sk-globalnav-curtain hidden md:block ${isFlyoutOpen ? 'is-open' : ''}`}
        onClick={() => setOpenMenuId(null)}
      />

      {/* Mobile full-screen 100dvh drawer <= 833px */}
      {mobileOpen && (
        <div
          id="mobile-globalnav-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Menu điều hướng di động"
          className="sk-globalnav-drawer"
        >
          {PRIMARY_NAV_ITEMS.map((item, idx) => {
            const hasSub = Boolean(item.dropdown?.length);
            const isExpanded = mobileExpandedId === item.id;
            return (
              <div key={item.id} className="border-b border-black/10">
                <div className="flex items-center justify-between">
                  <Link
                    ref={idx === 0 ? firstDrawerLinkRef : undefined}
                    to={item.to}
                    onClick={closeDrawer}
                    className="sk-globalnav-drawer-link flex-1 border-b-0"
                  >
                    <span>{item.label}</span>
                  </Link>
                  {hasSub && (
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-label={`Mở rộng ${item.label}`}
                      onClick={() => setMobileExpandedId(isExpanded ? null : item.id)}
                      className="inline-flex size-11 items-center justify-center rounded-full bg-transparent border-0 text-[#424245] cursor-pointer"
                    >
                      <ChevronDown
                        className={`size-5 transition-transform duration-200 ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  )}
                </div>
                {hasSub && isExpanded && item.dropdown && (
                  <div className="pb-4 pl-3 space-y-3">
                    {item.dropdown.map((col) => (
                      <div key={col.heading}>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6e6e73] mb-1">
                          {col.heading}
                        </p>
                        <div className="flex flex-col gap-1">
                          {col.links.map((sub) => (
                            <Link
                              key={`${sub.to}-${sub.label}`}
                              to={sub.to}
                              onClick={closeDrawer}
                              className="py-1 text-sm font-medium text-[#1d1d1f] no-underline hover:text-[#0071e3]"
                            >
                              {sub.label}
                            </Link>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          <Link to="/cart" onClick={closeDrawer} className="sk-globalnav-drawer-link">
            <span>Giỏ hàng {itemCount > 0 ? `(${itemCount})` : ''}</span>
            <ChevronRight className="size-5 text-[#86868b]" aria-hidden="true" />
          </Link>
          {isAuthenticated && user ? (
            <>
              <Link to="/account" onClick={closeDrawer} className="sk-globalnav-drawer-link">
                <span className="inline-flex items-center gap-2">
                  <UserIcon className="size-5 text-[#0071e3]" aria-hidden="true" />
                  Tài khoản ({user.name})
                </span>
                <ChevronRight className="size-5 text-[#86868b]" aria-hidden="true" />
              </Link>
              <Link to="/account?tab=saved" onClick={closeDrawer} className="sk-globalnav-drawer-link">
                <span>Mục đã lưu ({savedProductIds.length})</span>
                <ChevronRight className="size-5 text-[#86868b]" aria-hidden="true" />
              </Link>
              {isStaff && (
                <Link to="/dashboard" onClick={closeDrawer} className="sk-globalnav-drawer-link text-[#0071e3]">
                  <span>Quản trị cửa hàng</span>
                  <ChevronRight className="size-5 text-[#0071e3]" aria-hidden="true" />
                </Link>
              )}
              <button
                type="button"
                onClick={() => void handleLogoutClick()}
                className="sk-globalnav-drawer-link w-full text-left text-[#e30000] bg-transparent border-0 cursor-pointer"
              >
                <span>Đăng xuất</span>
                <LogOut className="size-5 text-[#e30000]" aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              <Link to="/login" onClick={closeDrawer} className="sk-globalnav-drawer-link">
                <span>Đăng nhập</span>
                <ChevronRight className="size-5 text-[#86868b]" aria-hidden="true" />
              </Link>
              <Link to="/signup" onClick={closeDrawer} className="sk-globalnav-drawer-link text-[#0071e3]">
                <span>Tạo tài khoản</span>
                <ChevronRight className="size-5 text-[#0071e3]" aria-hidden="true" />
              </Link>
            </>
          )}
        </div>
      )}
    </>
  );
}
