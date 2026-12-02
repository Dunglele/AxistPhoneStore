import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ChevronRight,
  RefreshCw,
  Scale,
  Search,
  Smartphone,
  X,
} from 'lucide-react';
import { api, parseApiError } from '../../api/client';
import type {
  DeviceDTO,
  DeviceStatus,
  InventoryDTO,
  TrackingMode,
  UserDTO,
} from '../../contracts/types';
import { hasPermission, ROLE_LABELS } from '../../contracts/permissions';
import {
  DEVICE_STATUS_LABEL,
  formatDateTimeVN,
  formatVnd,
} from '../../contracts/format';
import { StatusBadge } from '../../components/store/StatusBadge';
import {
  EmptyState,
  ErrorState,
  PageSkeleton,
  PermissionDeniedState,
} from '../../components/store/FeedbackStates';
import { PaginationBar } from '../../components/store/PaginationBar';

interface ReconcileDiscrepancy {
  sku: string;
  branchId?: string;
  productName?: string;
  inventory?: { stock?: number; reserved?: number; shipped?: number; quarantined?: number };
  actual?: { stock?: number; reserved?: number; shipped?: number; quarantined?: number };
  expected?: { stock?: number; reserved?: number; shipped?: number; quarantined?: number };
  delta?: Record<string, number>;
  message?: string;
}

interface ReconcileReport {
  checkedAt: string;
  totalChecked: number;
  discrepancies: ReconcileDiscrepancy[];
  isConsistent: boolean;
}

const ALL_DEVICE_STATUSES: DeviceStatus[] = [
  'available',
  'reserved',
  'shipped',
  'sold',
  'quarantined',
  'return_to_supplier',
  'written_off',
];

const GRADE_LABELS: Record<string, string> = {
  new: 'Mới 100%',
  like_new: 'Như mới',
  good: 'Tốt',
  fair: 'Trung bình',
  damaged: 'Hư hỏng',
};

function parseReconcileResponse(raw: unknown): ReconcileReport {
  const obj = (raw && typeof raw === 'object' && 'data' in raw ? (raw as { data: unknown }).data : raw) as
    | Record<string, unknown>
    | ReconcileDiscrepancy[]
    | null;

  if (Array.isArray(obj)) {
    const mismatches = obj.filter((item) => item && typeof item === 'object');
    return {
      checkedAt: new Date().toISOString(),
      totalChecked: mismatches.length,
      discrepancies: mismatches,
      isConsistent: mismatches.length === 0,
    };
  }

  if (obj && typeof obj === 'object') {
    const list =
      (Array.isArray(obj.discrepancies) && (obj.discrepancies as ReconcileDiscrepancy[])) ||
      (Array.isArray(obj.mismatches) && (obj.mismatches as ReconcileDiscrepancy[])) ||
      (Array.isArray(obj.items)
        ? (obj.items as Array<ReconcileDiscrepancy & { matched?: boolean; ok?: boolean }>).filter(
            (i) => i.matched === false || i.ok === false,
          )
        : []);
    const totalChecked =
      typeof obj.totalChecked === 'number'
        ? obj.totalChecked
        : typeof obj.checkedCount === 'number'
          ? obj.checkedCount
          : Array.isArray(obj.items)
            ? obj.items.length
            : list.length;
    return {
      checkedAt: typeof obj.checkedAt === 'string' ? obj.checkedAt : new Date().toISOString(),
      totalChecked,
      discrepancies: list,
      isConsistent: typeof obj.consistent === 'boolean' ? obj.consistent : list.length === 0,
    };
  }

  return {
    checkedAt: new Date().toISOString(),
    totalChecked: 0,
    discrepancies: [],
    isConsistent: true,
  };
}

