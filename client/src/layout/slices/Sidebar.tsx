import * as React from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  BarChart3,
  Boxes,
  Building2,
  ClipboardCheck,
  Clock,
  FileSpreadsheet,
  FileText,
  FolderTree,
  Globe,
  Image as ImageIcon,
  LayoutDashboard,
  LogOut,
  Package,
  Receipt,
  RefreshCw,
  RotateCcw,
  ScanBarcode,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  Tag,
  Truck,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '../../components/ui/sidebar';
import type { UserDTO } from '../../contracts/types';
import { hasPermission, ROLE_LABELS, type Permission } from '../../contracts/permissions';

interface NavEntry {
  title: string;
  url: string;
  icon: React.ComponentType<{ className?: string }>;
  anyOf?: Permission[];
}

interface NavGroup {
  label: string;
  items: NavEntry[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Tổng quan',
    items: [
      { title: 'Tổng quan', url: '/dashboard', icon: LayoutDashboard, anyOf: ['dashboard:view'] },
    ],
  },
  {
    label: 'Sản phẩm & Danh mục',
    items: [
      { title: 'Danh mục động', url: '/dashboard/categories', icon: FolderTree, anyOf: ['categories:read', 'categories:write'] },
      { title: 'Sản phẩm & SKU', url: '/dashboard/products', icon: Package, anyOf: ['products:write', 'categories:read'] },
      { title: 'Khuyến mãi', url: '/dashboard/promotions', icon: Tag, anyOf: ['promotions:manage', 'pos:sell', 'payments:capture'] },
      { title: 'Giao diện & Kệ (Shelf)', url: '/dashboard/storefront', icon: ImageIcon, anyOf: ['products:write', 'categories:write', 'users:manage'] },
      { title: 'Tối ưu SEO', url: '/dashboard/seo', icon: Globe, anyOf: ['products:write', 'categories:write', 'users:manage'] },
    ],
  },
  {
    label: 'Kho & Mua hàng',
    items: [
      { title: 'Tồn kho & IMEI', url: '/dashboard/inventory', icon: Boxes, anyOf: ['inventory:read', 'inventory:write'] },
      { title: 'Nhà cung cấp', url: '/dashboard/suppliers', icon: Building2, anyOf: ['purchasing:create', 'purchasing:approve'] },
      { title: 'Đơn mua hàng', url: '/dashboard/purchases', icon: FileSpreadsheet, anyOf: ['purchasing:create', 'purchasing:approve'] },
      { title: 'Nhập kho IMEI', url: '/dashboard/receipts', icon: ScanBarcode, anyOf: ['receipts:post', 'inventory:write', 'purchasing:approve'] },
      { title: 'Kiểm kê kho', url: '/dashboard/stock-counts', icon: ClipboardCheck, anyOf: ['stockcounts:create', 'stockcounts:approve'] },
    ],
  },
  {
    label: 'Bán hàng & Đơn hàng',
    items: [
      { title: 'Bán hàng POS', url: '/dashboard/pos', icon: ShoppingCart, anyOf: ['pos:sell'] },
      { title: 'Đơn hàng', url: '/dashboard/orders', icon: Receipt, anyOf: ['orders:read', 'payments:capture'] },
      { title: 'Khách hàng', url: '/dashboard/customers', icon: UserCheck, anyOf: ['customers:read', 'customers:write'] },
      { title: 'Vận chuyển & COD', url: '/dashboard/shipments', icon: Truck, anyOf: ['shipments:manage', 'payments:capture'] },
      { title: 'Chốt ca', url: '/dashboard/shifts', icon: Clock, anyOf: ['shifts:manage', 'shifts:approve'] },
    ],
  },
  {
    label: 'Hậu mãi & Thu cũ',
    items: [
      { title: 'Bảo hành', url: '/dashboard/warranties', icon: ShieldCheck, anyOf: ['warranties:manage', 'orders:read'] },
      { title: 'Thu cũ đổi mới', url: '/dashboard/trade-ins', icon: RefreshCw, anyOf: ['tradeins:inspect', 'tradeins:approve', 'tradeins:purchase'] },
      { title: 'Đổi trả & Hoàn tiền', url: '/dashboard/returns', icon: RotateCcw, anyOf: ['returns:create', 'returns:approve', 'payments:refund', 'warranties:manage'] },
    ],
  },
  {
    label: 'Báo cáo & Hệ thống',
    items: [
      { title: 'Báo cáo', url: '/dashboard/reports', icon: BarChart3, anyOf: ['reports:read'] },
      { title: 'Người dùng & RBAC', url: '/dashboard/users', icon: Users, anyOf: ['users:manage'] },
      { title: 'Nhật ký kiểm toán', url: '/dashboard/audit-logs', icon: FileText, anyOf: ['users:manage', 'reports:cost'] },
      { title: 'Cài đặt tài khoản', url: '/dashboard/settings', icon: Settings, anyOf: ['dashboard:view'] },
    ],
  },
];

