import { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileText,
  RefreshCw,
  Search,
  Shield,
} from 'lucide-react';
import { api, parseApiError } from '../../api/client';
import type { UserDTO, UserRole } from '../../contracts/types';
import { hasPermission, ROLE_LABELS } from '../../contracts/permissions';
import { formatDateTimeVN } from '../../contracts/format';
import { StatusBadge } from '../../components/store/StatusBadge';
import {
  EmptyState,
  ErrorState,
  PageSkeleton,
  PermissionDeniedState,
} from '../../components/store/FeedbackStates';

interface AuditLogItem {
  _id: string;
  actorId?: string;
  actorName: string;
  actorEmail?: string;
  actorRole?: UserRole;
  action: string;
  targetType: string;
  targetId: string;
  requestId?: string;
  changedFields: Record<string, unknown>;
  createdAt?: string;
}

const TARGET_TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Tất cả đối tượng' },
  { value: 'order', label: 'Đơn hàng (order)' },
  { value: 'payment', label: 'Thanh toán (payment)' },
  { value: 'shipment', label: 'Vận đơn (shipment)' },
  { value: 'purchase_order', label: 'Đơn mua hàng (PO)' },
  { value: 'goods_receipt', label: 'Phiếu nhập kho (GR)' },
  { value: 'device', label: 'Thiết bị IMEI (device)' },
  { value: 'stock_count', label: 'Kiểm kê kho (stock_count)' },
  { value: 'return', label: 'Đổi trả (return)' },
  { value: 'trade_in', label: 'Thu cũ đổi mới (trade_in)' },
  { value: 'warranty', label: 'Bảo hành (warranty)' },
  { value: 'shift', label: 'Chốt ca (shift)' },
  { value: 'promotion', label: 'Khuyến mãi (promotion)' },
  { value: 'product', label: 'Sản phẩm (product)' },
  { value: 'category', label: 'Danh mục (category)' },
  { value: 'customer', label: 'Khách hàng (customer)' },
  { value: 'supplier', label: 'Nhà cung cấp (supplier)' },
  { value: 'store_setting', label: 'Giao diện Storefront (store_setting)' },
  { value: 'user', label: 'Người dùng & RBAC (user)' },
];

const TARGET_LABEL_MAP = new Map(TARGET_TYPE_OPTIONS.map((o) => [o.value, o.label]));

function getActionTone(action: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  const lower = action.toLowerCase();
  if (lower.includes('cancel') || lower.includes('reject') || lower.includes('revoke') || lower.includes('delete')) {
    return 'danger';
  }
  if (lower.includes('approve') || lower.includes('post') || lower.includes('capture') || lower.includes('settle')) {
    return 'success';
  }
  if (lower.includes('refund') || lower.includes('adjust') || lower.includes('close')) {
    return 'warning';
  }
  if (lower.includes('create') || lower.includes('open') || lower.includes('update')) {
    return 'info';
  }
  return 'neutral';
}

