import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import axios from 'axios';
import {
  CheckCircle2,
  Clock,
  Lock,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, parseApiError, withIdempotency } from '../../api/client';
import type { OrderDTO, WarrantyDTO } from '../../contracts/types';
import {
  formatDateTimeVN,
  formatDateVN,
  formatVnd,
  generateIdempotencyKey,
} from '../../contracts/format';
import { StatusBadge } from '../../components/store/StatusBadge';
import {
  ConfirmActionModal,
  EmptyState,
  ErrorState,
  PageSkeleton,
} from '../../components/store/FeedbackStates';

interface LocationState {
  justCreatedOrderCode?: string;
  reservationExpiresAt?: string;
}

function countdownLabel(iso?: string): string {
  if (!iso) return '—';
  const diff = new Date(iso).getTime() - Date.now();
  if (Number.isNaN(diff)) return '—';
  if (diff <= 0) return 'Đã hết hạn giữ chỗ';
  const mins = Math.floor(diff / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  return `Còn ${mins} phút ${secs < 10 ? '0' : ''}${secs} giây`;
}

export function AccountOrdersPage() {
  const location = useLocation();
  const navState = (location.state ?? {}) as LocationState;

  const [activeTab, setActiveTab] = useState<'orders' | 'warranties'>('orders');
  const [orders, setOrders] = useState<OrderDTO[]>([]);
  const [warranties, setWarranties] = useState<WarrantyDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [unauthenticated, setUnauthenticated] = useState(false);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);

  // Cancel pending_payment order
  const [cancelTarget, setCancelTarget] = useState<OrderDTO | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const loadMine = useCallback(async () => {
    setLoading(true);
    setError('');
    setUnauthenticated(false);
    try {
      const [ordRes, warRes] = await Promise.all([
        api.get('/orders/mine'),
        api.get('/warranties/mine').catch(() => ({ data: { data: [] } })),
      ]);
      const ordList: OrderDTO[] = Array.isArray(ordRes.data)
        ? ordRes.data
        : (ordRes.data?.data ?? []);
      const warList: WarrantyDTO[] = Array.isArray(warRes.data)
        ? warRes.data
        : (warRes.data?.data ?? []);
      setOrders(ordList);
      setWarranties(warList);
    } catch (err) {
      if (axios.isAxiosError(err) && err.response?.status === 401) {
        setUnauthenticated(true);
      } else {
        setError(parseApiError(err).message);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMine();
  }, [loadMine]);

  useEffect(() => {
    const hasPending = orders.some((o) => o.status === 'pending_payment' && o.reservationExpiresAt);
    if (!hasPending) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [orders]);

  const handleCancelOrder = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await api.post(
        `/orders/${cancelTarget._id}/cancel`,
        { reason: 'Khách hàng tự hủy trước khi thanh toán/giao hàng' },
        withIdempotency(generateIdempotencyKey('cust_cancel')),
      );
      toast.success(`Đã hủy đơn hàng ${cancelTarget.code}.`);
      setCancelTarget(null);
      await loadMine();
    } catch (err) {
      toast.error(parseApiError(err).message);
      setCancelTarget(null);
    } finally {
      setCancelling(false);
    }
  };

  if (loading) {
    return (
      <div className="sk-gutter-box py-10">
        <PageSkeleton variant="table" />
      </div>
    );
  }

  if (unauthenticated) {
    return (
      <div className="sk-gutter-box py-14">
        <div className="mx-auto max-w-lg rounded-[28px] bg-white p-8 text-center shadow-[2px_4px_12px_rgba(0,0,0,0.08)] space-y-4">
          <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-[#e8f2fc] text-[#0071e3]">
            <Lock className="size-7" aria-hidden="true" />
          </span>
          <h1 className="text-2xl font-semibold text-[#1d1d1f]">Đăng nhập để xem đơn hàng</h1>
          <p className="text-sm text-[#6e6e73]">
            Tài khoản chỉ được phép xem lịch sử đơn hàng và phiếu bảo hành thuộc quyền sở hữu của chính bạn.
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <Link to="/login" className="sk-btn sk-btn-primary">
              Đăng nhập
            </Link>
            <Link to="/products" className="sk-btn sk-btn-secondary-neutral">
              Xem sản phẩm
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="sk-gutter-box py-12">
        <ErrorState
          title="Không thể tải thông tin tài khoản"
          message={error}
          onRetry={() => void loadMine()}
        />
      </div>
    );
  }

  return (
    <div className="sk-gutter-box py-10 pb-20 space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="sk-headline text-[34px] sm:text-[42px]">Đơn hàng & Bảo hành của tôi.</h1>
          <p className="mt-1 text-[16px] text-[#6e6e73]">
            Theo dõi trạng thái đơn hàng, hạn giữ chỗ thanh toán và tiến độ bảo hành theo IMEI.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadMine()}
          className="sk-btn sk-btn-secondary-neutral min-h-[44px]"
        >
          <RefreshCw className="size-4" aria-hidden="true" />
          Làm mới
        </button>
      </div>

      {/* Just Created Order Banner */}
      {navState.justCreatedOrderCode && (
        <div className="rounded-[24px] bg-[#e8f6ea] border border-[#008009]/25 p-5 flex items-start gap-3">
          <CheckCircle2 className="size-5 shrink-0 text-[#008009] mt-0.5" aria-hidden="true" />
          <div className="text-sm text-[#1d1d1f]">
            <p className="font-semibold">
              Đặt hàng thành công: <span className="font-mono">{navState.justCreatedOrderCode}</span>
            </p>
            {navState.reservationExpiresAt && (
              <p className="text-xs text-[#424245] mt-1">
                Thiết bị của bạn đã được giữ chỗ đến{' '}
                <strong>{formatDateTimeVN(navState.reservationExpiresAt)}</strong>.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="inline-flex rounded-full bg-[#e8e8ed] p-1" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'orders'}
          onClick={() => setActiveTab('orders')}
          className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold border-0 cursor-pointer ${
            activeTab === 'orders' ? 'bg-white text-[#1d1d1f] shadow-xs' : 'bg-transparent text-[#6e6e73]'
          }`}
        >
          <ShoppingBag className="size-4" aria-hidden="true" />
          Đơn hàng ({orders.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'warranties'}
          onClick={() => setActiveTab('warranties')}
          className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold border-0 cursor-pointer ${
            activeTab === 'warranties'
              ? 'bg-white text-[#1d1d1f] shadow-xs'
              : 'bg-transparent text-[#6e6e73]'
          }`}
        >
          <ShieldCheck className="size-4" aria-hidden="true" />
          Bảo hành ({warranties.length})
        </button>
      </div>

      {/* Orders Tab */}
      {activeTab === 'orders' ? (
        orders.length === 0 ? (
          <EmptyState
            icon={<ShoppingBag className="size-6" aria-hidden="true" />}
            title="Bạn chưa có đơn hàng nào"
            description="Đặt mua sản phẩm chính hãng tại cửa hàng để theo dõi đơn tại đây."
            action={
              <Link to="/products" className="sk-btn sk-btn-primary">
                Mua sắm ngay
              </Link>
            }
          />
        ) : (
          <div className="space-y-4">
            {orders.map((ord) => {
              const countdown = tick >= 0 ? countdownLabel(ord.reservationExpiresAt) : '—';
              return (
                <article
                  key={ord._id}
                  className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#e8e8ed] pb-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-mono text-lg font-semibold text-[#1d1d1f]">
                          {ord.code}
                        </span>
                        <StatusBadge status={ord.status} domain="order" />
                      </div>
                      <p className="mt-1 text-xs text-[#6e6e73]">
                        Đặt lúc {formatDateTimeVN(ord.createdAt)} · Phương thức:{' '}
                        <strong className="text-[#1d1d1f]">{ord.paymentMethod.toUpperCase()}</strong>
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-lg font-semibold text-[#1d1d1f]">{formatVnd(ord.total)}</p>
                      <p className="text-xs text-[#008009]">
                        Đã thanh toán: {formatVnd(ord.financial?.capturedAmount ?? '0')}
                      </p>
                    </div>
                  </div>

                  {/* Reservation Countdown for Pending Payment */}
                  {ord.status === 'pending_payment' && ord.reservationExpiresAt && (
                    <div className="rounded-2xl bg-[#fff4eb] px-4 py-3 text-xs text-[#b64400] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Clock className="size-4 shrink-0" aria-hidden="true" />
                        <span>
                          <strong>Đang giữ máy cho đơn hàng:</strong> {countdown} (Hạn:{' '}
                          {formatDateTimeVN(ord.reservationExpiresAt)})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCancelTarget(ord)}
                        className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-[#e30000] border border-[#e30000]/30 cursor-pointer"
                      >
                        <XCircle className="size-3.5" aria-hidden="true" />
                        Hủy đơn này
                      </button>
                    </div>
                  )}

                  {/* Order Items Snapshot */}
                  <ul className="divide-y divide-[#e8e8ed] text-sm">
                    {ord.items.map((item, idx) => (
                      <li key={`${item.sku}-${idx}`} className="py-3 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="font-semibold text-[#1d1d1f]">{item.productName}</p>
                          <p className="text-xs text-[#6e6e73]">
                            SKU: <span className="font-mono">{item.sku}</span> · SL: {item.quantity} · Bảo hành:{' '}
                            {item.warrantyMonths} tháng
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold text-[#1d1d1f]">{formatVnd(item.finalPrice)}</p>
                          {item.discount !== '0' && (
                            <p className="text-xs text-[#b64400]">Giảm {formatVnd(item.discount)}</p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>

                  {ord.shippingAddress && (
                    <p className="text-xs text-[#6e6e73] border-t border-[#e8e8ed] pt-3">
                      Giao đến: <strong className="text-[#1d1d1f]">{ord.shippingAddress.recipient}</strong> (
                      {ord.shippingAddress.phone}) — {ord.shippingAddress.address}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        )
      ) : warranties.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck className="size-6" aria-hidden="true" />}
          title="Chưa có phiếu bảo hành nào"
          description="Mọi phiếu bảo hành gắn với tài khoản của bạn sẽ hiển thị trạng thái tại đây."
        />
      ) : (
        <div className="space-y-4">
          {warranties.map((w) => (
            <article
              key={w._id}
              className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-base font-semibold text-[#1d1d1f]">{w.code}</span>
                  <StatusBadge status={w.status} domain="warranty" />
                  <StatusBadge
                    tone={w.inWarranty ? 'success' : 'warning'}
                    label={w.inWarranty ? 'Trong hạn bảo hành' : 'Dịch vụ ngoài hạn'}
                  />
                </div>
                <span className="text-xs text-[#6e6e73]">Tiếp nhận: {formatDateTimeVN(w.createdAt)}</span>
              </div>
              <p className="text-sm font-medium text-[#1d1d1f]">
                {w.productName || w.sku} — IMEI: <span className="font-mono">{w.imei || '—'}</span>
              </p>
              <p className="text-xs text-[#424245]">Tình trạng tiếp nhận: {w.issueDescription}</p>
              {w.diagnosis && <p className="text-xs text-[#0066cc]">Chẩn đoán: {w.diagnosis}</p>}
              <div className="flex flex-wrap gap-4 text-xs text-[#6e6e73] pt-1">
                <span>Hạn BH: {formatDateVN(w.warrantyExpiresAt)}</span>
                <span>Phí dự kiến: {formatVnd(w.estimatedFee ?? '0')}</span>
                {w.approvedFee && <span>Phí đã duyệt: {formatVnd(w.approvedFee)}</span>}
              </div>
            </article>
          ))}
        </div>
      )}

      <ConfirmActionModal
        open={Boolean(cancelTarget)}
        title="Xác nhận hủy đơn hàng"
        description={`Bạn có chắc muốn hủy đơn ${cancelTarget?.code}? Thiết bị đang giữ chỗ sẽ được trả về kho cửa hàng.`}
        affectedCount={cancelTarget?.items.reduce((s, i) => s + i.quantity, 0)}
        affectedUnit="sản phẩm"
        affectedAmountVnd={cancelTarget?.total}
        confirmLabel="Hủy đơn hàng"
        destructive
        pending={cancelling}
        onConfirm={() => void handleCancelOrder()}
        onClose={() => setCancelTarget(null)}
      />
    </div>
  );
}

export default AccountOrdersPage;
