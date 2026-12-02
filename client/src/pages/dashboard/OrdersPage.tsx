import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  RefreshCw,
  Search,
  ShoppingCart,
} from 'lucide-react';
import { api, parseApiError } from '../../api/client';
import type { OrderChannel, OrderDTO, OrderStatus, PageInfo } from '../../contracts/types';
import { formatDateTimeVN, formatVnd, ORDER_STATUS_LABEL } from '../../contracts/format';
import { hasPermission, ROLE_LABELS } from '../../contracts/permissions';
import type { DashboardOutletContext } from '../../layout/DashboardLayout';
import { StatusBadge } from '../../components/store/StatusBadge';
import {
  EmptyState,
  ErrorState,
  PageSkeleton,
  PermissionDeniedState,
} from '../../components/store/FeedbackStates';

const STATUS_OPTIONS: Array<{ value: '' | OrderStatus; label: string }> = [
  { value: '', label: 'Tất cả trạng thái' },
  { value: 'pending_payment', label: ORDER_STATUS_LABEL.pending_payment },
  { value: 'confirmed_cod', label: ORDER_STATUS_LABEL.confirmed_cod },
  { value: 'paid', label: ORDER_STATUS_LABEL.paid },
  { value: 'shipped', label: ORDER_STATUS_LABEL.shipped },
  { value: 'delivered_pending_settlement', label: ORDER_STATUS_LABEL.delivered_pending_settlement },
  { value: 'completed', label: ORDER_STATUS_LABEL.completed },
  { value: 'returning', label: ORDER_STATUS_LABEL.returning },
  { value: 'cancelled', label: ORDER_STATUS_LABEL.cancelled },
];

const PAYMENT_METHOD_LABEL: Record<string, string> = {
  cash: 'Tiền mặt',
  transfer: 'Chuyển khoản',
  cod: 'COD',
  card: 'Thẻ',
};

