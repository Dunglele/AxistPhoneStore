import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ChevronRight, Search, Store } from 'lucide-react';
import { Separator } from '../../components/ui/separator';
import { SidebarTrigger } from '../../components/ui/sidebar';
import type { UserDTO } from '../../contracts/types';
import { ROLE_LABELS } from '../../contracts/permissions';
import { StatusBadge } from '../../components/store/StatusBadge';

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Tổng quan vận hành',
  '/dashboard/categories': 'Danh mục động',
  '/dashboard/products': 'Sản phẩm & SKU',
  '/dashboard/inventory': 'Tồn kho & IMEI',
  '/dashboard/devices': 'Chi tiết thiết bị IMEI',
  '/dashboard/suppliers': 'Nhà cung cấp',
  '/dashboard/purchases': 'Đơn mua hàng (PO)',
  '/dashboard/receipts': 'Nhập kho IMEI',
  '/dashboard/pos': 'Bán hàng tại quầy (POS)',
  '/dashboard/orders': 'Quản lý đơn hàng',
  '/dashboard/customers': 'Khách hàng',
  '/dashboard/warranties': 'Bảo hành thiết bị',
  '/dashboard/trade-ins': 'Thu cũ đổi mới',
  '/dashboard/returns': 'Đổi trả & Hoàn tiền',
  '/dashboard/refunds': 'Đổi trả & Hoàn tiền',
  '/dashboard/shipments': 'Vận chuyển & COD',
  '/dashboard/stock-counts': 'Kiểm kê kho',
  '/dashboard/shifts': 'Chốt ca thu ngân',
  '/dashboard/promotions': 'Khuyến mãi',
  '/dashboard/reports': 'Báo cáo & Thống kê',
  '/dashboard/users': 'Người dùng & RBAC',
  '/dashboard/members': 'Thành viên hệ thống',
  '/dashboard/settings': 'Cài đặt tài khoản',
};

function resolveBreadcrumbTitle(pathname: string): string {
  if (ROUTE_TITLES[pathname]) return ROUTE_TITLES[pathname];
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length >= 2) {
    const base = `/${segments[0]}/${segments[1]}`;
    if (ROUTE_TITLES[base]) return ROUTE_TITLES[base];
  }
  return 'Bảng điều khiển';
}

export function SiteHeader({ user }: { user?: UserDTO }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [quickQuery, setQuickQuery] = useState('');

  const pageTitle = resolveBreadcrumbTitle(pathname);

  const handleQuickSearch = (e: FormEvent) => {
    e.preventDefault();
    const q = quickQuery.trim();
    if (!q) return;
    if (/^(dh|ord|pos)/i.test(q)) {
      navigate(`/dashboard/orders?q=${encodeURIComponent(q)}`);
    } else {
      navigate(`/dashboard/inventory?q=${encodeURIComponent(q)}`);
    }
  };

  return (
    <header className="sticky top-0 z-30 flex h-(--header-height) shrink-0 items-center gap-2 border-b border-[#e8e8ed] bg-[#fafafc]/90 backdrop-blur-md transition-[width,height] ease-linear">
      <div className="flex w-full items-center gap-2 px-4 lg:px-6">
        <SidebarTrigger className="-ml-1" />
        <Separator orientation="vertical" className="mx-1 data-[orientation=vertical]:h-4" />

        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb quản trị" className="flex items-center gap-1.5 min-w-0">
          <Link
            to="/dashboard"
            className="hidden sm:inline text-xs font-medium text-[#6e6e73] hover:text-[#1d1d1f] no-underline"
          >
            Quản trị
          </Link>
          <ChevronRight className="hidden sm:inline size-3.5 text-[#86868b]" aria-hidden="true" />
          <h1 className="truncate text-sm font-semibold text-[#1d1d1f]">{pageTitle}</h1>
        </nav>

        {/* Quick Search for IMEI / Order Code */}
        <form
          onSubmit={handleQuickSearch}
          className="ml-auto hidden md:flex items-center relative w-64 lg:w-80"
          role="search"
          aria-label="Tra cứu nhanh IMEI hoặc mã đơn"
        >
          <Search
            className="pointer-events-none absolute left-3 size-4 text-[#86868b]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={quickQuery}
            onChange={(e) => setQuickQuery(e.target.value)}
            placeholder="Tra cứu nhanh IMEI, SKU, mã đơn…"
            aria-label="Tra cứu nhanh IMEI, SKU hoặc mã đơn"
            className="h-9 w-full rounded-full border border-[#d2d2d7] bg-white pl-9 pr-3 text-xs text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:outline-none"
          />
        </form>

        <div className="ml-auto md:ml-2 flex items-center gap-2.5 shrink-0">
          {user && (
            <StatusBadge
              tone="info"
              label={ROLE_LABELS[user.role] ?? user.role}
              className="hidden sm:inline-flex"
            />
          )}
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-full border border-[#d2d2d7] bg-white px-3 py-1.5 text-xs font-medium text-[#1d1d1f] no-underline hover:bg-[#e8e8ed] transition-colors"
          >
            <Store className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Cửa Hàng</span>
          </Link>
        </div>
      </div>
    </header>
  );
}