export function AppSidebar({
  user,
  onLogout,
  ...props
}: React.ComponentProps<typeof Sidebar> & {
  user: UserDTO;
  onLogout: () => void;
}) {
  const { pathname } = useLocation();

  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) =>
        !item.anyOf || item.anyOf.some((perm) => hasPermission(user, perm)),
    ),
  })).filter((group) => group.items.length > 0);

  const initials = user.name
    .split(' ')
    .filter(Boolean)
    .slice(-2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <Sidebar collapsible="offcanvas" {...props}>
      <SidebarHeader className="border-b border-[#e8e8ed] pb-3">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild className="data-[slot=sidebar-menu-button]:p-2!">
              <Link to="/dashboard">
                <span className="flex size-7 items-center justify-center rounded-lg bg-[#1d1d1f] text-white">
                  <Smartphone className="size-4" aria-hidden="true" />
                </span>
                <div className="flex flex-col leading-tight">
                  <span className="text-sm font-semibold text-[#1d1d1f]">AxistPhoneStore</span>
                  <span className="text-[11px] text-[#6e6e73]">Chi nhánh CN01</span>
                </div>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent className="gap-1 py-2">
        {visibleGroups.map((group) => (
          <SidebarGroup key={group.label} className="py-1">
            <SidebarGroupLabel className="text-[11px] font-semibold uppercase tracking-wider text-[#6e6e73]">
              {group.label}
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => {
                  const isActive =
                    item.url === '/dashboard'
                      ? pathname === '/dashboard'
                      : pathname === item.url || pathname.startsWith(`${item.url}/`);
                  const Icon = item.icon;
                  return (
                    <SidebarMenuItem key={item.url}>
                      <SidebarMenuButton
                        asChild
                        isActive={isActive}
                        tooltip={item.title}
                        className={
                          isActive
                            ? 'bg-[#0071e3]/10 text-[#0071e3] font-semibold hover:bg-[#0071e3]/15 hover:text-[#0071e3]'
                            : 'text-[#1d1d1f] hover:bg-[#e8e8ed]/70'
                        }
                      >
                        <Link to={item.url}>
                          <Icon className="size-4 shrink-0" aria-hidden="true" />
                          <span>{item.title}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter className="border-t border-[#e8e8ed] pt-3">
        <div className="flex items-center gap-2.5 rounded-xl bg-[#f5f5f7] px-2.5 py-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#1d1d1f] text-xs font-semibold text-white">
            {initials || 'NV'}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-[#1d1d1f]">{user.name}</p>
            <p className="truncate text-[11px] text-[#6e6e73]">
              {ROLE_LABELS[user.role] ?? user.role}
            </p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            title="Đăng xuất"
            aria-label="Đăng xuất"
            className="inline-flex size-8 items-center justify-center rounded-lg text-[#6e6e73] hover:bg-[#e8e8ed] hover:text-[#e30000] transition-colors cursor-pointer bg-transparent border-0"
          >
            <LogOut className="size-4" aria-hidden="true" />
          </button>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