export function OrdersPage() {
  const { user } = useOutletContext<DashboardOutletContext>();
  const [searchParams, setSearchParams] = useSearchParams();

  const canRead = hasPermission(user, 'orders:read') || hasPermission(user, 'payments:capture');
  const canSell = hasPermission(user, 'pos:sell');

  const statusFilter = (searchParams.get('status') || '') as '' | OrderStatus;
  const channelFilter = (searchParams.get('channel') || '') as '' | OrderChannel;
  const qParam = searchParams.get('q') || '';
  const pageParam = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1);

  const [searchInput, setSearchInput] = useState(qParam);
  const [orders, setOrders] = useState<OrderDTO[]>([]);
  const [pageInfo, setPageInfo] = useState<PageInfo>({
    page: 1,
    limit: 20,
    total: 0,
    hasNext: false,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadOrders = useCallback(async () => {
    if (!canRead) return;
    setLoading(true);
    setError('');
    try {
      const params: Record<string, string | number> = {
        page: pageParam,
        limit: 20,
      };
      if (statusFilter) params.status = statusFilter;
      if (channelFilter) params.channel = channelFilter;
      if (qParam.trim()) params.q = qParam.trim();

      const res = await api.get('/orders', { params });
      const list: OrderDTO[] = Array.isArray(res.data) ? res.data : (res.data?.data ?? []);
      setOrders(list);
      if (res.data?.pageInfo) {
        setPageInfo(res.data.pageInfo);
      } else {
        setPageInfo({ page: pageParam, limit: 20, total: list.length, hasNext: false });
      }
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [canRead, pageParam, statusFilter, channelFilter, qParam]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const updateFilter = (updates: Record<string, string>) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(updates)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in updates)) next.set('page', '1');
    setSearchParams(next);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateFilter({ q: searchInput.trim() });
  };

  if (!canRead) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Không có quyền xem danh sách đơn hàng"
          description="Tài khoản của bạn chưa được cấp quyền truy cập phân hệ Đơn hàng."
          roleLabel={ROLE_LABELS[user.role] ?? user.role}
        />
      </div>
    );
  }

  return (
    <div className="px-4 lg:px-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] font-semibold tracking-tight text-[#1d1d1f]">
            Quản lý Đơn hàng
          </h1>
          <p className="text-sm text-[#6e6e73]">
            Theo dõi tách biệt trạng thái đơn, trạng thái thu tiền và bàn giao / giao vận.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadOrders()}
            className="sk-btn sk-btn-secondary-neutral min-h-[44px]"
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            Làm mới
          </button>
          {canSell && (
            <Link to="/dashboard/pos" className="sk-btn sk-btn-primary min-h-[44px]">
              <ShoppingCart className="size-4" aria-hidden="true" />
              Mở POS bán hàng
            </Link>
          )}
        </div>
      </div>

      {/* Filters Card */}
      <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4">
        <form onSubmit={handleSearchSubmit} className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-5">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[#6e6e73]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm mã đơn, tên khách, số điện thoại..."
              aria-label="Tìm kiếm đơn hàng"
              className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white pl-10 pr-3 text-sm"
            />
          </div>

          <div className="md:col-span-3">
            <select
              aria-label="Lọc theo trạng thái đơn"
              value={statusFilter}
              onChange={(e) => updateFilter({ status: e.target.value })}
              className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm text-[#1d1d1f]"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value || 'all'} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Lọc theo kênh bán"
              value={channelFilter}
              onChange={(e) => updateFilter({ channel: e.target.value })}
              className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm text-[#1d1d1f]"
            >
              <option value="">Tất cả kênh</option>
              <option value="store">Tại quầy (POS)</option>
              <option value="online">Trực tuyến (Online)</option>
            </select>
          </div>

          <div className="md:col-span-2 flex gap-2">
            <button type="submit" className="sk-btn sk-btn-primary min-h-[44px] flex-1">
              Lọc
            </button>
            {(statusFilter || channelFilter || qParam) && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setSearchParams({});
                }}
                className="sk-btn sk-btn-secondary-neutral min-h-[44px]"
              >
                Xóa
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Table / States */}
      {loading ? (
        <PageSkeleton variant="table" />
      ) : error ? (
        <ErrorState
          title="Không thể tải danh sách đơn hàng"
          message={error}
          onRetry={() => void loadOrders()}
        />
      ) : orders.length === 0 ? (
        <EmptyState
          title="Chưa có đơn hàng phù hợp"
          description="Thử thay đổi bộ lọc trạng thái, kênh bán hoặc tạo đơn POS mới."
          action={
            canSell ? (
              <Link to="/dashboard/pos" className="sk-btn sk-btn-primary">
                Tạo đơn POS
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="rounded-[24px] bg-white shadow-[2px_4px_12px_rgba(0,0,0,0.06)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#e8e8ed] bg-[#fafafc] text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
                  <th className="px-5 py-3.5">Mã đơn</th>
                  <th className="px-4 py-3.5">Kênh</th>
                  <th className="px-4 py-3.5">Khách hàng</th>
                  <th className="px-4 py-3.5">Trạng thái đơn</th>
                  <th className="px-4 py-3.5">Thu tiền / Tổng đơn</th>
                  <th className="px-4 py-3.5">Thanh toán</th>
                  <th className="px-4 py-3.5">Ngày tạo</th>
                  <th className="px-5 py-3.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e8e8ed] text-sm">
                {orders.map((ord) => (
                  <tr key={ord._id} className="hover:bg-[#f5f5f7]/60 transition-colors">
                    <td className="px-5 py-3.5 font-mono font-semibold text-[#1d1d1f]">
                      <Link
                        to={`/dashboard/orders/${ord._id}`}
                        className="text-[#0066cc] hover:underline no-underline"
                      >
                        {ord.code}
                      </Link>
                      <p className="text-[11px] font-sans font-normal text-[#6e6e73]">
                        {ord.items.reduce((s, i) => s + i.quantity, 0)} sản phẩm
                      </p>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          ord.channel === 'store'
                            ? 'bg-[#e8f2fc] text-[#0066cc]'
                            : 'bg-[#f2ecfb] text-[#5c2d91]'
                        }`}
                      >
                        {ord.channel === 'store' ? 'POS Quầy' : 'Online'}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-medium text-[#1d1d1f]">{ord.customerName}</p>
                      <p className="text-xs text-[#6e6e73]">{ord.customerPhone || '—'}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={ord.status} domain="order" />
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-[#1d1d1f]">{formatVnd(ord.total)}</p>
                      <p className="text-xs text-[#008009]">
                        Đã thu: {formatVnd(ord.financial?.capturedAmount ?? '0')}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#424245]">
                      {PAYMENT_METHOD_LABEL[ord.paymentMethod] ?? ord.paymentMethod}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#6e6e73] whitespace-nowrap">
                      {formatDateTimeVN(ord.createdAt)}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <Link
                        to={`/dashboard/orders/${ord._id}`}
                        className="sk-btn sk-btn-secondary py-1.5 px-3 text-xs"
                      >
                        <Eye className="size-3.5" aria-hidden="true" />
                        Chi tiết
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e8e8ed] px-5 py-3.5 text-xs text-[#6e6e73]">
            <span>
              Trang <strong className="text-[#1d1d1f]">{pageInfo.page}</strong> · Tổng{' '}
              <strong className="text-[#1d1d1f]">{pageInfo.total}</strong> đơn hàng
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={pageInfo.page <= 1}
                onClick={() => updateFilter({ page: String(pageInfo.page - 1) })}
                className="sk-btn sk-btn-secondary-neutral py-1.5 px-3 text-xs"
              >
                <ChevronLeft className="size-3.5" aria-hidden="true" />
                Trước
              </button>
              <button
                type="button"
                disabled={!pageInfo.hasNext}
                onClick={() => updateFilter({ page: String(pageInfo.page + 1) })}
                className="sk-btn sk-btn-secondary-neutral py-1.5 px-3 text-xs"
              >
                Sau
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default OrdersPage;
