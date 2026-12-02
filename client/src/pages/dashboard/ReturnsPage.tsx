import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  ClipboardCheck,
  Plus,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, parseApiError, withIdempotency } from '../../api/client';
import type { OrderDTO, ReturnDTO, ReturnStatus } from '../../contracts/types';
import {
  formatDateTimeVN,
  formatVnd,
  generateIdempotencyKey,
  RETURN_STATUS_LABEL,
} from '../../contracts/format';
import { hasPermission, ROLE_LABELS } from '../../contracts/permissions';
import type { DashboardOutletContext } from '../../layout/DashboardLayout';
import { StatusBadge } from '../../components/store/StatusBadge';
import {
  ConfirmActionModal,
  EmptyState,
  ErrorState,
  PageSkeleton,
  PermissionDeniedState,
} from '../../components/store/FeedbackStates';
import { PaginationBar } from '../../components/store/PaginationBar';

function toBigInt(v: string | undefined): bigint {
  if (!v) return 0n;
  const d = v.replace(/[^\d]/g, '');
  return d ? BigInt(d) : 0n;
}

export function ReturnsPage() {
  const { user } = useOutletContext<DashboardOutletContext>();

  const canCreate = hasPermission(user, 'returns:create');
  const canInspect = canCreate || hasPermission(user, 'warranties:manage');
  const canApprove = hasPermission(user, 'returns:approve');
  const canRefund = hasPermission(user, 'payments:refund');
  const canAccess = canCreate || canInspect || canApprove || canRefund;

  const [returns, setReturns] = useState<ReturnDTO[]>([]);
  const [completedOrders, setCompletedOrders] = useState<OrderDTO[]>([]);
  const [statusFilter, setStatusFilter] = useState<'' | ReturnStatus>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);
  const [hasNext, setHasNext] = useState(false);

  // Create Return Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [returnType, setReturnType] = useState<'refund' | 'exchange'>('refund');
  const [reason, setReason] = useState('');
  const [createErrors, setCreateErrors] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);

  // Inspect Modal
  const [inspectTarget, setInspectTarget] = useState<ReturnDTO | null>(null);
  const [inspectCondition, setInspectCondition] = useState('Máy nguyên vẹn, đủ phụ kiện, không móp méo');
  const [inspectPassed, setInspectPassed] = useState(true);
  const [inspectNotes, setInspectNotes] = useState('');
  const [inspecting, setInspecting] = useState(false);

  // Approve Modal
  const [approveTarget, setApproveTarget] = useState<ReturnDTO | null>(null);
  const [approvedRefundInput, setApprovedRefundInput] = useState('');
  const [approveConfirmOpen, setApproveConfirmOpen] = useState(false);
  const [approving, setApproving] = useState(false);

  // Refund Modal
  const [refundTarget, setRefundTarget] = useState<ReturnDTO | null>(null);
  const [refundOrderDetail, setRefundOrderDetail] = useState<OrderDTO | null>(null);
  const [refundLoadingOrder, setRefundLoadingOrder] = useState(false);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundMethod, setRefundMethod] = useState<'cash' | 'transfer'>('transfer');
  const [refundEvidence, setRefundEvidence] = useState('');
  const [refundIdemKey, setRefundIdemKey] = useState(() => generateIdempotencyKey('refund'));
  const [refundConfirmOpen, setRefundConfirmOpen] = useState(false);
  const [refunding, setRefunding] = useState(false);

  const loadData = useCallback(async () => {
    if (!canAccess) return;
    setLoading(true);
    setError('');
    try {
      const params: Record<string, string | number> = { page, limit: pageSize };
      if (statusFilter) params.status = statusFilter;
      const [retRes, ordRes] = await Promise.allSettled([
        api.get('/returns', { params }),
        canCreate
          ? api.get('/orders', { params: { status: 'completed', limit: 50 } })
          : Promise.resolve({ data: { data: [] } }),
      ]);
      if (retRes.status === 'rejected') throw retRes.reason;
      const list: ReturnDTO[] = Array.isArray(retRes.value.data)
        ? retRes.value.data
        : (retRes.value.data?.data ?? []);
      setReturns(list);
      setTotal(Number(retRes.value.data?.pageInfo?.total ?? list.length));
      setHasNext(Boolean(retRes.value.data?.pageInfo?.hasNext));

      if (ordRes.status === 'fulfilled') {
        const oList: OrderDTO[] = Array.isArray(ordRes.value.data)
          ? ordRes.value.data
          : (ordRes.value.data?.data ?? []);
        setCompletedOrders(oList);
      }
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [canAccess, canCreate, statusFilter, page, pageSize]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectedOrder = useMemo(
    () => completedOrders.find((o) => o._id === selectedOrderId) ?? null,
    [completedOrders, selectedOrderId],
  );

  const orderDeviceOptions = useMemo(() => {
    if (!selectedOrder) return [];
    const opts: Array<{ deviceId: string; imei: string; sku: string; productName: string }> = [];
    for (const item of selectedOrder.items) {
      item.deviceIds?.forEach((dId, idx) => {
        opts.push({
          deviceId: dId,
          imei: item.imeis?.[idx] || dId,
          sku: item.sku,
          productName: item.productName,
        });
      });
    }
    return opts;
  }, [selectedOrder]);

  const handleCreateReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!selectedOrderId) errs.orderId = 'Vui lòng chọn đơn hàng gốc đã hoàn tất.';
    if (!selectedDeviceId) errs.deviceId = 'Vui lòng chọn thiết bị (IMEI) trả lại.';
    if (!reason.trim()) errs.reason = 'Vui lòng nhập lý do đổi/trả hàng.';
    if (Object.keys(errs).length > 0) {
      setCreateErrors(errs);
      return;
    }

    const chosen = orderDeviceOptions.find((d) => d.deviceId === selectedDeviceId);
    setCreating(true);
    setCreateErrors({});
    try {
      const res = await api.post('/returns', {
        orderId: selectedOrderId,
        deviceId: selectedDeviceId,
        imei: chosen?.imei,
        sku: chosen?.sku,
        type: returnType,
        reason: reason.trim(),
      });
      const created: ReturnDTO = res.data?.data ?? res.data;
      toast.success(`Đã lập phiếu trả hàng ${created.code}. Thiết bị được chuyển vào khu Cách ly (quarantined).`);
      setCreateOpen(false);
      setSelectedOrderId('');
      setSelectedDeviceId('');
      setReason('');
      await loadData();
    } catch (err) {
      const parsed = parseApiError(err);
      if (parsed.fieldErrors) setCreateErrors(parsed.fieldErrors);
      toast.error(parsed.message);
    } finally {
      setCreating(false);
    }
  };

  const handleInspectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectTarget || !inspectCondition.trim()) return;
    setInspecting(true);
    try {
      await api.post(`/returns/${inspectTarget._id}/inspect`, {
        condition: inspectCondition.trim(),
        passed: inspectPassed,
        notes: inspectNotes.trim() || undefined,
      });
      toast.success(`Đã ghi nhận kết quả kiểm định cho phiếu ${inspectTarget.code}`);
      setInspectTarget(null);
      setInspectNotes('');
      await loadData();
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setInspecting(false);
    }
  };

  const handleApproveConfirm = async () => {
    if (!approveTarget) return;
    const digits = approvedRefundInput.replace(/[^\d]/g, '') || '0';
    setApproving(true);
    try {
      await api.post(`/returns/${approveTarget._id}/approve`, {
        approvedRefund: digits,
      });
      setApproveConfirmOpen(false);
      setApproveTarget(null);
      toast.success(`Quản lý đã duyệt phiếu trả ${approveTarget.code} (Hạn mức hoàn: ${formatVnd(digits)})`);
      await loadData();
    } catch (err) {
      setApproveConfirmOpen(false);
      toast.error(parseApiError(err).message);
    } finally {
      setApproving(false);
    }
  };

  const openRefundModal = async (ret: ReturnDTO) => {
    setRefundTarget(ret);
    setRefundAmount(ret.approvedRefund || '0');
    setRefundEvidence('');
    setRefundIdemKey(generateIdempotencyKey('refund'));
    setRefundOrderDetail(null);
    setRefundLoadingOrder(true);
    try {
      const res = await api.get(`/orders/${ret.orderId}`);
      setRefundOrderDetail(res.data?.data ?? res.data);
    } catch {
      // Proceed even if order detail fetch fails; server still enforces ceiling
    } finally {
      setRefundLoadingOrder(false);
    }
  };

  const refundableCeiling = useMemo(() => {
    if (!refundOrderDetail?.financial) return null;
    const cap = toBigInt(refundOrderDetail.financial.capturedAmount);
    const ref = toBigInt(refundOrderDetail.financial.refundedAmount);
    const resv = toBigInt(refundOrderDetail.financial.refundReserved);
    const rem = cap - ref - resv;
    return rem > 0n ? rem : 0n;
  }, [refundOrderDetail]);

  const handleRefundConfirm = async () => {
    if (!refundTarget) return;
    const amt = toBigInt(refundAmount);
    if (amt <= 0n) {
      toast.error('Số tiền hoàn phải lớn hơn 0đ.');
      setRefundConfirmOpen(false);
      return;
    }
    if (refundableCeiling !== null && amt > refundableCeiling) {
      toast.error(`Vượt quá hạn mức hoàn còn lại (${formatVnd(refundableCeiling)}).`);
      setRefundConfirmOpen(false);
      return;
    }

    setRefunding(true);
    try {
      await api.post(
        '/refunds',
        {
          returnId: refundTarget._id,
          orderId: refundTarget.orderId,
          amount: amt.toString(),
          method: refundMethod,
          evidenceRef: refundEvidence.trim() || undefined,
        },
        withIdempotency(refundIdemKey),
      );
      setRefundConfirmOpen(false);
      setRefundTarget(null);
      setRefundIdemKey(generateIdempotencyKey('refund'));
      toast.success('Đã khởi tạo yêu cầu hoàn tiền thành công!');
      await loadData();
    } catch (err) {
      setRefundConfirmOpen(false);
      toast.error(parseApiError(err).message);
    } finally {
      setRefunding(false);
    }
  };

  if (!canAccess) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Không có quyền truy cập Đổi trả & Hoàn tiền"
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
            Đổi trả & Hoàn tiền (Returns / Refunds)
          </h1>
          <p className="text-sm text-[#6e6e73]">
            Hàng trả luôn vào khu Cách ly (<code>quarantined</code>), tối đa 1 phiếu mở/thiết bị và giữ trần hoàn <code>refunded + refundReserved &lt;= captured</code>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="sk-btn sk-btn-secondary-neutral min-h-[44px]"
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            Làm mới
          </button>
          {canCreate && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="sk-btn sk-btn-primary min-h-[44px]"
            >
              <Plus className="size-4" aria-hidden="true" />
              Lập phiếu đổi trả
            </button>
          )}
        </div>
      </div>

      {/* Status Filter */}
      <div className="rounded-[24px] bg-white p-4 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] flex flex-wrap gap-2">
        {(['', 'requested', 'inspected', 'approved', 'refund_pending', 'completed', 'rejected'] as const).map(
          (st) => (
            <button
              key={st || 'all'}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium border cursor-pointer ${
                statusFilter === st
                  ? 'bg-[#1d1d1f] text-white border-[#1d1d1f]'
                  : 'bg-[#f5f5f7] text-[#424245] border-transparent hover:bg-[#e8e8ed]'
              }`}
            >
              {st ? RETURN_STATUS_LABEL[st] : 'Tất cả'}
            </button>
          ),
        )}
      </div>

      {/* List */}
      {loading ? (
        <PageSkeleton variant="table" />
      ) : error ? (
        <ErrorState
          title="Không thể tải danh sách đổi trả"
          message={error}
          onRetry={() => void loadData()}
        />
      ) : returns.length === 0 ? (
        <EmptyState
          icon={<RotateCcw className="size-6" aria-hidden="true" />}
          title="Chưa có phiếu đổi trả nào"
          description="Khi khách hàng yêu cầu trả/đổi máy từ đơn đã hoàn tất, lập phiếu tại đây để đưa máy vào khu cách ly kiểm định."
        />
      ) : (
        <div className="space-y-4">
          {returns.map((ret) => (
            <div
              key={ret._id}
              className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-base font-semibold text-[#1d1d1f]">{ret.code}</span>
                    <StatusBadge
                      status={ret.status}
                      domain="return"
                      label={
                        ret.status === 'refund_pending'
                          ? 'Đang đối soát hoàn tiền'
                          : RETURN_STATUS_LABEL[ret.status]
                      }
                    />
                    <span className="rounded-full bg-[#f5f5f7] px-2.5 py-0.5 text-[11px] font-medium text-[#424245]">
                      {ret.type === 'refund' ? 'Trả hàng hoàn tiền' : 'Đổi máy'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#6e6e73]">
                    Đơn gốc:{' '}
                    <Link
                      to={`/dashboard/orders/${ret.orderId}`}
                      className="font-mono font-semibold text-[#0066cc] hover:underline no-underline"
                    >
                      {ret.orderCode || ret.orderId.slice(-8)}
                    </Link>{' '}
                    · SKU: <strong className="font-mono">{ret.sku}</strong> · IMEI:{' '}
                    <Link
                      to={`/dashboard/devices/${ret.deviceId}`}
                      className="font-mono font-semibold text-[#0066cc] hover:underline no-underline"
                    >
                      {ret.imei || ret.deviceId.slice(-8)}
                    </Link>
                  </p>
                </div>

                <div className="text-right">
                  <p className="text-xs text-[#6e6e73]">Số tiền duyệt hoàn</p>
                  <p className="text-base font-semibold text-[#1d1d1f]">
                    {formatVnd(ret.approvedRefund)}
                  </p>
                </div>
              </div>

              <p className="text-xs text-[#424245]">
                <strong>Lý do trả:</strong> {ret.reason}
              </p>

              {ret.inspection && (
                <div className="rounded-xl bg-[#f5f5f7] p-3 text-xs text-[#424245] flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>Kiểm định kho/KT:</strong> {ret.inspection.condition}
                    {ret.inspection.notes ? ` (${ret.inspection.notes})` : ''}
                  </span>
                  <StatusBadge
                    tone={ret.inspection.passed ? 'success' : 'danger'}
                    label={ret.inspection.passed ? 'Đạt điều kiện trả' : 'Không đạt'}
                  />
                </div>
              )}

              {ret.status === 'refund_pending' && (
                <div className="rounded-xl bg-[#fff4eb] px-3.5 py-2.5 text-xs text-[#b64400] flex items-center gap-2">
                  <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                  <span>
                    <strong>Đang đối soát hoàn tiền:</strong> Hạn mức đã được giữ trong <code>refundReserved</code>, đang chờ xác nhận kết quả từ cổng/ngân hàng. Không gửi trùng yêu cầu hoàn.
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#e8e8ed]">
                <span className="text-[11px] text-[#6e6e73]">Tạo lúc {formatDateTimeVN(ret.createdAt)}</span>
                <div className="flex flex-wrap gap-2">
                  {ret.status === 'requested' && canInspect && (
                    <button
                      type="button"
                      onClick={() => setInspectTarget(ret)}
                      className="sk-btn sk-btn-secondary py-1.5 px-3 text-xs"
                    >
                      <ClipboardCheck className="size-3.5" aria-hidden="true" />
                      Kiểm định máy trả
                    </button>
                  )}
                  {ret.status === 'inspected' && canApprove && (
                    <button
                      type="button"
                      onClick={() => {
                        setApproveTarget(ret);
                        setApprovedRefundInput(ret.approvedRefund || '0');
                      }}
                      className="sk-btn sk-btn-primary py-1.5 px-3 text-xs"
                    >
                      <CheckCircle2 className="size-3.5" aria-hidden="true" />
                      Quản lý duyệt hoàn
                    </button>
                  )}
                  {ret.status === 'approved' && canRefund && (
                    <button
                      type="button"
                      onClick={() => void openRefundModal(ret)}
                      className="sk-btn sk-btn-primary py-1.5 px-3 text-xs"
                    >
                      <Banknote className="size-3.5" aria-hidden="true" />
                      Thực hiện hoàn tiền
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
          <div className="overflow-hidden rounded-[22px] bg-white shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
            <PaginationBar
              page={page}
              pageSize={pageSize}
              total={total}
              hasNext={hasNext}
              unitLabel="phiếu đổi trả"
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

      {/* CREATE RETURN MODAL */}
      {createOpen && (
        <div
          className="fixed inset-0 z-[9990] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ret-create-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !creating) setCreateOpen(false);
          }}
        >
          <div className="w-full max-w-xl rounded-[28px] bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="ret-create-title" className="text-xl font-semibold text-[#1d1d1f]">
                Lập phiếu Đổi trả (Nhận máy vào Khu cách ly)
              </h2>
              <button
                type="button"
                aria-label="Đóng hộp thoại"
                onClick={() => setCreateOpen(false)}
                className="sk-iconcontrol cursor-pointer"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleCreateReturn} className="space-y-4">
              <div>
                <label htmlFor="ret-order" className="block text-xs font-medium text-[#424245] mb-1">
                  Đơn hàng gốc (đã hoàn tất) *
                </label>
                <select
                  id="ret-order"
                  value={selectedOrderId}
                  onChange={(e) => {
                    setSelectedOrderId(e.target.value);
                    setSelectedDeviceId('');
                  }}
                  aria-invalid={Boolean(createErrors.orderId)}
                  className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                >
                  <option value="">-- Chọn đơn hàng hoàn tất --</option>
                  {completedOrders.map((o) => (
                    <option key={o._id} value={o._id}>
                      {o.code} — {o.customerName} ({formatVnd(o.total)})
                    </option>
                  ))}
                </select>
                {createErrors.orderId && (
                  <p className="mt-1 text-xs text-[#e30000]">{createErrors.orderId}</p>
                )}
              </div>

              <div>
                <label htmlFor="ret-device" className="block text-xs font-medium text-[#424245] mb-1">
                  Thiết bị (IMEI) trong đơn *
                </label>
                <select
                  id="ret-device"
                  value={selectedDeviceId}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  disabled={!selectedOrder}
                  aria-invalid={Boolean(createErrors.deviceId)}
                  className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                >
                  <option value="">-- Chọn IMEI thiết bị trả --</option>
                  {orderDeviceOptions.map((opt) => (
                    <option key={opt.deviceId} value={opt.deviceId}>
                      IMEI: {opt.imei} — {opt.productName} ({opt.sku})
                    </option>
                  ))}
                </select>
                {createErrors.deviceId && (
                  <p className="mt-1 text-xs text-[#e30000]">{createErrors.deviceId}</p>
                )}
              </div>

              <div>
                <label htmlFor="ret-type" className="block text-xs font-medium text-[#424245] mb-1">
                  Hình thức xử lý
                </label>
                <select
                  id="ret-type"
                  value={returnType}
                  onChange={(e) => setReturnType(e.target.value as 'refund' | 'exchange')}
                  className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                >
                  <option value="refund">Trả hàng hoàn tiền</option>
                  <option value="exchange">Đổi sản phẩm khác</option>
                </select>
              </div>

              <div>
                <label htmlFor="ret-reason" className="block text-xs font-medium text-[#424245] mb-1">
                  Lý do đổi / trả *
                </label>
                <textarea
                  id="ret-reason"
                  rows={3}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  aria-invalid={Boolean(createErrors.reason)}
                  placeholder="VD: Lỗi phần cứng trong 7 ngày đầu, khách yêu cầu trả máy hoàn tiền..."
                  className="w-full rounded-xl border border-[#d2d2d7] p-3 text-sm"
                />
                {createErrors.reason && (
                  <p className="mt-1 text-xs text-[#e30000]">{createErrors.reason}</p>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#e8e8ed]">
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => setCreateOpen(false)}
                  className="sk-btn sk-btn-secondary-neutral min-h-[44px]"
                >
                  Hủy
                </button>
                <button type="submit" disabled={creating} className="sk-btn sk-btn-primary min-h-[44px]">
                  {creating ? 'Đang tạo...' : 'Nhận máy vào Khu cách ly'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* INSPECT MODAL */}
      {inspectTarget && (
        <div
          className="fixed inset-0 z-[9980] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ret-insp-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !inspecting) setInspectTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-[28px] bg-white p-6 shadow-xl space-y-4">
            <h2 id="ret-insp-title" className="text-lg font-semibold text-[#1d1d1f]">
              Kiểm định hàng trả ({inspectTarget.code})
            </h2>
            <form onSubmit={handleInspectSubmit} className="space-y-3">
              <div>
                <label htmlFor="ret-cond" className="block text-xs font-medium text-[#424245] mb-1">
                  Tình trạng thực tế máy trả
                </label>
                <input
                  id="ret-cond"
                  type="text"
                  value={inspectCondition}
                  onChange={(e) => setInspectCondition(e.target.value)}
                  required
                  className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1d1d1f] cursor-pointer">
                <input
                  type="checkbox"
                  checked={inspectPassed}
                  onChange={(e) => setInspectPassed(e.target.checked)}
                />
                Đạt điều kiện chính sách đổi trả cửa hàng
              </label>
              <div>
                <label htmlFor="ret-inotes" className="block text-xs font-medium text-[#424245] mb-1">
                  Ghi chú kỹ thuật
                </label>
                <textarea
                  id="ret-inotes"
                  rows={2}
                  value={inspectNotes}
                  onChange={(e) => setInspectNotes(e.target.value)}
                  className="w-full rounded-xl border border-[#d2d2d7] p-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setInspectTarget(null)}
                  className="sk-btn sk-btn-secondary-neutral"
                >
                  Hủy
                </button>
                <button type="submit" disabled={inspecting} className="sk-btn sk-btn-primary">
                  {inspecting ? 'Đang lưu...' : 'Lưu kết quả kiểm định'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* APPROVE MODAL */}
      {approveTarget && (
        <div
          className="fixed inset-0 z-[9980] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ret-app-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !approving) setApproveTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-[28px] bg-white p-6 shadow-xl space-y-4">
            <h2 id="ret-app-title" className="text-lg font-semibold text-[#1d1d1f]">
              Quản lý duyệt hoàn tiền ({approveTarget.code})
            </h2>
            {approveTarget.createdBy === user._id && (
              <div className="rounded-xl bg-[#fdecec] p-3 text-xs text-[#c40000]">
                Cảnh báo Maker-Checker: Người lập phiếu trả không được tự duyệt phiếu của chính mình.
              </div>
            )}
            <div>
              <label htmlFor="ret-app-amt" className="block text-xs font-medium text-[#424245] mb-1">
                Số tiền phê duyệt hoàn (VND)
              </label>
              <input
                id="ret-app-amt"
                type="number"
                min={0}
                value={approvedRefundInput}
                onChange={(e) => setApprovedRefundInput(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm font-semibold"
              />
              <p className="mt-1 text-xs text-[#6e6e73]">Hiển thị: {formatVnd(approvedRefundInput)}</p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setApproveTarget(null)}
                className="sk-btn sk-btn-secondary-neutral"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => setApproveConfirmOpen(true)}
                className="sk-btn sk-btn-primary"
              >
                Tiếp tục duyệt
              </button>
            </div>
          </div>
        </div>
      )}

      {/* INITIATE REFUND MODAL */}
      {refundTarget && (
        <div
          className="fixed inset-0 z-[9980] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ret-ref-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !refunding) setRefundTarget(null);
          }}
        >
          <div className="w-full max-w-lg rounded-[28px] bg-white p-6 shadow-xl space-y-4">
            <h2 id="ret-ref-title" className="text-lg font-semibold text-[#1d1d1f]">
              Thực hiện hoàn tiền ({refundTarget.code})
            </h2>

            {refundLoadingOrder ? (
              <p className="text-xs text-[#6e6e73]">Đang tải hạn mức hoàn từ đơn gốc...</p>
            ) : refundOrderDetail ? (
              <div className="rounded-2xl bg-[#f5f5f7] p-4 text-xs space-y-1.5">
                <p className="font-semibold text-[#1d1d1f]">
                  Kiểm soát trần hoàn (Refund Ceiling) — Đơn {refundOrderDetail.code}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <span>Đã thu (captured): <strong>{formatVnd(refundOrderDetail.financial.capturedAmount)}</strong></span>
                  <span>Đã hoàn (refunded): <strong>{formatVnd(refundOrderDetail.financial.refundedAmount)}</strong></span>
                  <span>Đang giữ (reserved): <strong>{formatVnd(refundOrderDetail.financial.refundReserved)}</strong></span>
                  <span className="text-[#008009]">
                    Trần còn lại: <strong>{formatVnd(refundableCeiling ?? 0n)}</strong>
                  </span>
                </div>
              </div>
            ) : null}

            <div className="space-y-3">
              <div>
                <label htmlFor="ref-amt" className="block text-xs font-medium text-[#424245] mb-1">
                  Số tiền hoàn (VND)
                </label>
                <input
                  id="ref-amt"
                  type="number"
                  min={1}
                  value={refundAmount}
                  onChange={(e) => {
                    setRefundAmount(e.target.value);
                    setRefundIdemKey(generateIdempotencyKey('refund'));
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm font-semibold"
                />
                <p className="mt-1 text-xs text-[#6e6e73]">
                  Khóa chống trùng: <code>{refundIdemKey.slice(-8)}</code>
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ref-method" className="block text-xs font-medium text-[#424245] mb-1">
                    Phương thức hoàn
                  </label>
                  <select
                    id="ref-method"
                    value={refundMethod}
                    onChange={(e) => setRefundMethod(e.target.value as 'cash' | 'transfer')}
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                  >
                    <option value="transfer">Chuyển khoản hoàn</option>
                    <option value="cash">Tiền mặt tại quầy</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="ref-ev" className="block text-xs font-medium text-[#424245] mb-1">
                    Mã chứng từ / giao dịch hoàn
                  </label>
                  <input
                    id="ref-ev"
                    type="text"
                    value={refundEvidence}
                    onChange={(e) => setRefundEvidence(e.target.value)}
                    placeholder="VD: REF26336001"
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="sk-btn sk-btn-secondary-neutral"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => setRefundConfirmOpen(true)}
                className="sk-btn sk-btn-primary"
              >
                Khởi tạo hoàn tiền
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmActionModal
        open={approveConfirmOpen}
        title="Xác nhận duyệt phiếu đổi trả"
        description={`Phê duyệt phiếu ${approveTarget?.code} với hạn mức hoàn ${formatVnd(approvedRefundInput)}.`}
        affectedCount={1}
        affectedUnit="phiếu trả"
        affectedAmountVnd={approvedRefundInput}
        pending={approving}
        onConfirm={() => void handleApproveConfirm()}
        onClose={() => setApproveConfirmOpen(false)}
      />

      <ConfirmActionModal
        open={refundConfirmOpen}
        title="Xác nhận gửi lệnh hoàn tiền"
        description={`Giữ hạn mức hoàn cho đơn gốc và thực hiện hoàn tiền cho phiếu ${refundTarget?.code}. Nếu timeout, phiếu sẽ ở trạng thái "Đang đối soát hoàn tiền".`}
        affectedCount={1}
        affectedUnit="giao dịch hoàn"
        affectedAmountVnd={refundAmount}
        pending={refunding}
        onConfirm={() => void handleRefundConfirm()}
        onClose={() => setRefundConfirmOpen(false)}
      />
    </div>
  );
}

export default ReturnsPage;
