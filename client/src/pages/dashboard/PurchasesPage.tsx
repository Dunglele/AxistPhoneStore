import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { toast } from 'sonner';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  Plus,
  ScanBarcode,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { api, parseApiError } from '../../api/client';
import type {
  PurchaseOrderDTO,
  PurchaseOrderStatus,
  SkuProjectionDTO,
  SupplierDTO,
  UserDTO,
} from '../../contracts/types';
import { hasPermission, ROLE_LABELS } from '../../contracts/permissions';
import {
  formatDateTimeVN,
  formatDateVN,
  formatVnd,
  PO_STATUS_LABEL,
} from '../../contracts/format';
import { StatusBadge } from '../../components/store/StatusBadge';
import {
  ConfirmActionModal,
  EmptyState,
  ErrorState,
  PageSkeleton,
  PermissionDeniedState,
} from '../../components/store/FeedbackStates';
import { PaginationBar } from '../../components/store/PaginationBar';

interface DraftPoLine {
  id: string;
  sku: string;
  orderedQty: string;
  expectedCost: string;
}

const PO_STATUS_TABS: Array<{ key: 'all' | PurchaseOrderStatus; label: string }> = [
  { key: 'all', label: 'Tất cả' },
  { key: 'draft', label: PO_STATUS_LABEL.draft },
  { key: 'approved', label: PO_STATUS_LABEL.approved },
  { key: 'partially_received', label: PO_STATUS_LABEL.partially_received },
  { key: 'received', label: PO_STATUS_LABEL.received },
  { key: 'cancelled', label: PO_STATUS_LABEL.cancelled },
];

function makeLineId(): string {
  return `pol_${Math.random().toString(36).slice(2, 10)}`;
}

function getCreatorId(createdBy: unknown): string {
  if (typeof createdBy === 'string') return createdBy;
  if (createdBy && typeof createdBy === 'object' && '_id' in createdBy) {
    return String((createdBy as { _id: unknown })._id);
  }
  return '';
}

function computeLineSubtotal(qtyStr: string, costStr: string): bigint {
  const q = /^\d+$/.test(qtyStr.trim()) ? BigInt(qtyStr.trim()) : 0n;
  const c = /^\d+$/.test(costStr.trim()) ? BigInt(costStr.trim()) : 0n;
  return q * c;
}

