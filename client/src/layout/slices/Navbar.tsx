import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronRight, Menu, ShoppingBag, Smartphone, X } from 'lucide-react';
import { useCart } from '../../features/cart/CartContext';

const PRIMARY_NAV_ITEMS = [
  { label: 'Cửa Hàng', to: '/' },
  { label: 'Danh Mục', to: '/products' },
  { label: 'Smartphone', to: '/products?category=smartphone' },
  { label: 'Thu Cũ', to: '/products?category=smartphone-thu-cu' },
  { label: 'Đồng Hồ', to: '/products?category=smartwatch' },
  { label: 'Phụ Kiện', to: '/products?category=phu-kien' },
  { label: 'Đơn của tôi', to: '/account/orders' },
];

export function Navbar() {
  const { pathname, search } = useLocation();
  const { itemCount } = useCart();
  const [mobileOpen, setMobileOpen] = useState(false);
  const toggleBtnRef = useRef<HTMLButtonElement>(null);
  const firstDrawerLinkRef = useRef<HTMLAnchorElement>(null);

  const currentFull = `${pathname}${search}`;

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname, search]);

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
        className={`sk-globalnav ${mobileOpen ? 'is-open' : ''}`}
      >
        <nav aria-label="Điều hướng toàn cầu" className="sk-globalnav-inner">
          <Link
            to="/"
            className="sk-globalnav-link font-semibold text-[#1d1d1f] shrink-0"
            aria-label="AxistPhoneStore — Trang chủ"
          >
            <Smartphone className="size-4 text-[#1d1d1f]" aria-hidden="true" />
            <span className="text-[13px] font-semibold tracking-tight text-[#1d1d1f]">
              AxistPhoneStore
            </span>
          </Link>

          {/* Desktop nav >= 834px */}
          <div className="sk-globalnav-desktop">
            <div className="flex items-center justify-center gap-5 flex-1">
              {PRIMARY_NAV_ITEMS.map((item) => {
                const isActive =
                  item.to === '/'
                    ? pathname === '/'
                    : item.to.includes('?')
                      ? currentFull === item.to
                      : pathname === item.to && !search;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    aria-current={isActive ? 'page' : undefined}
                    className="sk-globalnav-link"
                  >
                    {item.label}
                  </Link>
                );
              })}
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <Link
                to="/cart"
                className="sk-globalnav-link relative"
                aria-label={`Giỏ hàng, ${itemCount} sản phẩm`}
              >
                <ShoppingBag className="size-4" aria-hidden="true" />
                <span>Giỏ hàng</span>
                {itemCount > 0 && (
                  <span className="inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-[#0071e3] px-1 text-[10px] font-semibold text-white">
                    {itemCount}
                  </span>
                )}
              </Link>
              <Link to="/login" className="sk-globalnav-link">
                Đăng nhập
              </Link>
              <Link
                to="/dashboard"
                className="sk-globalnav-link font-medium text-[#0066cc] hover:text-[#0071e3]"
              >
                Quản trị
              </Link>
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
      </header>

      {/* Mobile full-screen 100dvh drawer <= 833px */}
      {mobileOpen && (
        <div
          id="mobile-globalnav-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Menu điều hướng di động"
          className="sk-globalnav-drawer"
        >
          {PRIMARY_NAV_ITEMS.map((item, idx) => (
            <Link
              key={item.to}
              ref={idx === 0 ? firstDrawerLinkRef : undefined}
              to={item.to}
              onClick={closeDrawer}
              className="sk-globalnav-drawer-link"
            >
              <span>{item.label}</span>
              <ChevronRight className="size-5 text-[#86868b]" aria-hidden="true" />
            </Link>
          ))}
          <Link to="/cart" onClick={closeDrawer} className="sk-globalnav-drawer-link">
            <span>Giỏ hàng {itemCount > 0 ? `(${itemCount})` : ''}</span>
            <ChevronRight className="size-5 text-[#86868b]" aria-hidden="true" />
          </Link>
          <Link to="/login" onClick={closeDrawer} className="sk-globalnav-drawer-link">
            <span>Đăng nhập</span>
            <ChevronRight className="size-5 text-[#86868b]" aria-hidden="true" />
          </Link>
          <Link to="/dashboard" onClick={closeDrawer} className="sk-globalnav-drawer-link text-[#0071e3]">
            <span>Quản trị cửa hàng</span>
            <ChevronRight className="size-5 text-[#0071e3]" aria-hidden="true" />
          </Link>
        </div>
      )}
    </>
  );
}
