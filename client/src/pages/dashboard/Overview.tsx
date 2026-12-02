import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Boxes,
  FileSpreadsheet,
  FolderTree,
  Package,
  RefreshCw,
  ScanBarcode,
  ShieldCheck,
  ShoppingCart,
  TrendingUp,
  Users,
} from 'lucide-react';
import { api, parseApiError } from '../../api/client';
import type {
  InventoryDTO,
  OrderDTO,
  ReportSummaryDTO,
  UserDTO,
} from '../../contracts/types';
import {
  getUserRoles,
  hasPermission,
  ROLE_LABELS,
  type Permission,
} from '../../contracts/permissions';
import { formatDateTimeVN, formatVnd } from '../../contracts/format';
import { StatusBadge } from '../../components/store/StatusBadge';
import {
  EmptyState,
  ErrorState,
  PageSkeleton,
} from '../../components/store/FeedbackStates';

interface QuickShortcut {
  title: string;
  description: string;
  to: string;
  icon: typeof ShoppingCart;
  permission: Permission;
  accent: string;
}

const QUICK_SHORTCUTS: QuickShortcut[] = [
  {
    title: 'Bán hàng POS',
    description: 'Quét IMEI, giữ chỗ & thu tiền tại quầy',
    to: '/dashboard/pos',
    icon: ShoppingCart,
    permission: 'pos:sell',
    accent: 'bg-[#e8f2fc] text-[#0071e3]',
  },
  {
    title: 'Danh mục động',
    description: 'Attribute Builder & xem trước form/bộ lọc',
    to: '/dashboard/categories',
    icon: FolderTree,
    permission: 'categories:read',
    accent: 'bg-[#f2ecfb] text-[#5c2d91]',
  },
  {
    title: 'Sản phẩm & SKU',
    description: 'Quản lý thông số động và biến thể SKU',
    to: '/dashboard/products',
    icon: Package,
    permission: 'products:write',
    accent: 'bg-[#e8f6ea] text-[#008009]',
  },
  {
    title: 'Tồn kho & IMEI',
    description: 'Theo dõi 4 bucket tồn kho và sổ thiết bị',
    to: '/dashboard/inventory',
    icon: Boxes,
    permission: 'inventory:read',
    accent: 'bg-[#fff4eb] text-[#b64400]',
  },
  {
    title: 'Đơn mua hàng',
    description: 'Lập đơn mua và phê duyệt tách trách nhiệm',
    to: '/dashboard/purchases',
    icon: FileSpreadsheet,
    permission: 'purchasing:create',
    accent: 'bg-[#e8f2fc] text-[#0066cc]',
  },
  {
    title: 'Nhập kho IMEI',
    description: 'Quét lô IMEI 15 số và ghi sổ nguyên tử',
    to: '/dashboard/receipts',
    icon: ScanBarcode,
    permission: 'receipts:post',
    accent: 'bg-[#e8f6ea] text-[#008009]',
  },
  {
    title: 'Bảo hành',
    description: 'Tra cứu IMEI, chẩn đoán & bàn giao máy',
    to: '/dashboard/warranties',
    icon: ShieldCheck,
    permission: 'warranties:manage',
    accent: 'bg-[#f2ecfb] text-[#5c2d91]',
  },
  {
    title: 'Thu cũ đổi mới',
    description: 'Kiểm định, định giá & duyệt tái bán',
    to: '/dashboard/trade-ins',
    icon: RefreshCw,
    permission: 'tradeins:inspect',
    accent: 'bg-[#fff4eb] text-[#b64400]',
  },
  {
    title: 'Báo cáo kinh doanh',
    description: 'Doanh số, dòng tiền, lãi gộp & tồn kho',
    to: '/dashboard/reports',
    icon: BarChart3,
    permission: 'reports:read',
    accent: 'bg-[#e8f2fc] text-[#0071e3]',
  },
  {
    title: 'Người dùng & RBAC',
    description: 'Phân quyền vai trò và thu hồi phiên',
    to: '/dashboard/users',
    icon: Users,
    permission: 'users:manage',
    accent: 'bg-[#e8e8ed] text-[#1d1d1f]',
  },
];

function extractArray<T>(payload: unknown): T[] {
  if (Array.isArray(payload)) return payload as T[];
  if (payload && typeof payload === 'object' && Array.isArray((payload as { data?: unknown }).data)) {
    return (payload as { data: T[] }).data;
  }
  return [];
}

function extractObject<T>(payload: unknown): T | null {
  if (!payload || typeof payload !== 'object') return null;
  if ('data' in payload && (payload as { data?: unknown }).data && typeof (payload as { data?: unknown }).data === 'object') {
    return (payload as { data: T }).data;
  }
  return payload as T;
}