export function InventoryPage() {
  const { user } = useOutletContext<{ user: UserDTO }>();
  const navigate = useNavigate();

  const canRead =
    hasPermission(user, 'inventory:read') || hasPermission(user, 'inventory:write');

  const [activeTab, setActiveTab] = useState<'inventory' | 'devices'>('inventory');

  // Tab 1: Inventory by SKU
  const [inventory, setInventory] = useState<InventoryDTO[]>([]);
  const [invLoading, setInvLoading] = useState(true);
  const [invError, setInvError] = useState<string | null>(null);
  const [invSearch, setInvSearch] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | TrackingMode>('all');
  const [invPage, setInvPage] = useState(1);
  const [invPageSize, setInvPageSize] = useState(12);

  // Reconcile state
  const [reconciling, setReconciling] = useState(false);
  const [reconcileReport, setReconcileReport] = useState<ReconcileReport | null>(null);

  // Tab 2: Physical devices ledger (server-side paginated)
  const [devices, setDevices] = useState<DeviceDTO[]>([]);
  const [devLoading, setDevLoading] = useState(true);
  const [devError, setDevError] = useState<string | null>(null);
  const [devSearch, setDevSearch] = useState('');
  const [devStatus, setDevStatus] = useState<'all' | DeviceStatus>('all');
  const [devOwnership, setDevOwnership] = useState<'all' | 'store' | 'customer'>('all');
  const [devPage, setDevPage] = useState(1);
  const [devPageSize, setDevPageSize] = useState(20);
  const [devTotal, setDevTotal] = useState(0);
  const [devHasNext, setDevHasNext] = useState(false);

  const fetchInventory = useCallback(async () => {
    setInvLoading(true);
    setInvError(null);
    try {
      const { data } = await api.get('/inventory', { params: { limit: 100 } });
      setInventory(Array.isArray(data?.data) ? (data.data as InventoryDTO[]) : []);
    } catch (err) {
      setInvError(parseApiError(err).message);
    } finally {
      setInvLoading(false);
    }
  }, []);

  const fetchDevices = useCallback(async () => {
    setDevLoading(true);
    setDevError(null);
    try {
      const params: Record<string, string | number> = { page: devPage, limit: devPageSize };
      if (devSearch.trim()) params.q = devSearch.trim();
      if (devStatus !== 'all') params.status = devStatus;
      if (devOwnership !== 'all') params.ownership = devOwnership;
      const { data } = await api.get('/devices', { params });
      const list = Array.isArray(data?.data) ? (data.data as DeviceDTO[]) : [];
      setDevices(list);
      setDevTotal(Number(data?.pageInfo?.total ?? list.length));
      setDevHasNext(Boolean(data?.pageInfo?.hasNext));
    } catch (err) {
      setDevError(parseApiError(err).message);
    } finally {
      setDevLoading(false);
    }
  }, [devSearch, devStatus, devOwnership, devPage, devPageSize]);

  useEffect(() => {
    if (!canRead) {
      setInvLoading(false);
      setDevLoading(false);
      return;
    }
    void fetchInventory();
  }, [canRead, fetchInventory]);

  useEffect(() => {
    if (!canRead) return;
    const timer = window.setTimeout(() => {
      void fetchDevices();
    }, 200);
    return () => window.clearTimeout(timer);
  }, [canRead, fetchDevices]);

  async function runReconcile() {
    setReconciling(true);
    try {
      const { data } = await api.get('/inventory/reconcile');
      const report = parseReconcileResponse(data);
      setReconcileReport(report);
      if (report.isConsistent) {
        toast.success('Đối chiếu tồn kho hoàn tất: Không phát hiện chênh lệch.');
      } else {
        toast.warning(`Phát hiện ${report.discrepancies.length} SKU có chênh lệch tồn kho!`);
      }
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setReconciling(false);
    }
  }

  const filteredInventory = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    return inventory.filter((row) => {
      if (modeFilter !== 'all' && row.trackingMode !== modeFilter) return false;
      if (!q) return true;
      return (
        row.sku.toLowerCase().includes(q) ||
        (row.productName ?? '').toLowerCase().includes(q) ||
        (row.brand ?? '').toLowerCase().includes(q)
      );
    });
  }, [inventory, invSearch, modeFilter]);

  const invSafePage = Math.min(invPage, Math.max(1, Math.ceil(filteredInventory.length / invPageSize)));
  const paginatedInventory = useMemo(() => {
    const start = (invSafePage - 1) * invPageSize;
    return filteredInventory.slice(start, start + invPageSize);
  }, [filteredInventory, invSafePage, invPageSize]);

  const bucketTotals = useMemo(() => {
    return inventory.reduce(
      (acc, row) => ({
        stock: acc.stock + Number(row.stock || 0),
        reserved: acc.reserved + Number(row.reserved || 0),
        shipped: acc.shipped + Number(row.shipped || 0),
        quarantined: acc.quarantined + Number(row.quarantined || 0),
      }),
      { stock: 0, reserved: 0, shipped: 0, quarantined: 0 },
    );
  }, [inventory]);

  const hasCostColumn = useMemo(
    () => devices.some((d) => d.currentCost !== undefined),
    [devices],
  );

  if (!canRead) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Bạn không có quyền xem Tồn kho & Sổ thiết bị"
          roleLabel={ROLE_LABELS[user.role] ?? user.role}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 px-4 lg:px-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#0071e3]">
            UI07 · Inventory Buckets & Physical Device Ledger
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#1d1d1f] sm:text-[28px]">
            Tồn kho & Sổ thiết bị IMEI
          </h1>
          <p className="mt-1 text-[15px] text-[#6e6e73]">
            Phân tách rõ 4 nhóm tồn kho (Khả dụng, Đang giữ, Đang giao, Cách ly) và tra cứu vòng đời từng thiết bị vật lý.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void runReconcile()}
            disabled={reconciling}
            className="sk-btn sk-btn-secondary"
          >
            <Scale className="size-4" aria-hidden="true" />
            {reconciling ? 'Đang đối chiếu…' : 'Đối chiếu tồn kho'}
          </button>
          <button
            type="button"
            onClick={() => {
              void fetchInventory();
              void fetchDevices();
            }}
            className="sk-btn sk-btn-secondary-neutral"
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            Làm mới
          </button>
        </div>
      </div>

      {/* Summary Bucket Strip */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#008009]">
            Khả dụng (stock)
          </p>
          <p className="mt-1.5 text-3xl font-semibold text-[#1d1d1f]">{bucketTotals.stock}</p>
        </div>
        <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#0066cc]">
            Đang giữ (reserved)
          </p>
          <p className="mt-1.5 text-3xl font-semibold text-[#1d1d1f]">{bucketTotals.reserved}</p>
        </div>
        <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#5c2d91]">
            Đang giao (shipped)
          </p>
          <p className="mt-1.5 text-3xl font-semibold text-[#1d1d1f]">{bucketTotals.shipped}</p>
        </div>
        <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#b64400]">
            Cách ly (quarantined)
          </p>
          <p className="mt-1.5 text-3xl font-semibold text-[#1d1d1f]">
            {bucketTotals.quarantined}
          </p>
        </div>
      </div>

      {/* Reconciliation Result Panel (Read-only inspection — NEVER auto-mutates!) */}
      {reconcileReport && (
        <section
          aria-label="Kết quả đối chiếu tồn kho"
          className={`rounded-[24px] p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] ${
            reconcileReport.isConsistent
              ? 'border border-[#008009]/20 bg-[#e8f6ea]'
              : 'border border-[#e30000]/25 bg-[#fdecec]'
          }`}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              {reconcileReport.isConsistent ? (
                <CheckCircle2
                  className="mt-0.5 size-5 shrink-0 text-[#008009]"
                  aria-hidden="true"
                />
              ) : (
                <AlertTriangle
                  className="mt-0.5 size-5 shrink-0 text-[#e30000]"
                  aria-hidden="true"
                />
              )}
              <div>
                <h2
                  className={`text-base font-semibold ${
                    reconcileReport.isConsistent ? 'text-[#008009]' : 'text-[#c40000]'
                  }`}
                >
                  {reconcileReport.isConsistent
                    ? 'Đối chiếu khớp 100% giữa bảng inventory và sổ thiết bị devices'
                    : `Cảnh báo: Phát hiện ${reconcileReport.discrepancies.length} SKU có chênh lệch tồn kho`}
                </h2>
                <p className="mt-0.5 text-xs text-[#424245]">
                  Kiểm tra lúc {formatDateTimeVN(reconcileReport.checkedAt)} · Chỉ đọc và cảnh báo, không tự ý sửa tổng tồn khi hệ thống đang giao dịch.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setReconcileReport(null)}
              aria-label="Đóng bảng đối chiếu"
              className="sk-iconcontrol bg-white/70 cursor-pointer"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          {!reconcileReport.isConsistent && (
            <div className="mt-4 overflow-x-auto rounded-2xl bg-white p-3">
              <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#e8e8ed] text-[#6e6e73]">
                    <th className="pb-2 pr-3">SKU</th>
                    <th className="pb-2 pr-3">Chi nhánh</th>
                    <th className="pb-2 pr-3">Ghi nhận trên Inventory</th>
                    <th className="pb-2 pr-3">Thực đếm trên Devices</th>
                    <th className="pb-2">Ghi chú chênh lệch</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e8e8ed]">
                  {reconcileReport.discrepancies.map((d, i) => {
                    const actualObj = d.actual ?? d.expected;
                    return (
                      <tr key={`${d.sku}-${i}`}>
                        <td className="py-2.5 pr-3 font-mono font-semibold text-[#1d1d1f]">
                          {d.sku}
                        </td>
                        <td className="py-2.5 pr-3">{d.branchId ?? 'CN01'}</td>
                        <td className="py-2.5 pr-3 font-mono">
                          stock:{d.inventory?.stock ?? 0}, res:{d.inventory?.reserved ?? 0}, ship:
                          {d.inventory?.shipped ?? 0}, quar:{d.inventory?.quarantined ?? 0}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[#c40000]">
                          stock:{actualObj?.stock ?? 0}, res:{actualObj?.reserved ?? 0}, ship:
                          {actualObj?.shipped ?? 0}, quar:{actualObj?.quarantined ?? 0}
                        </td>
                        <td className="py-2.5 text-[#c40000]">
                          {d.message ?? 'Vui lòng tra cứu chứng từ và lập phiếu kiểm kê.'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Pill Tabs */}
      <div
        role="tablist"
        aria-label="Chế độ xem tồn kho"
        className="inline-flex rounded-full bg-[#e8e8ed] p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'inventory'}
          onClick={() => setActiveTab('inventory')}
          className={`inline-flex items-center gap-2 rounded-full px-5 py-2 text-sm font-semibold transition-all cursor-pointer ${
            activeTab === 'inventory'
              ? 'bg-white text-[#1d1d1f] shadow-xs'
              : 'text-[#6e6e73] hover:text-[#1d1d1f]'
          }`}
        >
          <Boxes className="size-4" aria-hidden="true" />
          Tồn kho theo SKU ({inventory.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'devices'}
          onClick={() => setActiveTab('devices')}
          className={`inline-flex items-center gap-2 rounded-full px-5 py-2 text-sm font-semibold transition-all cursor-pointer ${
            activeTab === 'devices'
              ? 'bg-white text-[#1d1d1f] shadow-xs'
              : 'text-[#6e6e73] hover:text-[#1d1d1f]'
          }`}
        >
          <Smartphone className="size-4" aria-hidden="true" />
          Sổ thiết bị vật lý ({devices.length})
        </button>
      </div>

      {/* TAB 1: INVENTORY BY SKU */}
      {activeTab === 'inventory' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-[24px] bg-white p-4 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] sm:flex-row">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[#86868b]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={invSearch}
                onChange={(e) => {
                  setInvSearch(e.target.value);
                  setInvPage(1);
                }}
                placeholder="Tìm theo mã SKU, tên sản phẩm hoặc hãng..."
                className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-white pl-10 pr-4 text-[15px] text-[#1d1d1f]"
              />
            </div>
            <select
              aria-label="Lọc kiểu quản lý"
              value={modeFilter}
              onChange={(e) => {
                setModeFilter(e.target.value as 'all' | TrackingMode);
                setInvPage(1);
              }}
              className="h-11 rounded-xl border border-[#d2d2d7] bg-white px-3.5 text-[15px] text-[#1d1d1f]"
            >
              <option value="all">Tất cả kiểu quản lý</option>
              <option value="serialized">Serialized (IMEI / Serial)</option>
              <option value="bulk">Bulk (Số lượng)</option>
            </select>
          </div>

          {invLoading ? (
            <PageSkeleton variant="table" />
          ) : invError ? (
            <ErrorState message={invError} onRetry={() => void fetchInventory()} />
          ) : filteredInventory.length === 0 ? (
            <EmptyState
              icon={<Boxes className="size-7" aria-hidden="true" />}
              title="Chưa có dòng tồn kho nào phù hợp"
              description="Tạo sản phẩm có SKU hoặc nhập kho từ đơn mua hàng để khởi tạo tồn kho."
            />
          ) : (
            <div className="overflow-hidden rounded-[28px] bg-white shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#e8e8ed] bg-[#fafafc] text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
                      <th className="px-5 py-3.5">SKU</th>
                      <th className="px-4 py-3.5">Sản phẩm</th>
                      <th className="px-4 py-3.5">Quản lý</th>
                      <th className="px-4 py-3.5 text-right text-[#008009]">Khả dụng</th>
                      <th className="px-4 py-3.5 text-right text-[#0066cc]">Đang giữ</th>
                      <th className="px-4 py-3.5 text-right text-[#5c2d91]">Đang giao</th>
                      <th className="px-4 py-3.5 text-right text-[#b64400]">Cách ly</th>
                      <th className="px-5 py-3.5 text-right">Cập nhật</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e8e8ed]">
                    {paginatedInventory.map((row) => (
                      <tr key={row._id} className="hover:bg-[#f5f5f7]/60">
                        <td className="px-5 py-3.5 font-mono text-xs font-semibold text-[#1d1d1f]">
                          {row.sku}
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="font-medium text-[#1d1d1f]">{row.productName ?? '—'}</p>
                          <p className="text-xs text-[#6e6e73]">
                            {row.brand ? `${row.brand} · ` : ''}
                            {row.branchId}
                          </p>
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge
                            label={row.trackingMode === 'serialized' ? 'IMEI / Serial' : 'Số lượng'}
                            tone={row.trackingMode === 'serialized' ? 'info' : 'neutral'}
                          />
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold text-[#008009]">
                          {row.stock}
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold text-[#0066cc]">
                          {row.reserved}
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold text-[#5c2d91]">
                          {row.shipped}
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold text-[#b64400]">
                          {row.quarantined}
                        </td>
                        <td className="px-5 py-3.5 text-right text-xs text-[#6e6e73]">
                          {formatDateTimeVN(row.updatedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                page={invSafePage}
                pageSize={invPageSize}
                total={filteredInventory.length}
                unitLabel="mã SKU"
                pageSizeOptions={[12, 24, 50]}
                onPageChange={setInvPage}
                onPageSizeChange={(next) => {
                  setInvPageSize(next);
                  setInvPage(1);
                }}
              />
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PHYSICAL DEVICES LEDGER */}
      {activeTab === 'devices' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 rounded-[24px] bg-white p-4 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] md:grid-cols-12">
            <div className="relative md:col-span-6">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[#86868b]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={devSearch}
                onChange={(e) => {
                  setDevSearch(e.target.value);
                  setDevPage(1);
                }}
                placeholder="Tìm chính xác IMEI 15 số, Serial hoặc mã SKU..."
                className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-white pl-10 pr-4 font-mono text-sm text-[#1d1d1f]"
              />
            </div>

            <select
              aria-label="Lọc trạng thái thiết bị"
              value={devStatus}
              onChange={(e) => {
                setDevStatus(e.target.value as 'all' | DeviceStatus);
                setDevPage(1);
              }}
              className="h-11 rounded-xl border border-[#d2d2d7] bg-white px-3.5 text-[15px] text-[#1d1d1f] md:col-span-3"
            >
              <option value="all">Tất cả trạng thái máy</option>
              {ALL_DEVICE_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {DEVICE_STATUS_LABEL[st] ?? st}
                </option>
              ))}
            </select>

            <select
              aria-label="Lọc quyền sở hữu"
              value={devOwnership}
              onChange={(e) => {
                setDevOwnership(e.target.value as 'all' | 'store' | 'customer');
                setDevPage(1);
              }}
              className="h-11 rounded-xl border border-[#d2d2d7] bg-white px-3.5 text-[15px] text-[#1d1d1f] md:col-span-3"
            >
              <option value="all">Tất cả quyền sở hữu</option>
              <option value="store">Thuộc cửa hàng (store)</option>
              <option value="customer">Thuộc khách hàng (customer)</option>
            </select>
          </div>

          {devLoading ? (
            <PageSkeleton variant="table" />
          ) : devError ? (
            <ErrorState message={devError} onRetry={() => void fetchDevices()} />
          ) : devices.length === 0 ? (
            <EmptyState
              icon={<Smartphone className="size-7" aria-hidden="true" />}
              title="Không tìm thấy thiết bị vật lý nào"
              description="Kiểm tra lại IMEI/Serial đang tìm kiếm hoặc đổi bộ lọc trạng thái."
            />
          ) : (
            <div className="overflow-hidden rounded-[28px] bg-white shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[880px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#e8e8ed] bg-[#fafafc] text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
                      <th className="px-5 py-3.5">IMEI / Serial</th>
                      <th className="px-4 py-3.5">SKU & Sản phẩm</th>
                      <th className="px-4 py-3.5">Vị trí</th>
                      <th className="px-4 py-3.5">Sở hữu</th>
                      <th className="px-4 py-3.5">Tình trạng</th>
                      <th className="px-4 py-3.5">Trạng thái</th>
                      {hasCostColumn && <th className="px-4 py-3.5 text-right">Giá vốn</th>}
                      <th className="px-5 py-3.5 text-right">Vòng đời</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e8e8ed]">
                    {devices.map((dev) => (
                      <tr
                        key={dev._id}
                        onClick={() => navigate(`/dashboard/devices/${dev._id}`)}
                        className="cursor-pointer hover:bg-[#f5f5f7]/70"
                      >
                        <td className="px-5 py-3.5">
                          <p className="font-mono text-xs font-semibold text-[#0066cc]">
                            {dev.imei ?? dev.serialNumber ?? dev.identifiers[0] ?? '—'}
                          </p>
                          {dev.secondaryImei && (
                            <p className="font-mono text-[11px] text-[#6e6e73]">
                              IMEI 2: {dev.secondaryImei}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="font-mono text-xs font-semibold text-[#1d1d1f]">{dev.sku}</p>
                          <p className="text-xs text-[#6e6e73]">{dev.productName ?? '—'}</p>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-[#424245]">
                          {dev.branchId} / {dev.locationId}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge
                            label={dev.ownership === 'store' ? 'Cửa hàng' : 'Khách hàng'}
                            tone={dev.ownership === 'store' ? 'neutral' : 'purple'}
                          />
                        </td>
                        <td className="px-4 py-3.5 text-xs text-[#424245]">
                          <span>{GRADE_LABELS[dev.condition?.grade] ?? dev.condition?.grade ?? '—'}</span>
                          {dev.condition?.batteryHealth !== undefined && (
                            <span className="ml-1.5 text-[#6e6e73]">
                              · Pin {dev.condition.batteryHealth}%
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge status={dev.status} domain="device" />
                        </td>
                        {hasCostColumn && (
                          <td className="px-4 py-3.5 text-right font-semibold text-[#1d1d1f]">
                            {dev.currentCost !== undefined ? formatVnd(dev.currentCost) : '—'}
                          </td>
                        )}
                        <td className="px-5 py-3.5 text-right">
                          <Link
                            to={`/dashboard/devices/${dev._id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#0066cc] hover:underline"
                          >
                            Chi tiết
                            <ChevronRight className="size-3.5" aria-hidden="true" />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                page={devPage}
                pageSize={devPageSize}
                total={devTotal}
                hasNext={devHasNext}
                unitLabel="thiết bị"
                pageSizeOptions={[15, 20, 50]}
                onPageChange={setDevPage}
                onPageSizeChange={(next) => {
                  setDevPageSize(next);
                  setDevPage(1);
                }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