export function PurchasesPage() {
  const { user } = useOutletContext<{ user: UserDTO }>();
  const canCreate = hasPermission(user, 'purchasing:create');
  const canApprove = hasPermission(user, 'purchasing:approve');
  const canPostReceipt = hasPermission(user, 'receipts:post');
  const canAccess = canCreate || canApprove;

  const [orders, setOrders] = useState<PurchaseOrderDTO[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierDTO[]>([]);
  const [skus, setSkus] = useState<SkuProjectionDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | PurchaseOrderStatus>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Create PO modal
  const [createOpen, setCreateOpen] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftPoLine[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Approve PO confirmation
  const [approveTarget, setApproveTarget] = useState<PurchaseOrderDTO | null>(null);
  const [approving, setApproving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [poRes, supRes, skuRes] = await Promise.all([
        api.get('/purchase-orders', { params: { limit: 100 } }),
        api.get('/suppliers', { params: { active: 'true', limit: 100 } }),
        api.get('/skus', { params: { active: 'all', limit: 100 } }),
      ]);
      setOrders(Array.isArray(poRes.data?.data) ? (poRes.data.data as PurchaseOrderDTO[]) : []);
      setSuppliers(Array.isArray(supRes.data?.data) ? (supRes.data.data as SupplierDTO[]) : []);
      setSkus(Array.isArray(skuRes.data?.data) ? (skuRes.data.data as SkuProjectionDTO[]) : []);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (canAccess) {
      void loadData();
    } else {
      setLoading(false);
    }
  }, [canAccess, loadData]);

  useEffect(() => {
    if (!createOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) setCreateOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [createOpen, submitting]);

  const activeSuppliers = useMemo(() => suppliers.filter((s) => s.active), [suppliers]);

  const filteredOrders = useMemo(() => {
    if (statusFilter === 'all') return orders;
    return orders.filter((po) => po.status === statusFilter);
  }, [orders, statusFilter]);

  const draftTotals = useMemo(() => {
    let totalUnits = 0;
    let totalCost = 0n;
    for (const l of lines) {
      const q = Number.parseInt(l.orderedQty, 10);
      if (Number.isInteger(q) && q > 0) totalUnits += q;
      totalCost += computeLineSubtotal(l.orderedQty, l.expectedCost);
    }
    return { totalUnits, totalCost: totalCost.toString() };
  }, [lines]);

  function openCreateModal() {
    setSupplierId(activeSuppliers[0]?._id ?? '');
    setExpectedDeliveryDate('');
    setNotes('');
    setLines([
      {
        id: makeLineId(),
        sku: skus[0]?.sku ?? '',
        orderedQty: '5',
        expectedCost: skus[0]?.price ?? '20000000',
      },
    ]);
    setFieldErrors({});
    setBannerError(null);
    setCreateOpen(true);
  }

  function updateLine(id: string, patch: Partial<DraftPoLine>) {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  async function handleCreatePo() {
    setBannerError(null);
    const errs: Record<string, string> = {};
    if (!supplierId) errs.supplierId = 'Vui lòng chọn nhà cung cấp đang hoạt động.';
    if (lines.length === 0) errs.lines = 'Đơn mua hàng cần ít nhất 1 dòng SKU.';

    const seenSkus = new Set<string>();
    lines.forEach((l, idx) => {
      const sku = l.sku.trim().toUpperCase();
      if (!sku) {
        errs[`lines[${idx}].sku`] = 'Vui lòng chọn hoặc nhập mã SKU.';
      } else if (seenSkus.has(sku)) {
        errs[`lines[${idx}].sku`] = `SKU "${sku}" bị trùng trong cùng đơn mua.`;
      } else {
        seenSkus.add(sku);
      }

      const qty = Number(l.orderedQty);
      if (!Number.isInteger(qty) || qty < 1) {
        errs[`lines[${idx}].orderedQty`] = 'Số lượng đặt phải là số nguyên ≥ 1.';
      }

      if (!/^\d+$/.test(l.expectedCost.trim())) {
        errs[`lines[${idx}].expectedCost`] = 'Giá nhập dự kiến phải là số nguyên VND không âm.';
      }
    });

    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      setBannerError('Vui lòng sửa các lỗi hiển thị trên form đơn mua.');
      return;
    }

    setSubmitting(true);
    try {
      await api.post('/purchase-orders', {
        supplierId,
        expectedDeliveryDate: expectedDeliveryDate || undefined,
        notes: notes.trim() || undefined,
        lines: lines.map((l) => ({
          sku: l.sku.trim().toUpperCase(),
          orderedQty: Number(l.orderedQty),
          expectedCost: l.expectedCost.trim(),
        })),
      });
      toast.success('Đã tạo đơn mua hàng ở trạng thái Nháp (chờ Quản lý phê duyệt).');
      setCreateOpen(false);
      await loadData();
    } catch (err) {
      const parsed = parseApiError(err);
      setFieldErrors(parsed.fieldErrors ?? {});
      setBannerError(parsed.message);
      toast.error(parsed.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function confirmApprovePo() {
    if (!approveTarget) return;
    setApproving(true);
    try {
      await api.post(`/purchase-orders/${approveTarget._id}/approve`);
      toast.success(`Đã phê duyệt đơn mua ${approveTarget.code}. Kho có thể tiến hành nhập IMEI.`);
      setApproveTarget(null);
      await loadData();
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setApproving(false);
    }
  }

  if (!canAccess) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Bạn không có quyền truy cập Đơn mua hàng"
          roleLabel={ROLE_LABELS[user.role] ?? user.role}
        />
      </div>
    );
  }

  const approveTotalUnits = approveTarget
    ? approveTarget.lines.reduce((sum, l) => sum + Number(l.orderedQty || 0), 0)
    : 0;

  return (
    <div className="space-y-6 px-4 lg:px-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#0071e3]">
            UI08b · Purchase Orders & Maker-Checker Approval
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#1d1d1f] sm:text-[28px]">
            Đơn mua hàng (Purchase Orders)
          </h1>
          <p className="mt-1 text-[15px] text-[#6e6e73]">
            Phê duyệt tách trách nhiệm (người lập không được tự duyệt). Duyệt đơn mua chưa làm tăng tồn kho cho tới khi ghi sổ nhập hàng.
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={openCreateModal}
            disabled={activeSuppliers.length === 0}
            className="sk-btn sk-btn-primary shrink-0"
          >
            <Plus className="size-4" aria-hidden="true" />
            Tạo đơn mua (Nháp)
          </button>
        )}
      </div>

      {/* Status Filter Pills */}
      <div className="flex flex-wrap gap-2">
        {PO_STATUS_TABS.map((tab) => {
          const active = statusFilter === tab.key;
          const count =
            tab.key === 'all'
              ? orders.length
              : orders.filter((po) => po.status === tab.key).length;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`rounded-full px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-[#1d1d1f] text-white'
                  : 'bg-white text-[#424245] shadow-2xs hover:bg-[#e8e8ed]'
              }`}
            >
              {tab.label} ({count})
            </button>
          );
        })}
      </div>

      {/* PO List */}
      {loading ? (
        <PageSkeleton variant="table" />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadData()} />
      ) : filteredOrders.length === 0 ? (
        <EmptyState
          icon={<FileSpreadsheet className="size-7" aria-hidden="true" />}
          title="Chưa có đơn mua hàng nào"
          description="Tạo đơn mua hàng mới từ nhà cung cấp đang hoạt động, sau đó Quản lý sẽ phê duyệt."
          action={
            canCreate && activeSuppliers.length > 0 ? (
              <button type="button" onClick={openCreateModal} className="sk-btn sk-btn-primary">
                <Plus className="size-4" aria-hidden="true" />
                Tạo đơn mua đầu tiên
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          {filteredOrders
            .slice((Math.min(page, Math.max(1, Math.ceil(filteredOrders.length / pageSize))) - 1) * pageSize, Math.min(page, Math.max(1, Math.ceil(filteredOrders.length / pageSize))) * pageSize)
            .map((po) => {
            const totalOrdered = po.lines.reduce((s, l) => s + l.orderedQty, 0);
            const totalReceived = po.lines.reduce((s, l) => s + l.receivedQty, 0);
            const pct = totalOrdered > 0 ? Math.round((totalReceived / totalOrdered) * 100) : 0;
            const isExpanded = expandedId === po._id;
            const isCreator = getCreatorId(po.createdBy) === user._id;
            const supplierLabel =
              po.supplierName ??
              suppliers.find((s) => s._id === po.supplierId)?.name ??
              po.supplierId;

            return (
              <article
                key={po._id}
                className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-base font-semibold text-[#1d1d1f]">
                        {po.code}
                      </span>
                      <StatusBadge status={po.status} domain="po" />
                      <span className="text-xs text-[#6e6e73]">
                        Chi nhánh {po.branchId} · Lập lúc {formatDateTimeVN(po.createdAt)}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-[#1d1d1f]">
                      Nhà cung cấp: <span className="text-[#424245]">{supplierLabel}</span>
                      {po.expectedDeliveryDate && (
                        <span className="ml-3 text-xs text-[#6e6e73]">
                          · Dự kiến giao: {formatDateVN(po.expectedDeliveryDate)}
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="text-left lg:text-right">
                      <p className="text-xs text-[#6e6e73]">Tổng giá trị dự kiến</p>
                      <p className="text-lg font-semibold text-[#1d1d1f]">
                        {formatVnd(po.totalExpectedCost)}
                      </p>
                    </div>

                    {/* Maker-Checker Manager Approval Button */}
                    {po.status === 'draft' && canApprove && (
                      <div className="flex flex-col items-end gap-1">
                        <button
                          type="button"
                          disabled={isCreator}
                          onClick={() => setApproveTarget(po)}
                          className="sk-btn sk-btn-primary text-xs"
                        >
                          <CheckCircle2 className="size-4" aria-hidden="true" />
                          Duyệt đơn mua
                        </button>
                        {isCreator && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#fff4eb] px-2.5 py-0.5 text-[11px] font-medium text-[#b64400]">
                            <ShieldAlert className="size-3" aria-hidden="true" />
                            Người lập không được tự duyệt (Maker-Checker)
                          </span>
                        )}
                      </div>
                    )}

                    {/* Shortcut to Goods Receipt */}
                    {(po.status === 'approved' || po.status === 'partially_received') &&
                      canPostReceipt && (
                        <Link
                          to={`/dashboard/receipts?poId=${po._id}`}
                          className="sk-btn sk-btn-secondary text-xs"
                        >
                          <ScanBarcode className="size-4" aria-hidden="true" />
                          Nhập kho IMEI
                        </Link>
                      )}

                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : po._id)}
                      aria-expanded={isExpanded}
                      className="sk-iconcontrol cursor-pointer"
                      aria-label={isExpanded ? 'Thu gọn chi tiết dòng SKU' : 'Xem chi tiết dòng SKU'}
                    >
                      {isExpanded ? (
                        <ChevronUp className="size-4" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="size-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-[#6e6e73]">
                    <span>
                      Tiến độ nhận hàng: <strong className="text-[#1d1d1f]">{totalReceived}</strong> /{' '}
                      {totalOrdered} sản phẩm ({po.lines.length} dòng SKU)
                    </span>
                    <span className="font-semibold text-[#1d1d1f]">{pct}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#f5f5f7]">
                    <div
                      className="h-full rounded-full bg-[#0071e3] transition-all"
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                </div>

                {/* Expanded Line Table */}
                {isExpanded && (
                  <div className="overflow-x-auto border-t border-[#e8e8ed] pt-4">
                    <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#e8e8ed] text-[#6e6e73]">
                          <th className="pb-2 pr-3">SKU</th>
                          <th className="pb-2 pr-3">Kiểu quản lý</th>
                          <th className="pb-2 pr-3 text-right">Đặt mua</th>
                          <th className="pb-2 pr-3 text-right">Đã nhận</th>
                          <th className="pb-2 pr-3 text-right">Còn lại</th>
                          <th className="pb-2 text-right">Đơn giá dự kiến</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#e8e8ed]">
                        {po.lines.map((line) => {
                          const remaining = Math.max(0, line.orderedQty - line.receivedQty);
                          return (
                            <tr key={line.sku}>
                              <td className="py-2.5 pr-3 font-mono font-semibold text-[#1d1d1f]">
                                {line.sku}
                                {line.productName && (
                                  <span className="ml-2 font-sans font-normal text-[#6e6e73]">
                                    ({line.productName})
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 pr-3">
                                {line.trackingMode === 'serialized' ? 'IMEI / Serial' : 'Số lượng'}
                              </td>
                              <td className="py-2.5 pr-3 text-right font-semibold">
                                {line.orderedQty}
                              </td>
                              <td className="py-2.5 pr-3 text-right font-semibold text-[#008009]">
                                {line.receivedQty}
                              </td>
                              <td className="py-2.5 pr-3 text-right font-semibold text-[#0066cc]">
                                {remaining}
                              </td>
                              <td className="py-2.5 text-right font-semibold text-[#1d1d1f]">
                                {formatVnd(line.expectedCost)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {po.notes && (
                      <p className="mt-3 text-xs text-[#6e6e73]">
                        <strong>Ghi chú:</strong> {po.notes}
                      </p>
                    )}
                  </div>
                )}
              </article>
            );
          })}
          <div className="overflow-hidden rounded-[22px] bg-white shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
            <PaginationBar
              page={Math.min(page, Math.max(1, Math.ceil(filteredOrders.length / pageSize)))}
              pageSize={pageSize}
              total={filteredOrders.length}
              unitLabel="đơn mua hàng"
              pageSizeOptions={[10, 20]}
              className="border-t-0 bg-white"
              onPageChange={setPage}
              onPageSizeChange={(next) => {
                setPageSize(next);
                setPage(1);
              }}
            />
          </div>
        </div>
      )}

      {/* Create PO Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 backdrop-blur-xs sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-po-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) setCreateOpen(false);
          }}
        >
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-[28px] bg-[#f5f5f7] shadow-[2px_12px_36px_rgba(0,0,0,0.22)]">
            <div className="flex items-center justify-between border-b border-[#e8e8ed] bg-white px-6 py-4">
              <div>
                <h2 id="create-po-title" className="text-xl font-semibold text-[#1d1d1f]">
                  Lập đơn mua hàng mới (Trạng thái Nháp)
                </h2>
                <p className="text-xs text-[#6e6e73]">
                  Sau khi tạo, Quản lý khác sẽ kiểm tra và phê duyệt trước khi kho tiếp nhận hàng.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !submitting && setCreateOpen(false)}
                aria-label="Đóng"
                className="sk-iconcontrol cursor-pointer"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              {bannerError && (
                <div
                  role="alert"
                  className="rounded-2xl bg-[#fdecec] px-4 py-3 text-sm font-medium text-[#c40000]"
                >
                  {bannerError}
                </div>
              )}

              <div className="rounded-[24px] bg-white p-5 shadow-xs space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="po-supplier" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                      Nhà cung cấp (đang hoạt động) <span className="text-[#e30000]">*</span>
                    </label>
                    <select
                      id="po-supplier"
                      value={supplierId}
                      onChange={(e) => setSupplierId(e.target.value)}
                      className={`h-11 w-full rounded-xl border bg-white px-3.5 text-sm text-[#1d1d1f] ${
                        fieldErrors.supplierId ? 'border-[#e30000]' : 'border-[#d2d2d7]'
                      }`}
                    >
                      <option value="">-- Chọn nhà cung cấp --</option>
                      {activeSuppliers.map((s) => (
                        <option key={s._id} value={s._id}>
                          {s.code} — {s.name}
                        </option>
                      ))}
                    </select>
                    {fieldErrors.supplierId && (
                      <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
                        {fieldErrors.supplierId}
                      </p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="po-date" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                      Ngày dự kiến giao hàng
                    </label>
                    <input
                      id="po-date"
                      type="date"
                      value={expectedDeliveryDate}
                      onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                      className="h-11 w-full rounded-xl border border-[#d2d2d7] px-3.5 text-sm text-[#1d1d1f]"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="po-notes" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                    Ghi chú đơn mua
                  </label>
                  <input
                    id="po-notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Ví dụ: Nhập đợt hàng đầu tháng, yêu cầu nguyên seal VN/A..."
                    className="h-11 w-full rounded-xl border border-[#d2d2d7] px-3.5 text-sm text-[#1d1d1f]"
                  />
                </div>
              </div>

              {/* SKU Lines */}
              <div className="rounded-[24px] bg-white p-5 shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-semibold text-[#1d1d1f]">
                    Danh sách dòng SKU đặt mua ({lines.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setLines((prev) => [
                        ...prev,
                        { id: makeLineId(), sku: '', orderedQty: '1', expectedCost: '0' },
                      ])
                    }
                    className="sk-btn sk-btn-secondary px-3.5 py-2 text-xs"
                  >
                    <Plus className="size-3.5" aria-hidden="true" />
                    Thêm dòng SKU
                  </button>
                </div>

                {fieldErrors.lines && (
                  <p role="alert" className="text-xs font-medium text-[#e30000]">
                    {fieldErrors.lines}
                  </p>
                )}

                <div className="space-y-3">
                  {lines.map((line, idx) => {
                    const skuErr = fieldErrors[`lines[${idx}].sku`];
                    const qtyErr = fieldErrors[`lines[${idx}].orderedQty`];
                    const costErr = fieldErrors[`lines[${idx}].expectedCost`];
                    const lineSub = computeLineSubtotal(line.orderedQty, line.expectedCost);

                    return (
                      <div
                        key={line.id}
                        className="rounded-2xl border border-[#e8e8ed] bg-[#fafafc] p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-[#6e6e73]">
                            Dòng #{idx + 1} · Thành tiền: {formatVnd(lineSub)}
                          </span>
                          {lines.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setLines((prev) => prev.filter((item) => item.id !== line.id))
                              }
                              aria-label={`Xóa dòng ${idx + 1}`}
                              className="inline-flex size-8 items-center justify-center rounded-lg bg-white text-[#e30000] hover:bg-[#fdecec] cursor-pointer"
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                          <div className="sm:col-span-6">
                            <label className="mb-1 block text-xs font-medium text-[#424245]">
                              Chọn mã SKU <span className="text-[#e30000]">*</span>
                            </label>
                            {skus.length > 0 ? (
                              <select
                                value={line.sku}
                                onChange={(e) => updateLine(line.id, { sku: e.target.value })}
                                className={`h-11 w-full rounded-xl border bg-white px-3 text-sm text-[#1d1d1f] ${
                                  skuErr ? 'border-[#e30000]' : 'border-[#d2d2d7]'
                                }`}
                              >
                                <option value="">-- Chọn SKU từ danh mục --</option>
                                {skus.map((s) => (
                                  <option key={s.sku} value={s.sku}>
                                    {s.sku} — {s.productName} ({s.color}
                                    {s.storageGb ? ` ${s.storageGb}GB` : ''})
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type="text"
                                value={line.sku}
                                onChange={(e) =>
                                  updateLine(line.id, { sku: e.target.value.toUpperCase() })
                                }
                                placeholder="Nhập mã SKU..."
                                className={`h-11 w-full rounded-xl border bg-white px-3 font-mono text-sm ${
                                  skuErr ? 'border-[#e30000]' : 'border-[#d2d2d7]'
                                }`}
                              />
                            )}
                            {skuErr && (
                              <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
                                {skuErr}
                              </p>
                            )}
                          </div>

                          <div className="sm:col-span-2">
                            <label className="mb-1 block text-xs font-medium text-[#424245]">
                              Số lượng <span className="text-[#e30000]">*</span>
                            </label>
                            <input
                              type="number"
                              min={1}
                              value={line.orderedQty}
                              onChange={(e) => updateLine(line.id, { orderedQty: e.target.value })}
                              className={`h-11 w-full rounded-xl border bg-white px-3 text-sm text-[#1d1d1f] ${
                                qtyErr ? 'border-[#e30000]' : 'border-[#d2d2d7]'
                              }`}
                            />
                            {qtyErr && (
                              <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
                                {qtyErr}
                              </p>
                            )}
                          </div>

                          <div className="sm:col-span-4">
                            <label className="mb-1 block text-xs font-medium text-[#424245]">
                              Giá nhập dự kiến / ĐV (VND) <span className="text-[#e30000]">*</span>
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={line.expectedCost}
                              onChange={(e) =>
                                updateLine(line.id, { expectedCost: e.target.value })
                              }
                              placeholder="22500000"
                              className={`h-11 w-full rounded-xl border bg-white px-3 text-sm text-[#1d1d1f] ${
                                costErr ? 'border-[#e30000]' : 'border-[#d2d2d7]'
                              }`}
                            />
                            {costErr && (
                              <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
                                {costErr}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e8e8ed] bg-white px-6 py-4">
              <div>
                <p className="text-xs text-[#6e6e73]">
                  Tổng số lượng đặt: <strong className="text-[#1d1d1f]">{draftTotals.totalUnits}</strong>
                </p>
                <p className="text-base font-semibold text-[#1d1d1f]">
                  Tổng chi phí dự kiến: {formatVnd(draftTotals.totalCost)}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setCreateOpen(false)}
                  className="sk-btn sk-btn-secondary-neutral"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleCreatePo()}
                  className="sk-btn sk-btn-primary"
                >
                  {submitting ? 'Đang tạo…' : 'Tạo đơn mua (Nháp)'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manager Approve Confirm Modal */}
      <ConfirmActionModal
        open={Boolean(approveTarget)}
        title={`Phê duyệt đơn mua ${approveTarget?.code ?? ''}?`}
        description="Phê duyệt đơn mua cho phép bộ phận Kho tiến hành nhận hàng và quét IMEI theo từng đợt. Thao tác duyệt chưa cộng tồn kho ngay."
        affectedCount={approveTotalUnits}
        affectedUnit="thiết bị / sản phẩm đặt mua"
        affectedAmountVnd={approveTarget?.totalExpectedCost}
        confirmLabel="Xác nhận phê duyệt"
        pending={approving}
        onConfirm={() => void confirmApprovePo()}
        onClose={() => setApproveTarget(null)}
      />
    </div>
  );
}