export function Overview() {
  const { user } = useOutletContext<{ user: UserDTO }>();

  const canReadReports = hasPermission(user, 'reports:read');
  const canReadCost = hasPermission(user, 'reports:cost');
  const canReadInventory = hasPermission(user, 'inventory:read');
  const canReadOrders =
    hasPermission(user, 'orders:read') || hasPermission(user, 'payments:capture');

  const [report, setReport] = useState<ReportSummaryDTO | null>(null);
  const [inventory, setInventory] = useState<InventoryDTO[]>([]);
  const [recentOrders, setRecentOrders] = useState<OrderDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [partialWarnings, setPartialWarnings] = useState<string[]>([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setFatalError(null);
    setPartialWarnings([]);

    const warnings: string[] = [];
    let attempted = 0;
    let failed = 0;

    const tasks: Promise<void>[] = [];

    if (canReadReports) {
      attempted += 1;
      tasks.push(
        api
          .get('/reports/summary')
          .then(({ data }) => {
            setReport(extractObject<ReportSummaryDTO>(data));
          })
          .catch((err) => {
            failed += 1;
            warnings.push(`Báo cáo tổng hợp: ${parseApiError(err).message}`);
          }),
      );
    }

    if (canReadInventory) {
      attempted += 1;
      tasks.push(
        api
          .get('/inventory', { params: { limit: 100 } })
          .then(({ data }) => {
            setInventory(extractArray<InventoryDTO>(data));
          })
          .catch((err) => {
            failed += 1;
            warnings.push(`Tồn kho: ${parseApiError(err).message}`);
          }),
      );
    }

    if (canReadOrders) {
      attempted += 1;
      tasks.push(
        api
          .get('/orders', { params: { limit: 5 } })
          .then(({ data }) => {
            setRecentOrders(extractArray<OrderDTO>(data));
          })
          .catch((err) => {
            failed += 1;
            warnings.push(`Đơn hàng gần đây: ${parseApiError(err).message}`);
          }),
      );
    }

    await Promise.all(tasks);

    if (attempted > 0 && failed === attempted) {
      setFatalError(warnings[0] ?? 'Không thể tải dữ liệu bảng điều khiển.');
    } else {
      setPartialWarnings(warnings);
    }
    setLoading(false);
  }, [canReadReports, canReadInventory, canReadOrders]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const inventorySummary = useMemo(() => {
    let stock = 0;
    let reserved = 0;
    let shipped = 0;
    let quarantined = 0;
    for (const row of inventory) {
      stock += Number(row.stock || 0);
      reserved += Number(row.reserved || 0);
      shipped += Number(row.shipped || 0);
      quarantined += Number(row.quarantined || 0);
    }
    const lowStock = inventory.filter((r) => (r.stock ?? 0) <= 2);
    const quarantinedItems = inventory.filter((r) => (r.quarantined ?? 0) > 0);
    return { stock, reserved, shipped, quarantined, lowStock, quarantinedItems };
  }, [inventory]);

  const shortcuts = useMemo(
    () => QUICK_SHORTCUTS.filter((item) => hasPermission(user, item.permission)),
    [user],
  );

  const userRoles = getUserRoles(user);

  if (loading) {
    return <PageSkeleton variant="table" />;
  }

  if (fatalError) {
    return (
      <div className="px-4 lg:px-6">
        <ErrorState
          title="Không thể tải bảng tổng quan vận hành"
          message={fatalError}
          onRetry={() => void loadData()}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 px-4 lg:px-6">
      {/* Role-aware Hero Header */}
      <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0071e3]">
              Chi nhánh CN01 · Hệ thống vận hành AxistPhoneStore
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#1d1d1f] sm:text-[28px]">
              Xin chào, {user.name}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {userRoles.map((r) => (
                <span
                  key={r}
                  className="inline-flex items-center rounded-full bg-[#f5f5f7] px-3 py-1 text-xs font-semibold text-[#1d1d1f]"
                >
                  {ROLE_LABELS[r] ?? r}
                </span>
              ))}
              {canReadCost && (
                <span className="inline-flex items-center rounded-full bg-[#e8f6ea] px-3 py-1 text-xs font-semibold text-[#008009]">
                  Được phép xem giá vốn
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadData()}
              className="sk-btn sk-btn-secondary-neutral"
            >
              <RefreshCw className="size-4" aria-hidden="true" />
              Làm mới
            </button>
            {hasPermission(user, 'pos:sell') && (
              <Link to="/dashboard/pos" className="sk-btn sk-btn-primary">
                <ShoppingCart className="size-4" aria-hidden="true" />
                Mở quầy POS
              </Link>
            )}
          </div>
        </div>

        {partialWarnings.length > 0 && (
          <div
            role="status"
            className="mt-4 flex items-start gap-2.5 rounded-2xl bg-[#fff4eb] px-4 py-3 text-sm text-[#b64400]"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">Một số phân hệ chưa trả dữ liệu:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
                {partialWarnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </section>

      {/* Financial KPIs (Reports permission) */}
      {canReadReports && report && (
        <section aria-label="Chỉ số kinh doanh">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-[#1d1d1f]">Chỉ số kinh doanh</h2>
            <Link
              to="/dashboard/reports"
              className="inline-flex items-center gap-1 text-sm font-medium text-[#0066cc] hover:underline"
            >
              Xem báo cáo chi tiết
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-[#6e6e73]">Doanh số bán hàng</p>
                <span className="flex size-9 items-center justify-center rounded-full bg-[#e8f2fc] text-[#0071e3]">
                  <TrendingUp className="size-4" aria-hidden="true" />
                </span>
              </div>
              <p className="mt-3 text-2xl font-semibold tracking-tight text-[#1d1d1f]">
                {formatVnd(report.salesRevenue)}
              </p>
              <p className="mt-1 text-xs text-[#6e6e73]">{report.orderCount} đơn hàng trong kỳ</p>
            </div>

            <div className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <p className="text-sm font-medium text-[#6e6e73]">Lãi gộp ước tính</p>
              {canReadCost && report.grossProfit !== undefined ? (
                <>
                  <p className="mt-3 text-2xl font-semibold tracking-tight text-[#008009]">
                    {formatVnd(report.grossProfit)}
                  </p>
                  <p className="mt-1 text-xs text-[#6e6e73]">
                    Giá vốn: {formatVnd(report.totalCost ?? '0')}
                  </p>
                </>
              ) : (
                <>
                  <p className="mt-3 text-lg font-semibold text-[#6e6e73]">Ẩn theo phân quyền</p>
                  <p className="mt-1 text-xs text-[#86868b]">Yêu cầu quyền xem giá vốn (reports:cost)</p>
                </>
              )}
            </div>

            <div className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <p className="text-sm font-medium text-[#6e6e73]">Dòng tiền thực thu ròng</p>
              <p className="mt-3 text-2xl font-semibold tracking-tight text-[#1d1d1f]">
                {formatVnd(report.netCash)}
              </p>
              <p className="mt-1 text-xs text-[#6e6e73]">
                Thu: {formatVnd(report.capturedCash)} · Hoàn: {formatVnd(report.refundedCash)}
              </p>
            </div>

            <div className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <p className="text-sm font-medium text-[#6e6e73]">Thu cũ & Bảo hành</p>
              <p className="mt-3 text-2xl font-semibold tracking-tight text-[#1d1d1f]">
                {report.tradeInCount} máy thu · {report.warrantyCount} BH
              </p>
              <p className="mt-1 text-xs text-[#6e6e73]">
                Chi mua lại: {formatVnd(report.tradeInOutflow)}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Inventory Bucket KPIs */}
      {canReadInventory && (
        <section aria-label="Tổng quan tồn kho 4 trạng thái">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-[#1d1d1f]">Tồn kho theo 4 nhóm trạng thái</h2>
            <Link
              to="/dashboard/inventory"
              className="inline-flex items-center gap-1 text-sm font-medium text-[#0066cc] hover:underline"
            >
              Mở sổ tồn kho & IMEI
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#008009]">
                Khả dụng (stock)
              </p>
              <p className="mt-2 text-3xl font-semibold text-[#1d1d1f]">{inventorySummary.stock}</p>
              <p className="mt-1 text-xs text-[#6e6e73]">{inventory.length} mã SKU theo dõi</p>
            </div>
            <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#0066cc]">
                Đang giữ chỗ (reserved)
              </p>
              <p className="mt-2 text-3xl font-semibold text-[#1d1d1f]">
                {inventorySummary.reserved}
              </p>
              <p className="mt-1 text-xs text-[#6e6e73]">Chờ thanh toán / bàn giao</p>
            </div>
            <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#5c2d91]">
                Đang giao (shipped)
              </p>
              <p className="mt-2 text-3xl font-semibold text-[#1d1d1f]">
                {inventorySummary.shipped}
              </p>
              <p className="mt-1 text-xs text-[#6e6e73]">Đã xuất kho giao vận</p>
            </div>
            <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#b64400]">
                Cách ly (quarantined)
              </p>
              <p className="mt-2 text-3xl font-semibold text-[#1d1d1f]">
                {inventorySummary.quarantined}
              </p>
              <p className="mt-1 text-xs text-[#6e6e73]">Hàng trả / thu cũ chờ duyệt</p>
            </div>
          </div>
        </section>
      )}

      {/* Quick Action Shortcuts */}
      <section aria-label="Lối tắt theo vai trò">
        <h2 className="mb-3 text-lg font-semibold text-[#1d1d1f]">Lối tắt nghiệp vụ</h2>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shortcuts.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                className="group flex items-start gap-3.5 rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-[2px_6px_16px_rgba(0,0,0,0.1)]"
              >
                <span
                  className={`flex size-11 shrink-0 items-center justify-center rounded-2xl ${item.accent}`}
                >
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-[#1d1d1f] group-hover:text-[#0071e3]">
                    {item.title}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#6e6e73]">
                    {item.description}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Recent Orders & Inventory Alerts */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {canReadOrders && (
          <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] xl:col-span-2">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-[#1d1d1f]">Đơn hàng gần đây</h2>
                <p className="text-xs text-[#6e6e73]">5 chứng từ mới nhất tại chi nhánh CN01</p>
              </div>
              <Link
                to="/dashboard/orders"
                className="inline-flex items-center gap-1 text-sm font-medium text-[#0066cc] hover:underline"
              >
                Tất cả đơn hàng
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </div>

            {recentOrders.length === 0 ? (
              <EmptyState
                title="Chưa có đơn hàng nào"
                description="Khi nhân viên bán hàng tạo đơn tại POS hoặc khách đặt online, đơn mới sẽ xuất hiện tại đây."
                className="shadow-none py-10"
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#e8e8ed] text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
                      <th className="pb-3 pr-4">Mã đơn</th>
                      <th className="pb-3 pr-4">Khách hàng</th>
                      <th className="pb-3 pr-4">Tổng tiền</th>
                      <th className="pb-3 pr-4">Trạng thái</th>
                      <th className="pb-3 text-right">Thời gian</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e8e8ed]">
                    {recentOrders.map((order) => (
                      <tr key={order._id} className="hover:bg-[#f5f5f7]/60">
                        <td className="py-3.5 pr-4 font-semibold text-[#0066cc]">
                          <Link to={`/dashboard/orders/${order._id}`} className="hover:underline">
                            {order.code}
                          </Link>
                        </td>
                        <td className="py-3.5 pr-4">
                          <p className="font-medium text-[#1d1d1f]">{order.customerName}</p>
                          {order.customerPhone && (
                            <p className="text-xs text-[#6e6e73]">{order.customerPhone}</p>
                          )}
                        </td>
                        <td className="py-3.5 pr-4 font-semibold text-[#1d1d1f]">
                          {formatVnd(order.total)}
                        </td>
                        <td className="py-3.5 pr-4">
                          <StatusBadge status={order.status} domain="order" />
                        </td>
                        <td className="py-3.5 text-right text-xs text-[#6e6e73]">
                          {formatDateTimeVN(order.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {canReadInventory && (
          <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-[#1d1d1f]">Cảnh báo kho</h2>
                <p className="text-xs text-[#6e6e73]">SKU sắp hết (≤ 2) hoặc đang cách ly</p>
              </div>
              <Link
                to="/dashboard/inventory"
                className="text-xs font-semibold text-[#0066cc] hover:underline"
              >
                Chi tiết
              </Link>
            </div>

            {inventorySummary.lowStock.length === 0 &&
            inventorySummary.quarantinedItems.length === 0 ? (
              <div className="rounded-2xl bg-[#e8f6ea] p-4 text-sm text-[#008009]">
                Tất cả SKU đều có tồn kho ổn định và không có máy tồn đọng ở khu cách ly.
              </div>
            ) : (
              <div className="space-y-2.5">
                {inventorySummary.lowStock.slice(0, 5).map((item) => (
                  <div
                    key={item._id}
                    className="flex items-center justify-between gap-3 rounded-2xl bg-[#f5f5f7] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#1d1d1f]">{item.sku}</p>
                      <p className="truncate text-xs text-[#6e6e73]">
                        {item.productName ?? 'Sản phẩm theo SKU'}
                      </p>
                    </div>
                    <StatusBadge
                      label={item.stock === 0 ? 'Hết hàng' : `Còn ${item.stock}`}
                      tone={item.stock === 0 ? 'danger' : 'warning'}
                    />
                  </div>
                ))}

                {inventorySummary.quarantinedItems.slice(0, 3).map((item) => (
                  <div
                    key={`q-${item._id}`}
                    className="flex items-center justify-between gap-3 rounded-2xl bg-[#fff4eb] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#1d1d1f]">{item.sku}</p>
                      <p className="truncate text-xs text-[#b64400]">
                        {item.quarantined} máy đang ở khu cách ly
                      </p>
                    </div>
                    <StatusBadge status="quarantined" domain="device" />
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