export function AuditLogsPage() {
  const { user } = useOutletContext<{ user: UserDTO }>();
  const canView =
    hasPermission(user, 'users:manage') || hasPermission(user, 'reports:cost');

  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [hasNext, setHasNext] = useState(false);

  const [targetType, setTargetType] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const limit = 25;

  const loadLogs = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setError('');
    try {
      const params: Record<string, string | number> = { page, limit };
      if (targetType) params.targetType = targetType;
      if (appliedQuery.trim()) params.q = appliedQuery.trim();

      const { data } = await api.get('/audit-logs', { params });
      const items: AuditLogItem[] = Array.isArray(data?.data) ? data.data : [];
      setLogs(items);
      setTotal(Number(data?.pageInfo?.total ?? items.length));
      setHasNext(Boolean(data?.pageInfo?.hasNext));
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [canView, page, targetType, appliedQuery]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  if (!canView) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Không có quyền xem Nhật ký kiểm toán"
          description="Chỉ Quản trị viên (users:manage) hoặc Quản lý có quyền xem tài chính (reports:cost) mới được tra cứu nhật ký kiểm toán hệ thống."
          roleLabel={ROLE_LABELS[user.role] ?? user.role}
        />
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="px-4 lg:px-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#0071e3]">
            Kiểm soát nội bộ · Truy vết bất biến
          </p>
          <h1 className="mt-1 text-[28px] font-semibold tracking-tight text-[#1d1d1f]">
            Nhật ký kiểm toán (Audit Logs)
          </h1>
          <p className="text-sm text-[#6e6e73]">
            Ghi nhận đầy đủ mọi thao tác nghiệp vụ quan trọng kèm người thực hiện, mã yêu cầu (requestId) và dữ liệu thay đổi.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadLogs()}
          className="sk-btn sk-btn-secondary-neutral min-h-[44px] self-start sm:self-auto"
        >
          <RefreshCw className="size-4" aria-hidden="true" />
          Làm mới
        </button>
      </div>

      {/* Filters */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setAppliedQuery(searchInput);
        }}
        className="rounded-[24px] bg-white p-4 sm:p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] flex flex-col gap-3 md:flex-row md:items-center"
      >
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[#6e6e73]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm theo mã hành động (order.create, user.update...), mã chứng từ hoặc requestId..."
            aria-label="Tìm kiếm nhật ký kiểm toán"
            className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] pl-10 pr-3 text-sm"
          />
        </div>
        <select
          aria-label="Lọc theo loại đối tượng"
          value={targetType}
          onChange={(e) => {
            setTargetType(e.target.value);
            setPage(1);
          }}
          className="min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm md:w-64"
        >
          {TARGET_TYPE_OPTIONS.map((opt) => (
            <option key={opt.value || 'all'} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <button type="submit" className="sk-btn sk-btn-primary min-h-[44px]">
          Lọc nhật ký
        </button>
      </form>

      {/* Summary Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6e6e73] px-1">
        <span className="inline-flex items-center gap-1.5">
          <Shield className="size-3.5 text-[#0071e3]" aria-hidden="true" />
          Tổng cộng <strong className="text-[#1d1d1f]">{total}</strong> bản ghi kiểm toán
        </span>
        <span>
          Trang <strong className="text-[#1d1d1f]">{page}</strong> / {totalPages}
        </span>
      </div>

      {/* Table */}
      {loading ? (
        <PageSkeleton variant="table" />
      ) : error ? (
        <ErrorState
          title="Không thể tải nhật ký kiểm toán"
          message={error}
          onRetry={() => void loadLogs()}
        />
      ) : logs.length === 0 ? (
        <EmptyState
          icon={<FileText className="size-6" aria-hidden="true" />}
          title="Chưa có bản ghi kiểm toán phù hợp"
          description="Thử thay đổi bộ lọc đối tượng hoặc từ khóa tìm kiếm."
        />
      ) : (
        <div className="rounded-[24px] bg-white shadow-[2px_4px_12px_rgba(0,0,0,0.06)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#e8e8ed] bg-[#fafafc] text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
                  <th className="px-5 py-3.5">Thời gian</th>
                  <th className="px-4 py-3.5">Người thực hiện</th>
                  <th className="px-4 py-3.5">Hành động</th>
                  <th className="px-4 py-3.5">Đối tượng & Mã</th>
                  <th className="px-4 py-3.5">Request ID</th>
                  <th className="px-5 py-3.5 text-right">Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e8e8ed] text-sm">
                {logs.map((item) => {
                  const isExpanded = expandedId === item._id;
                  const hasFields = Object.keys(item.changedFields || {}).length > 0;
                  return (
                    <tr key={item._id} className="align-top hover:bg-[#f5f5f7]/60">
                      <td className="px-5 py-3.5 whitespace-nowrap text-xs text-[#424245]">
                        {formatDateTimeVN(item.createdAt)}
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        <p className="font-semibold text-[#1d1d1f]">{item.actorName}</p>
                        {item.actorEmail && <p className="text-[#6e6e73]">{item.actorEmail}</p>}
                        {item.actorRole && (
                          <span className="mt-1 inline-block rounded-full bg-[#f5f5f7] px-2 py-0.5 text-[11px] font-medium text-[#424245]">
                            {ROLE_LABELS[item.actorRole] ?? item.actorRole}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge
                          tone={getActionTone(item.action)}
                          label={item.action}
                        />
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        <p className="font-medium text-[#1d1d1f]">
                          {TARGET_LABEL_MAP.get(item.targetType) ?? item.targetType}
                        </p>
                        <p className="font-mono text-[11px] text-[#6e6e73] break-all">
                          {item.targetId}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[11px] text-[#6e6e73] max-w-[150px] truncate">
                        {item.requestId ?? '—'}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {hasFields ? (
                          <div className="flex flex-col items-end gap-2">
                            <button
                              type="button"
                              onClick={() => setExpandedId(isExpanded ? null : item._id)}
                              className="sk-btn sk-btn-secondary-neutral py-1 px-2.5 text-xs"
                            >
                              {isExpanded ? (
                                <>
                                  Thu gọn
                                  <ChevronUp className="size-3.5" aria-hidden="true" />
                                </>
                              ) : (
                                <>
                                  Xem dữ liệu
                                  <ChevronDown className="size-3.5" aria-hidden="true" />
                                </>
                              )}
                            </button>
                            {isExpanded && (
                              <pre className="w-full max-w-md overflow-x-auto rounded-xl bg-[#f5f5f7] p-3 text-left font-mono text-[11px] text-[#1d1d1f] whitespace-pre-wrap break-words">
                                {JSON.stringify(item.changedFields, null, 2)}
                              </pre>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-[#86868b]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between border-t border-[#e8e8ed] px-5 py-3.5 text-xs text-[#6e6e73]">
            <span>
              Hiển thị {(page - 1) * limit + 1} – {Math.min(page * limit, total)} trên {total} bản ghi
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="sk-btn sk-btn-secondary-neutral py-1.5 px-3 text-xs disabled:opacity-40"
              >
                <ChevronLeft className="size-3.5" aria-hidden="true" />
                Trước
              </button>
              <button
                type="button"
                disabled={!hasNext}
                onClick={() => setPage((p) => p + 1)}
                className="sk-btn sk-btn-secondary-neutral py-1.5 px-3 text-xs disabled:opacity-40"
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
