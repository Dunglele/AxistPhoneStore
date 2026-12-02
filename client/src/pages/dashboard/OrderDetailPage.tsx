import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Banknote,
  Clock,
  FileText,
  PackageCheck,
  RefreshCw,
  ShieldAlert,
  Truck,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, parseApiError, withIdempotency } from '../../api/client';
import type { OrderDTO, PaymentDTO, PaymentMethod } from '../../contracts/types';
import {
  formatDateTimeVN,
  formatVnd,
  generateIdempotencyKey,
} from '../../contracts/format';
import { hasPermission, ROLE_LABELS } from '../../contracts/permissions';
import type { DashboardOutletContext } from '../../layout/DashboardLayout';
import { StatusBadge } from '../../components/store/StatusBadge';
import {
  ConfirmActionModal,
  ErrorState,
  PageSkeleton,
  PermissionDeniedState,
} from '../../components/store/FeedbackStates';

function toBigInt(val: string | undefined): bigint {
  if (!val) return 0n;
  const clean = val.replace(/[^\d]/g, '');
  return clean ? BigInt(clean) : 0n;
}

function formatCountdown(iso?: string): string {
  if (!iso) return '—';
  const diff = new Date(iso).getTime() - Date.now();
  if (Number.isNaN(diff)) return '—';
  if (diff <= 0) return 'Đã hết hạn giữ chỗ';
  const mins = Math.floor(diff / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  return `Còn ${mins} phút ${secs < 10 ? '0' : ''}${secs} giây`;
}

export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useOutletContext<DashboardOutletContext>();

  const canRead = hasPermission(user, 'orders:read') || hasPermission(user, 'payments:capture');
  const canCapture = hasPermission(user, 'payments:capture');
  const canHandover =
    hasPermission(user, 'pos:sell') ||
    user.roles.includes('warehouse') ||
    user.roles.includes('admin');
  const canCancel = hasPermission(user, 'orders:cancel');
  const canViewCost = hasPermission(user, 'reports:cost');

  const [order, setOrder] = useState<OrderDTO | null>(null);
  const [payments, setPayments] = useState<PaymentDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [nowTick, setNowTick] = useState(0);

  // Capture Payment form state
  const [captureAmount, setCaptureAmount] = useState('');
  const [captureMethod, setCaptureMethod] = useState<PaymentMethod>('cash');
  const [evidenceRef, setEvidenceRef] = useState('');
  const [captureFieldErrors, setCaptureFieldErrors] = useState<Record<string, string>>({});
  const [captureConfirmOpen, setCaptureConfirmOpen] = useState(false);
  const [capturePending, setCapturePending] = useState(false);
  const [captureIdemKey, setCaptureIdemKey] = useState(() => generateIdempotencyKey('capture'));

  // Handover state
  const [handoverConfirmOpen, setHandoverConfirmOpen] = useState(false);
  const [handoverPending, setHandoverPending] = useState(false);
  const [handoverIdemKey, setHandoverIdemKey] = useState(() => generateIdempotencyKey('handover'));

  // Cancel state
  const [cancelReason, setCancelReason] = useState('');
  const [cancelFieldError, setCancelFieldError] = useState('');
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [cancelPending, setCancelPending] = useState(false);
  const [cancelIdemKey, setCancelIdemKey] = useState(() => generateIdempotencyKey('cancel'));

  const loadOrder = useCallback(async () => {
    if (!id || !canRead) return;
    setLoading(true);
    setError('');
    try {
      const [orderRes, payRes] = await Promise.allSettled([
        api.get(`/orders/${encodeURIComponent(id)}`),
        api.get('/payments', { params: { orderId: id, limit: 50 } }),
      ]);

      if (orderRes.status === 'rejected') {
        throw orderRes.reason;
      }
      const ord: OrderDTO = orderRes.value.data?.data ?? orderRes.value.data;
      setOrder(ord);

      const rem = toBigInt(ord.total) - toBigInt(ord.financial?.capturedAmount);
      setCaptureAmount((rem > 0n ? rem : 0n).toString());
      setCaptureMethod(ord.paymentMethod === 'cod' ? 'cash' : ord.paymentMethod);

      if (payRes.status === 'fulfilled') {
        const list = Array.isArray(payRes.value.data)
          ? payRes.value.data
          : (payRes.value.data?.data ?? []);
        setPayments(list);
      }
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [id, canRead]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  // Live reservation countdown when pending_payment
  useEffect(() => {
    if (order?.status !== 'pending_payment' || !order.reservationExpiresAt) return;
    const timer = window.setInterval(() => setNowTick((t) => t + 1), 1000);
    return () => window.clearInterval(timer);
  }, [order?.status, order?.reservationExpiresAt]);

  const remainingDue = useMemo(() => {
    if (!order) return 0n;
    const diff = toBigInt(order.total) - toBigInt(order.financial?.capturedAmount);
    return diff > 0n ? diff : 0n;
  }, [order]);

  const totalUnits = useMemo(
    () => (order?.items ?? []).reduce((s, item) => s + item.quantity, 0),
    [order],
  );

  const canCaptureNow =
    Boolean(order) &&
    canCapture &&
    remainingDue > 0n &&
    (order?.status === 'pending_payment' || order?.status === 'confirmed_cod');

  const canHandoverNow =
    Boolean(order) && canHandover && order?.status === 'paid';

  const cancelBlockedReason = useMemo(() => {
    if (!order) return '';
    if (order.status === 'cancelled') return 'Đơn hàng đã bị hủy trước đó.';
    if (order.status === 'shipped' || order.status === 'delivered_pending_settlement') {
      return 'Không thể hủy đơn đã xuất vận chuyển. Vui lòng xử lý hoàn kho qua phân hệ Vận chuyển.';
    }
    if (order.status === 'completed' || order.status === 'returning') {
      return 'Đơn hàng đã hoàn tất. Vui lòng lập phiếu Đổi trả & Hoàn tiền tại phân hệ Đổi trả.';
    }
    return '';
  }, [order]);

  const validateCapture = (): boolean => {
    const errs: Record<string, string> = {};
    const amt = toBigInt(captureAmount);
    if (amt <= 0n) errs.amount = 'Số tiền thu phải lớn hơn 0đ.';
    if (amt > remainingDue) errs.amount = `Không được vượt quá số tiền còn phải thu (${formatVnd(remainingDue)}).`;
    if (captureMethod === 'transfer' && !evidenceRef.trim()) {
      errs.evidenceRef = 'Bắt buộc nhập mã tham chiếu sao kê ngân hàng đã đối soát.';
    }
    setCaptureFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleConfirmCapture = async () => {
    if (!order || !validateCapture()) {
      setCaptureConfirmOpen(false);
      return;
    }
    setCapturePending(true);
    try {
      await api.post(
        '/payments/capture',
        {
          orderId: order._id,
          amount: toBigInt(captureAmount).toString(),
          method: captureMethod,
          evidenceRef: evidenceRef.trim() || 'COUNTER_CASH_RECEIPT',
        },
        withIdempotency(captureIdemKey),
      );
      setCaptureConfirmOpen(false);
      setCaptureIdemKey(generateIdempotencyKey('capture'));
      setEvidenceRef('');
      toast.success('Đã xác nhận thu tiền thành công!');
      await loadOrder();
    } catch (err) {
      setCaptureConfirmOpen(false);
      const parsed = parseApiError(err);
      if (parsed.fieldErrors) setCaptureFieldErrors(parsed.fieldErrors);
      toast.error(parsed.message);
    } finally {
      setCapturePending(false);
    }
  };

  const handleConfirmHandover = async () => {
    if (!order) return;
    setHandoverPending(true);
    try {
      await api.post(`/orders/${order._id}/handover`, {}, withIdempotency(handoverIdemKey));
      setHandoverConfirmOpen(false);
      setHandoverIdemKey(generateIdempotencyKey('handover'));
      toast.success('Đã bàn giao thiết bị & ghi nhận trạng thái hoàn tất (sold)!');
      await loadOrder();
    } catch (err) {
      setHandoverConfirmOpen(false);
      toast.error(parseApiError(err).message);
    } finally {
      setHandoverPending(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!order) return;
    if (!cancelReason.trim()) {
      setCancelFieldError('Vui lòng nhập lý do hủy đơn hàng.');
      setCancelConfirmOpen(false);
      return;
    }
    setCancelPending(true);
    try {
      await api.post(
        `/orders/${order._id}/cancel`,
        { reason: cancelReason.trim() },
        withIdempotency(cancelIdemKey),
      );
      setCancelConfirmOpen(false);
      setCancelIdemKey(generateIdempotencyKey('cancel'));
      setCancelReason('');
      toast.success('Đã hủy đơn hàng và giải phóng thiết bị giữ chỗ về tồn khả dụng.');
      await loadOrder();
    } catch (err) {
      setCancelConfirmOpen(false);
      const parsed = parseApiError(err);
      if (parsed.fieldErrors?.reason) setCancelFieldError(parsed.fieldErrors.reason);
      toast.error(parsed.message);
    } finally {
      setCancelPending(false);
    }
  };

  if (!canRead) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Không có quyền xem chi tiết đơn hàng"
          roleLabel={ROLE_LABELS[user.role] ?? user.role}
        />
      </div>
    );
  }

  if (loading) {
    return (
      <div className="px-4 lg:px-6">
        <PageSkeleton variant="table" />
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="px-4 lg:px-6">
        <ErrorState
          title="Không thể tải chi tiết đơn hàng"
          message={error || 'Không tìm thấy đơn hàng yêu cầu.'}
          onRetry={() => void loadOrder()}
          secondaryAction={
            <Link to="/dashboard/orders" className="sk-btn sk-btn-secondary-neutral">
              Quay lại danh sách đơn
            </Link>
          }
        />
      </div>
    );
  }

  const countdownText = nowTick >= 0 ? formatCountdown(order.reservationExpiresAt) : '—';

  return (
    <div className="px-4 lg:px-6 space-y-6">
      {/* Breadcrumb & Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            to="/dashboard/orders"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0066cc] no-underline hover:underline mb-1"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            Danh sách đơn hàng
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[28px] font-semibold tracking-tight text-[#1d1d1f] font-mono">
              {order.code}
            </h1>
            <StatusBadge status={order.status} domain="order" />
            <span className="rounded-full bg-white px-3 py-1 text-xs font-medium text-[#424245] border border-[#d2d2d7]">
              {order.channel === 'store' ? 'Bán tại quầy (POS)' : 'Đơn hàng Online'}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#6e6e73]">
            Tạo lúc {formatDateTimeVN(order.createdAt)} · Cập nhật {formatDateTimeVN(order.updatedAt)} · Chi nhánh {order.branchId}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadOrder()}
          className="sk-btn sk-btn-secondary-neutral min-h-[44px]"
        >
          <RefreshCw className="size-4" aria-hidden="true" />
          Làm mới
        </button>
      </div>

      {/* THREE CLEARLY SEPARATED STATUS CARDS */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Card 1: Order Status & Customer */}
        <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
              1. Trạng thái đơn hàng
            </span>
            <FileText className="size-4 text-[#0071e3]" aria-hidden="true" />
          </div>
          <div>
            <StatusBadge status={order.status} domain="order" />
          </div>
          <dl className="space-y-1.5 text-xs border-t border-[#e8e8ed] pt-3">
            <div className="flex justify-between gap-2">
              <dt className="text-[#6e6e73]">Khách hàng</dt>
              <dd className="font-semibold text-[#1d1d1f] text-right">{order.customerName}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#6e6e73]">Số điện thoại</dt>
              <dd className="font-medium text-[#1d1d1f]">{order.customerPhone || '—'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#6e6e73]">Ghi chú</dt>
              <dd className="text-[#424245] text-right">{order.notes || 'Không có'}</dd>
            </div>
          </dl>
        </div>

        {/* Card 2: Financial Status (Separated from Order Status) */}
        <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
              2. Trạng thái tiền (Tài chính)
            </span>
            <Banknote className="size-4 text-[#008009]" aria-hidden="true" />
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-2xl font-semibold text-[#1d1d1f]">{formatVnd(order.total)}</span>
            <StatusBadge
              tone={remainingDue === 0n ? 'success' : 'warning'}
              label={remainingDue === 0n ? 'Đã thu đủ' : `Còn thiếu ${formatVnd(remainingDue)}`}
            />
          </div>
          <dl className="space-y-1.5 text-xs border-t border-[#e8e8ed] pt-3">
            <div className="flex justify-between">
              <dt className="text-[#6e6e73]">Đã xác nhận thu (captured)</dt>
              <dd className="font-semibold text-[#008009]">
                {formatVnd(order.financial?.capturedAmount ?? '0')}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[#6e6e73]">Đã hoàn tiền (refunded)</dt>
              <dd className="font-semibold text-[#e30000]">
                {formatVnd(order.financial?.refundedAmount ?? '0')}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[#6e6e73]">Đang giữ hạn mức hoàn (reserved)</dt>
              <dd className="font-semibold text-[#b64400]">
                {formatVnd(order.financial?.refundReserved ?? '0')}
              </dd>
            </div>
          </dl>
        </div>

        {/* Card 3: Handover / Shipping & Reservation Expiry */}
        <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
              3. Bàn giao / Giao hàng & Giữ chỗ
            </span>
            <Truck className="size-4 text-[#5c2d91]" aria-hidden="true" />
          </div>
          <div className="flex items-center gap-2 text-sm font-semibold text-[#1d1d1f]">
            <Clock className="size-4 text-[#b64400]" aria-hidden="true" />
            <span>
              {order.status === 'pending_payment'
                ? countdownText
                : order.fulfilledAt
                  ? `Đã bàn giao: ${formatDateTimeVN(order.fulfilledAt)}`
                  : order.status === 'shipped'
                    ? 'Đang giao qua đơn vị vận chuyển'
                    : order.status === 'paid'
                      ? 'Đã thu tiền — chờ bàn giao máy'
                      : 'Không còn giữ chỗ'}
            </span>
          </div>
          <dl className="space-y-1.5 text-xs border-t border-[#e8e8ed] pt-3">
            <div className="flex justify-between gap-2">
              <dt className="text-[#6e6e73]">Hạn giữ máy</dt>
              <dd className="font-medium text-[#1d1d1f]">
                {formatDateTimeVN(order.reservationExpiresAt)}
              </dd>
            </div>
            {order.shippingAddress ? (
              <div>
                <dt className="text-[#6e6e73]">Địa chỉ giao hàng</dt>
                <dd className="mt-0.5 font-medium text-[#1d1d1f]">
                  {order.shippingAddress.recipient} ({order.shippingAddress.phone}) —{' '}
                  {order.shippingAddress.address}
                </dd>
              </div>
            ) : (
              <div className="flex justify-between gap-2">
                <dt className="text-[#6e6e73]">Hình thức nhận</dt>
                <dd className="font-medium text-[#1d1d1f]">Nhận trực tiếp tại chi nhánh CN01</dd>
              </div>
            )}
          </dl>
        </div>
      </div>

      {/* IMMUTABLE ITEM SNAPSHOTS */}
      <div className="rounded-[24px] bg-white shadow-[2px_4px_12px_rgba(0,0,0,0.06)] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#e8e8ed] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#1d1d1f]">
              Snapshot dòng sản phẩm (bất biến theo thời điểm lập đơn)
            </h2>
            <p className="text-xs text-[#6e6e73]">
              Tên, giá, giảm giá và thời hạn bảo hành được đóng băng ngay khi tạo đơn.
            </p>
          </div>
          <span className="text-xs font-medium text-[#6e6e73]">{totalUnits} sản phẩm</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#e8e8ed] bg-[#fafafc] text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
                <th className="px-6 py-3">Sản phẩm & SKU</th>
                <th className="px-4 py-3">IMEI / Thiết bị</th>
                <th className="px-4 py-3 text-right">SL</th>
                <th className="px-4 py-3 text-right">Đơn giá</th>
                <th className="px-4 py-3 text-right">Giảm giá</th>
                <th className="px-4 py-3 text-right">Thành tiền</th>
                <th className="px-4 py-3">Bảo hành</th>
                {canViewCost && <th className="px-6 py-3 text-right">Giá vốn máy</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e8e8ed] text-sm">
              {order.items.map((item, idx) => (
                <tr key={`${item.sku}-${idx}`}>
                  <td className="px-6 py-3.5">
                    <p className="font-semibold text-[#1d1d1f]">{item.productName}</p>
                    <p className="text-xs font-mono text-[#6e6e73]">{item.sku}</p>
                  </td>
                  <td className="px-4 py-3.5">
                    {item.deviceIds && item.deviceIds.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {item.deviceIds.map((devId, dIdx) => (
                          <Link
                            key={devId}
                            to={`/dashboard/devices/${devId}`}
                            className="inline-flex rounded-lg bg-[#f5f5f7] px-2 py-0.5 text-xs font-mono text-[#0066cc] hover:bg-[#e8f2fc] no-underline"
                          >
                            {item.imeis?.[dIdx] || devId.slice(-8)}
                          </Link>
                        ))}
                      </div>
                    ) : (
                      <span className="text-xs text-[#6e6e73]">Hàng số lượng (bulk)</span>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-right font-medium">{item.quantity}</td>
                  <td className="px-4 py-3.5 text-right">{formatVnd(item.unitPrice)}</td>
                  <td className="px-4 py-3.5 text-right text-[#b64400]">
                    {toBigInt(item.discount) > 0n ? `-${formatVnd(item.discount)}` : '0đ'}
                  </td>
                  <td className="px-4 py-3.5 text-right font-semibold text-[#1d1d1f]">
                    {formatVnd(item.finalPrice)}
                  </td>
                  <td className="px-4 py-3.5 text-xs text-[#424245]">
                    {item.warrantyMonths} tháng
                  </td>
                  {canViewCost && (
                    <td className="px-6 py-3.5 text-right text-xs font-mono text-[#424245]">
                      {item.unitCosts && item.unitCosts.length > 0
                        ? item.unitCosts.map((c) => formatVnd(c)).join(', ')
                        : '—'}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Totals Footer */}
        <div className="border-t border-[#e8e8ed] bg-[#fafafc] px-6 py-4 flex flex-col items-end gap-1 text-sm">
          <div className="flex w-full max-w-xs justify-between text-[#6e6e73]">
            <span>Tạm tính</span>
            <span>{formatVnd(order.subtotal)}</span>
          </div>
          <div className="flex w-full max-w-xs justify-between text-[#b64400]">
            <span>Tổng giảm giá</span>
            <span>-{formatVnd(order.discountTotal)}</span>
          </div>
          <div className="flex w-full max-w-xs justify-between text-[#6e6e73]">
            <span>Phí giao hàng</span>
            <span>{formatVnd(order.deliveryFee)}</span>
          </div>
          <div className="flex w-full max-w-xs justify-between border-t border-[#d2d2d7] pt-2 text-base font-semibold text-[#1d1d1f]">
            <span>Tổng thanh toán</span>
            <span>{formatVnd(order.total)}</span>
          </div>
        </div>
      </div>

      {/* ACTION CONTROLS (PERMISSION + STATUS GATED) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Action 1: Capture Payment */}
        <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4">
          <div className="flex items-center gap-2">
            <Banknote className="size-5 text-[#008009]" aria-hidden="true" />
            <h3 className="text-base font-semibold text-[#1d1d1f]">Xác nhận thu tiền</h3>
          </div>

          {!canCapture ? (
            <p className="text-xs text-[#6e6e73]">
              Yêu cầu quyền <strong>Thu ngân (payments:capture)</strong> để xác nhận tiền vào hệ thống.
            </p>
          ) : !canCaptureNow ? (
            <p className="text-xs text-[#6e6e73]">
              {remainingDue === 0n
                ? 'Đơn hàng đã thu đủ tiền.'
                : 'Trạng thái đơn hiện tại không cho phép thu tiền trực tiếp.'}
            </p>
          ) : (
            <div className="space-y-3">
              <div>
                <label htmlFor="cap-amount" className="block text-xs font-medium text-[#424245] mb-1">
                  Số tiền thu (VND)
                </label>
                <input
                  id="cap-amount"
                  type="number"
                  min={1}
                  value={captureAmount}
                  onChange={(e) => {
                    setCaptureAmount(e.target.value);
                    setCaptureIdemKey(generateIdempotencyKey('capture'));
                  }}
                  aria-invalid={Boolean(captureFieldErrors.amount)}
                  className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                />
                {captureFieldErrors.amount && (
                  <p className="mt-1 text-xs text-[#e30000]">{captureFieldErrors.amount}</p>
                )}
              </div>

              <div>
                <label htmlFor="cap-method" className="block text-xs font-medium text-[#424245] mb-1">
                  Phương thức thu
                </label>
                <select
                  id="cap-method"
                  value={captureMethod}
                  onChange={(e) => setCaptureMethod(e.target.value as PaymentMethod)}
                  className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                >
                  <option value="cash">Tiền mặt tại quầy</option>
                  <option value="transfer">Chuyển khoản ngân hàng</option>
                  <option value="card">Quẹt thẻ POS</option>
                </select>
              </div>

              {captureMethod === 'transfer' && (
                <div className="space-y-2">
                  <div className="rounded-xl bg-[#fff4eb] border border-[#f56300]/30 p-3 text-xs text-[#b64400] flex items-start gap-2">
                    <AlertTriangle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      <strong>Không dùng ảnh chụp màn hình chưa đối soát.</strong> Chỉ xác nhận sau khi kiểm tra biến động số dư hoặc mã sao kê ngân hàng.
                    </span>
                  </div>
                  <label htmlFor="cap-evidence" className="block text-xs font-medium text-[#424245]">
                    Mã tham chiếu sao kê / đối soát *
                  </label>
                  <input
                    id="cap-evidence"
                    type="text"
                    value={evidenceRef}
                    onChange={(e) => setEvidenceRef(e.target.value)}
                    placeholder="VD: FT263361928374"
                    aria-invalid={Boolean(captureFieldErrors.evidenceRef)}
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm font-mono"
                  />
                  {captureFieldErrors.evidenceRef && (
                    <p className="text-xs text-[#e30000]">{captureFieldErrors.evidenceRef}</p>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  if (validateCapture()) setCaptureConfirmOpen(true);
                }}
                className="sk-btn sk-btn-primary w-full min-h-[44px]"
              >
                Xác nhận thu tiền
              </button>
            </div>
          )}
        </div>

        {/* Action 2: Handover */}
        <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4">
          <div className="flex items-center gap-2">
            <PackageCheck className="size-5 text-[#0071e3]" aria-hidden="true" />
            <h3 className="text-base font-semibold text-[#1d1d1f]">Bàn giao thiết bị</h3>
          </div>
          <p className="text-xs text-[#424245] leading-relaxed">
            Chuyển thiết bị từ <strong>reserved → sold</strong>, giảm bucket <code>reserved</code> (không trừ <code>stock</code> lần hai) và kích hoạt ngày bắt đầu bảo hành.
          </p>
          {order.channel === 'online' && order.status === 'paid' && (
            <p className="text-xs text-[#0066cc]">
              Đơn hàng Online thường xuất giao qua{' '}
              <Link to="/dashboard/shipments" className="font-semibold underline">
                Vận chuyển & COD
              </Link>
              , hoặc bàn giao trực tiếp nếu khách nhận tại cửa hàng.
            </p>
          )}
          <button
            type="button"
            disabled={!canHandoverNow}
            onClick={() => setHandoverConfirmOpen(true)}
            className="sk-btn sk-btn-primary w-full min-h-[44px]"
          >
            {order.status === 'completed'
              ? 'Đã hoàn tất bàn giao'
              : !canHandover
                ? 'Thiếu quyền bàn giao'
                : order.status !== 'paid'
                  ? 'Chỉ mở khi đã thanh toán'
                  : 'Xác nhận bàn giao thiết bị'}
          </button>
        </div>

        {/* Action 3: Cancel Order */}
        <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4">
          <div className="flex items-center gap-2">
            <XCircle className="size-5 text-[#e30000]" aria-hidden="true" />
            <h3 className="text-base font-semibold text-[#1d1d1f]">Hủy đơn hàng</h3>
          </div>

          {!canCancel ? (
            <p className="text-xs text-[#6e6e73]">
              Bạn không có quyền <strong>orders:cancel</strong> để hủy đơn hàng.
            </p>
          ) : cancelBlockedReason ? (
            <div className="rounded-xl bg-[#f5f5f7] p-3 text-xs text-[#424245] flex items-start gap-2">
              <ShieldAlert className="size-4 shrink-0 text-[#6e6e73] mt-0.5" aria-hidden="true" />
              <span>{cancelBlockedReason}</span>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label htmlFor="cancel-reason" className="block text-xs font-medium text-[#424245] mb-1">
                  Lý do hủy đơn *
                </label>
                <input
                  id="cancel-reason"
                  type="text"
                  value={cancelReason}
                  onChange={(e) => {
                    setCancelReason(e.target.value);
                    setCancelFieldError('');
                  }}
                  placeholder="VD: Khách đổi ý chọn dung lượng khác..."
                  aria-invalid={Boolean(cancelFieldError)}
                  className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                />
                {cancelFieldError && <p className="mt-1 text-xs text-[#e30000]">{cancelFieldError}</p>}
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!cancelReason.trim()) {
                    setCancelFieldError('Vui lòng nhập lý do hủy đơn hàng.');
                    return;
                  }
                  setCancelConfirmOpen(true);
                }}
                className="sk-btn w-full min-h-[44px] bg-[#e30000] text-white hover:bg-[#c40000]"
              >
                Hủy đơn & Nhả giữ chỗ
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Payment Ledger History */}
      {payments.length > 0 && (
        <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-3">
          <h3 className="text-base font-semibold text-[#1d1d1f]">Lịch sử giao dịch thu / hoàn tiền</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#e8e8ed] text-[#6e6e73] uppercase">
                  <th className="py-2.5 pr-4">Loại</th>
                  <th className="py-2.5 px-3">Trạng thái</th>
                  <th className="py-2.5 px-3">Phương thức</th>
                  <th className="py-2.5 px-3">Số tiền</th>
                  <th className="py-2.5 px-3">Bằng chứng / Mã GD</th>
                  <th className="py-2.5 pl-3">Thời gian</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e8e8ed]">
                {payments.map((p) => (
                  <tr key={p._id}>
                    <td className="py-2.5 pr-4 font-semibold">
                      {p.kind === 'capture' ? 'Thu tiền' : 'Hoàn tiền'}
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusBadge status={p.status} />
                    </td>
                    <td className="py-2.5 px-3">{p.method}</td>
                    <td className="py-2.5 px-3 font-semibold">{formatVnd(p.amount)}</td>
                    <td className="py-2.5 px-3 font-mono text-[#424245]">
                      {p.evidenceRef || p.providerTransactionId}
                    </td>
                    <td className="py-2.5 pl-3 text-[#6e6e73]">
                      {formatDateTimeVN(p.succeededAt || p.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Confirmation Modals */}
      <ConfirmActionModal
        open={captureConfirmOpen}
        title="Xác nhận ghi sổ thu tiền"
        description={`Xác nhận đã nhận đủ tiền bằng phương thức "${captureMethod}" cho đơn ${order.code}. Thao tác có sử dụng Idempotency-Key chống ghi trùng.`}
        affectedCount={1}
        affectedUnit="phiếu thu"
        affectedAmountVnd={captureAmount}
        confirmLabel="Ghi nhận thu tiền"
        pending={capturePending}
        onConfirm={() => void handleConfirmCapture()}
        onClose={() => setCaptureConfirmOpen(false)}
      />

      <ConfirmActionModal
        open={handoverConfirmOpen}
        title="Xác nhận bàn giao thiết bị"
        description={`Bàn giao ${totalUnits} sản phẩm của đơn ${order.code} cho khách hàng ${order.customerName}. Thiết bị sẽ chuyển sang Đã bán và bắt đầu tính thời hạn bảo hành.`}
        affectedCount={totalUnits}
        affectedUnit="thiết bị"
        affectedAmountVnd={order.total}
        confirmLabel="Hoàn tất bàn giao"
        pending={handoverPending}
        onConfirm={() => void handleConfirmHandover()}
        onClose={() => setHandoverConfirmOpen(false)}
      />

      <ConfirmActionModal
        open={cancelConfirmOpen}
        title="Xác nhận hủy đơn hàng"
        description={`Hủy đơn ${order.code} với lý do: "${cancelReason}". Các thiết bị đang giữ chỗ sẽ được trả về trạng thái Khả dụng.`}
        affectedCount={totalUnits}
        affectedUnit="thiết bị hoàn kho"
        affectedAmountVnd={order.total}
        confirmLabel="Xác nhận hủy đơn"
        destructive
        pending={cancelPending}
        onConfirm={() => void handleConfirmCancel()}
        onClose={() => setCancelConfirmOpen(false)}
      />
    </div>
  );
}

export default OrderDetailPage;
