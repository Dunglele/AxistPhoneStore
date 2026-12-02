import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  AlertTriangle,
  Banknote,
  Plus,
  Radio,
  RefreshCw,
  ScanBarcode,
  Truck,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, parseApiError, withIdempotency } from '../../api/client';
import type { OrderDTO, ShipmentDTO, ShipmentStatus } from '../../contracts/types';
import {
  formatDateTimeVN,
  formatVnd,
  generateIdempotencyKey,
  SHIPMENT_STATUS_LABEL,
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

const CARRIERS = ['GHN', 'GHTK', 'Viettel Post', 'J&T Express', 'Ahamove'];

function toBigInt(v: string | undefined): bigint {
  if (!v) return 0n;
  const d = v.replace(/[^\d]/g, '');
  return d ? BigInt(d) : 0n;
}

export function ShipmentsPage() {
  const { user } = useOutletContext<DashboardOutletContext>();
  const canManage = hasPermission(user, 'shipments:manage');
  const canCapture = hasPermission(user, 'payments:capture') || canManage;
  const canView = canManage || canCapture;

  const [shipments, setShipments] = useState<ShipmentDTO[]>([]);
  const [eligibleOrders, setEligibleOrders] = useState<OrderDTO[]>([]);
  const [statusFilter, setStatusFilter] = useState<'' | ShipmentStatus>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [total, setTotal] = useState(0);
  const [hasNext, setHasNext] = useState(false);

  // Create Shipment Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [carrier, setCarrier] = useState('GHN');
  const [trackingCode, setTrackingCode] = useState('');
  const [scannedImeisText, setScannedImeisText] = useState('');
  const [codAmount, setCodAmount] = useState('0');
  const [createErrors, setCreateErrors] = useState<Record<string, string>>({});
  const [createConfirmOpen, setCreateConfirmOpen] = useState(false);
  const [creating, setCreating] = useState(false);

  // Carrier Event Simulator Modal
  const [eventTarget, setEventTarget] = useState<ShipmentDTO | null>(null);
  const [eventStatus, setEventStatus] = useState<'in_transit' | 'delivered' | 'failed' | 'returned'>('in_transit');
  const [eventIdInput, setEventIdInput] = useState('');
  const [sendingEvent, setSendingEvent] = useState(false);

  // COD Settlement Modal
  const [settleTarget, setSettleTarget] = useState<ShipmentDTO | null>(null);
  const [settleEvidence, setSettleEvidence] = useState('');
  const [settleIdemKey, setSettleIdemKey] = useState(() => generateIdempotencyKey('cod_settle'));
  const [settleConfirmOpen, setSettleConfirmOpen] = useState(false);
  const [settling, setSettling] = useState(false);

  const loadData = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setError('');
    try {
      const params: Record<string, string | number> = { page, limit: pageSize };
      if (statusFilter) params.status = statusFilter;
      const [shipRes, paidRes, codRes] = await Promise.allSettled([
        api.get('/shipments', { params }),
        canManage ? api.get('/orders', { params: { status: 'paid', limit: 50 } }) : Promise.resolve({ data: { data: [] } }),
        canManage ? api.get('/orders', { params: { status: 'confirmed_cod', limit: 50 } }) : Promise.resolve({ data: { data: [] } }),
      ]);
      if (shipRes.status === 'rejected') throw shipRes.reason;
      const list: ShipmentDTO[] = Array.isArray(shipRes.value.data)
        ? shipRes.value.data
        : (shipRes.value.data?.data ?? []);
      setShipments(list);
      setTotal(Number(shipRes.value.data?.pageInfo?.total ?? list.length));
      setHasNext(Boolean(shipRes.value.data?.pageInfo?.hasNext));

      const combined: OrderDTO[] = [];
      for (const r of [paidRes, codRes]) {
        if (r.status === 'fulfilled') {
          const arr: OrderDTO[] = Array.isArray(r.value.data)
            ? r.value.data
            : (r.value.data?.data ?? []);
          combined.push(...arr);
        }
      }
      setEligibleOrders(combined);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [canView, canManage, statusFilter, page, pageSize]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectedOrder = useMemo(
    () => eligibleOrders.find((o) => o._id === selectedOrderId) ?? null,
    [eligibleOrders, selectedOrderId],
  );

  const expectedOrderImeis = useMemo(() => {
    if (!selectedOrder) return [];
    return selectedOrder.items.flatMap((it) => it.imeis ?? []);
  }, [selectedOrder]);

  const handleSelectOrder = (orderId: string) => {
    setSelectedOrderId(orderId);
    const ord = eligibleOrders.find((o) => o._id === orderId);
    if (ord) {
      const remaining = toBigInt(ord.total) - toBigInt(ord.financial?.capturedAmount);
      setCodAmount(ord.paymentMethod === 'cod' ? (remaining > 0n ? remaining.toString() : ord.total) : '0');
      setTrackingCode(`TRK-${ord.code.replace(/[^A-Z0-9]/g, '')}-${Date.now().toString().slice(-4)}`);
    } else {
      setCodAmount('0');
    }
  };

  const parsedScannedImeis = useMemo(
    () =>
      scannedImeisText
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    [scannedImeisText],
  );

  const validateCreateShipment = (): boolean => {
    const errs: Record<string, string> = {};
    if (!selectedOrderId) errs.orderId = 'Vui lòng chọn đơn hàng đã thanh toán hoặc xác nhận COD.';
    if (!trackingCode.trim()) errs.trackingCode = 'Mã vận đơn là bắt buộc.';
    if (expectedOrderImeis.length > 0 && parsedScannedImeis.length !== expectedOrderImeis.length) {
      errs.imeis = `Phải quét đúng ${expectedOrderImeis.length} IMEI đã giữ chỗ cho đơn này (hiện có ${parsedScannedImeis.length}).`;
    } else if (expectedOrderImeis.length > 0) {
      const expectedSet = new Set(expectedOrderImeis);
      const mismatch = parsedScannedImeis.find((im) => !expectedSet.has(im));
      if (mismatch) {
        errs.imeis = `IMEI "${mismatch}" không khớp với danh sách máy đang giữ chỗ của đơn hàng!`;
      }
    }
    setCreateErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const executeCreateShipment = async () => {
    if (!validateCreateShipment()) {
      setCreateConfirmOpen(false);
      return;
    }
    setCreating(true);
    try {
      const res = await api.post('/shipments', {
        orderId: selectedOrderId,
        carrier,
        trackingCode: trackingCode.trim(),
        imeis: parsedScannedImeis,
        codAmount: codAmount.replace(/[^\d]/g, '') || '0',
      });
      const created: ShipmentDTO = res.data?.data ?? res.data;
      setCreateConfirmOpen(false);
      setCreateOpen(false);
      setSelectedOrderId('');
      setScannedImeisText('');
      setTrackingCode('');
      toast.success(`Đã xuất kho & tạo vận đơn ${created.code} (${created.trackingCode})! Device → shipped.`);
      await loadData();
    } catch (err) {
      setCreateConfirmOpen(false);
      const parsed = parseApiError(err);
      if (parsed.fieldErrors) setCreateErrors(parsed.fieldErrors);
      toast.error(parsed.message);
    } finally {
      setCreating(false);
    }
  };

  const handleSendCarrierEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventTarget) return;
    setSendingEvent(true);
    try {
      await api.post('/shipping/events', {
        eventId: eventIdInput.trim() || `evt_${eventTarget.trackingCode}_${eventStatus}_${Date.now()}`,
        shipmentId: eventTarget._id,
        trackingCode: eventTarget.trackingCode,
        carrier: eventTarget.carrier,
        status: eventStatus,
        occurredAt: new Date().toISOString(),
      });
      toast.success(
        `Đã ghi nhận sự kiện vận chuyển "${SHIPMENT_STATUS_LABEL[eventStatus]}" cho vận đơn ${eventTarget.code}`,
      );
      setEventTarget(null);
      await loadData();
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setSendingEvent(false);
    }
  };

  const executeSettleCod = async () => {
    if (!settleTarget) return;
    if (!settleEvidence.trim()) {
      toast.error('Bắt buộc nhập mã bảng kê / sao kê đối soát COD từ đơn vị vận chuyển.');
      setSettleConfirmOpen(false);
      return;
    }
    setSettling(true);
    try {
      await api.post(
        `/shipments/${settleTarget._id}/settle-cod`,
        { evidenceRef: settleEvidence.trim() },
        withIdempotency(settleIdemKey),
      );
      setSettleConfirmOpen(false);
      setSettleTarget(null);
      setSettleEvidence('');
      setSettleIdemKey(generateIdempotencyKey('cod_settle'));
      toast.success(`Đã đối soát tiền COD thành công cho vận đơn ${settleTarget.code}!`);
      await loadData();
    } catch (err) {
      setSettleConfirmOpen(false);
      toast.error(parseApiError(err).message);
    } finally {
      setSettling(false);
    }
  };

  if (!canView) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Không có quyền quản lý Vận chuyển & COD"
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
            Vận chuyển & Đối soát COD
          </h1>
          <p className="text-sm text-[#6e6e73]">
            Quét chính xác IMEI đã giữ chỗ khi xuất kho, xử lý webhook vận đơn và tách riêng bước Đối soát tiền COD.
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
          {canManage && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="sk-btn sk-btn-primary min-h-[44px]"
            >
              <Plus className="size-4" aria-hidden="true" />
              Xuất kho & Tạo vận đơn
            </button>
          )}
        </div>
      </div>

      {/* COD Separation Policy Banner */}
      <div className="rounded-[20px] bg-[#fff4eb] border border-[#f56300]/30 px-5 py-3.5 flex items-start gap-3 text-xs text-[#b64400]">
        <AlertTriangle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
        <p className="leading-relaxed">
          <strong>Tách bạch giao hàng & tiền COD:</strong> Sự kiện <code>delivered</code> chỉ xác nhận khách đã nhận máy (đơn COD ở trạng thái <em>Đã giao — chờ đối soát COD</em>). Tiền thực thu chỉ được ghi nhận khi hoàn tất bước <strong>Đối soát COD</strong> kèm bảng kê đơn vị vận chuyển.
        </p>
      </div>

      {/* Status Filter */}
      <div className="rounded-[24px] bg-white p-4 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] flex flex-wrap gap-2">
        {(['', 'created', 'in_transit', 'delivered', 'failed', 'returning', 'returned'] as const).map(
          (st) => (
            <button
              key={st || 'all'}
              type="button"
              onClick={() => {
                setStatusFilter(st);
                setPage(1);
              }}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium border cursor-pointer ${
                statusFilter === st
                  ? 'bg-[#1d1d1f] text-white border-[#1d1d1f]'
                  : 'bg-[#f5f5f7] text-[#424245] border-transparent hover:bg-[#e8e8ed]'
              }`}
            >
              {st ? SHIPMENT_STATUS_LABEL[st] : 'Tất cả'}
            </button>
          ),
        )}
      </div>

      {/* Shipments Table */}
      {loading ? (
        <PageSkeleton variant="table" />
      ) : error ? (
        <ErrorState
          title="Không thể tải danh sách vận đơn"
          message={error}
          onRetry={() => void loadData()}
        />
      ) : shipments.length === 0 ? (
        <EmptyState
          icon={<Truck className="size-6" aria-hidden="true" />}
          title="Chưa có vận đơn nào"
          description="Chọn đơn hàng đã thanh toán hoặc xác nhận COD để quét IMEI xuất kho."
          action={
            canManage ? (
              <button type="button" onClick={() => setCreateOpen(true)} className="sk-btn sk-btn-primary">
                Tạo vận đơn đầu tiên
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="rounded-[24px] bg-white shadow-[2px_4px_12px_rgba(0,0,0,0.06)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#e8e8ed] bg-[#fafafc] text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
                  <th className="px-5 py-3.5">Vận đơn / Hãng</th>
                  <th className="px-4 py-3.5">Đơn hàng & IMEI xuất</th>
                  <th className="px-4 py-3.5">Trạng thái giao</th>
                  <th className="px-4 py-3.5">Tiền COD & Đối soát</th>
                  <th className="px-5 py-3.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e8e8ed] text-sm">
                {shipments.map((sh) => {
                  const hasCod = toBigInt(sh.codAmount) > 0n;
                  const canSettleCodNow =
                    canCapture && sh.status === 'delivered' && hasCod && !sh.codSettled;
                  return (
                    <tr key={sh._id} className="hover:bg-[#f5f5f7]/60">
                      <td className="px-5 py-3.5">
                        <p className="font-mono font-semibold text-[#1d1d1f]">{sh.code}</p>
                        <p className="text-xs text-[#6e6e73]">
                          {sh.carrier} · <span className="font-mono">{sh.trackingCode}</span>
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        <Link
                          to={`/dashboard/orders/${sh.orderId}`}
                          className="font-mono font-semibold text-[#0066cc] hover:underline no-underline"
                        >
                          {sh.orderCode || sh.orderId.slice(-8)}
                        </Link>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {sh.imeis?.map((im) => (
                            <span
                              key={im}
                              className="rounded bg-[#f5f5f7] px-1.5 py-0.5 font-mono text-[11px] text-[#424245]"
                            >
                              {im}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={sh.status} domain="shipment" />
                        {sh.deliveredAt && (
                          <p className="text-[11px] text-[#6e6e73] mt-1">
                            Giao lúc: {formatDateTimeVN(sh.deliveredAt)}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        <p className="font-semibold text-[#1d1d1f]">{formatVnd(sh.codAmount)}</p>
                        {hasCod ? (
                          <div className="mt-1">
                            <StatusBadge
                              tone={sh.codSettled ? 'success' : 'warning'}
                              label={sh.codSettled ? 'Đã đối soát COD' : 'Chưa đối soát COD'}
                            />
                          </div>
                        ) : (
                          <span className="text-[#6e6e73]">Không thu hộ (đã TT)</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {canManage && sh.status !== 'returned' && (
                            <button
                              type="button"
                              onClick={() => {
                                setEventTarget(sh);
                                setEventStatus(
                                  sh.status === 'created'
                                    ? 'in_transit'
                                    : sh.status === 'in_transit'
                                      ? 'delivered'
                                      : 'returned',
                                );
                                setEventIdInput(`evt_${sh.trackingCode}_${Date.now()}`);
                              }}
                              className="sk-btn sk-btn-secondary py-1.5 px-3 text-xs"
                            >
                              <Radio className="size-3.5" aria-hidden="true" />
                              Sự kiện giao vận
                            </button>
                          )}
                          {canSettleCodNow && (
                            <button
                              type="button"
                              onClick={() => {
                                setSettleTarget(sh);
                                setSettleEvidence('');
                                setSettleIdemKey(generateIdempotencyKey('cod_settle'));
                              }}
                              className="sk-btn sk-btn-primary py-1.5 px-3 text-xs"
                            >
                              <Banknote className="size-3.5" aria-hidden="true" />
                              Đối soát COD
                            </button>
                          )}
                          {!canManage && !canSettleCodNow && (
                            <span className="text-xs text-[#6e6e73]">
                              {sh.codSettled ? 'Đã đối soát' : hasCod ? 'Chờ giao hàng' : 'Chỉ xem'}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={page}
            pageSize={pageSize}
            total={total}
            hasNext={hasNext}
            unitLabel="vận đơn"
            pageSizeOptions={[10, 15, 30]}
            onPageChange={setPage}
            onPageSizeChange={(next) => {
              setPageSize(next);
              setPage(1);
            }}
          />
        </div>
      )}

      {/* CREATE SHIPMENT MODAL */}
      {createOpen && (
        <div
          className="fixed inset-0 z-[9980] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ship-create-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !creating) setCreateOpen(false);
          }}
        >
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-[28px] bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="ship-create-title" className="text-xl font-semibold text-[#1d1d1f]">
                Xuất kho & Tạo vận đơn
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

            <div className="space-y-4">
              <div>
                <label htmlFor="ship-order" className="block text-xs font-medium text-[#424245] mb-1">
                  Đơn hàng đủ điều kiện xuất giao (paid / confirmed_cod) *
                </label>
                <select
                  id="ship-order"
                  value={selectedOrderId}
                  onChange={(e) => handleSelectOrder(e.target.value)}
                  aria-invalid={Boolean(createErrors.orderId)}
                  className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                >
                  <option value="">-- Chọn đơn hàng xuất kho --</option>
                  {eligibleOrders.map((o) => (
                    <option key={o._id} value={o._id}>
                      {o.code} ({o.status}) — {o.customerName} — {formatVnd(o.total)}
                    </option>
                  ))}
                </select>
                {createErrors.orderId && (
                  <p className="mt-1 text-xs text-[#e30000]">{createErrors.orderId}</p>
                )}
              </div>

              {selectedOrder && expectedOrderImeis.length > 0 && (
                <div className="rounded-2xl bg-[#e8f2fc] p-3.5 text-xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#004a99]">
                      IMEI đã giữ chỗ cần quét đúng ({expectedOrderImeis.length}):
                    </span>
                    <button
                      type="button"
                      onClick={() => setScannedImeisText(expectedOrderImeis.join('\n'))}
                      className="text-xs font-semibold text-[#0066cc] underline bg-transparent border-0 cursor-pointer"
                    >
                      Điền nhanh IMEI giữ chỗ
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {expectedOrderImeis.map((im) => (
                      <span key={im} className="rounded bg-white px-2 py-0.5 font-mono text-[#1d1d1f]">
                        {im}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="ship-imeis" className="block text-xs font-medium text-[#424245] mb-1">
                  <ScanBarcode className="inline size-3.5 mr-1" aria-hidden="true" />
                  Quét / nhập IMEI thực xuất (mỗi dòng 1 IMEI) *
                </label>
                <textarea
                  id="ship-imeis"
                  rows={3}
                  value={scannedImeisText}
                  onChange={(e) => setScannedImeisText(e.target.value)}
                  aria-invalid={Boolean(createErrors.imeis)}
                  placeholder="Quét chính xác IMEI đã giữ chỗ của đơn hàng..."
                  className="w-full rounded-xl border border-[#d2d2d7] p-3 text-sm font-mono"
                />
                {createErrors.imeis && (
                  <p className="mt-1 text-xs text-[#e30000]">{createErrors.imeis}</p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="ship-carrier" className="block text-xs font-medium text-[#424245] mb-1">
                    Đơn vị vận chuyển
                  </label>
                  <select
                    id="ship-carrier"
                    value={carrier}
                    onChange={(e) => setCarrier(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                  >
                    {CARRIERS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="ship-track" className="block text-xs font-medium text-[#424245] mb-1">
                    Mã vận đơn *
                  </label>
                  <input
                    id="ship-track"
                    type="text"
                    value={trackingCode}
                    onChange={(e) => setTrackingCode(e.target.value)}
                    aria-invalid={Boolean(createErrors.trackingCode)}
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm font-mono"
                  />
                  {createErrors.trackingCode && (
                    <p className="mt-1 text-xs text-[#e30000]">{createErrors.trackingCode}</p>
                  )}
                </div>
                <div>
                  <label htmlFor="ship-cod" className="block text-xs font-medium text-[#424245] mb-1">
                    Tiền thu hộ COD (VND)
                  </label>
                  <input
                    id="ship-cod"
                    type="number"
                    min={0}
                    value={codAmount}
                    onChange={(e) => setCodAmount(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#e8e8ed]">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="sk-btn sk-btn-secondary-neutral min-h-[44px]"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (validateCreateShipment()) setCreateConfirmOpen(true);
                  }}
                  className="sk-btn sk-btn-primary min-h-[44px]"
                >
                  Xác nhận xuất kho
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SIMULATE / RECORD CARRIER EVENT MODAL */}
      {eventTarget && (
        <div
          className="fixed inset-0 z-[9980] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ship-evt-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !sendingEvent) setEventTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-[28px] bg-white p-6 shadow-xl space-y-4">
            <h2 id="ship-evt-title" className="text-lg font-semibold text-[#1d1d1f]">
              Ghi nhận / Mô phỏng sự kiện vận chuyển (Sandbox)
            </h2>
            <p className="text-xs text-[#6e6e73]">
              Vận đơn <strong className="font-mono text-[#1d1d1f]">{eventTarget.trackingCode}</strong> ({eventTarget.carrier}).
              Hệ thống chặn sự kiện trùng (theo <code>eventId</code>) và chặn kéo lùi trạng thái.
            </p>
            <form onSubmit={handleSendCarrierEvent} className="space-y-3">
              <div>
                <label htmlFor="evt-status" className="block text-xs font-medium text-[#424245] mb-1">
                  Trạng thái sự kiện
                </label>
                <select
                  id="evt-status"
                  value={eventStatus}
                  onChange={(e) =>
                    setEventStatus(
                      e.target.value as 'in_transit' | 'delivered' | 'failed' | 'returned',
                    )
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                >
                  <option value="in_transit">Đang vận chuyển (in_transit)</option>
                  <option value="delivered">Giao thành công (delivered — không tự đối soát COD)</option>
                  <option value="failed">Giao thất bại (failed — chưa tăng tồn)</option>
                  <option value="returned">Đã hoàn về kho (returned → quarantined)</option>
                </select>
              </div>
              <div>
                <label htmlFor="evt-id" className="block text-xs font-medium text-[#424245] mb-1">
                  Mã sự kiện duy nhất (eventId — chống lặp webhook)
                </label>
                <input
                  id="evt-id"
                  type="text"
                  value={eventIdInput}
                  onChange={(e) => setEventIdInput(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-xs font-mono"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEventTarget(null)}
                  className="sk-btn sk-btn-secondary-neutral"
                >
                  Hủy
                </button>
                <button type="submit" disabled={sendingEvent} className="sk-btn sk-btn-primary">
                  {sendingEvent ? 'Đang gửi...' : 'Gửi sự kiện'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SETTLE COD MODAL */}
      {settleTarget && (
        <div
          className="fixed inset-0 z-[9980] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ship-cod-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !settling) setSettleTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-[28px] bg-white p-6 shadow-xl space-y-4">
            <h2 id="ship-cod-title" className="text-lg font-semibold text-[#1d1d1f]">
              Đối soát tiền COD ({settleTarget.code})
            </h2>
            <p className="text-xs text-[#424245]">
              Xác nhận đơn vị vận chuyển <strong>{settleTarget.carrier}</strong> đã chuyển khoản tiền thu hộ{' '}
              <strong>{formatVnd(settleTarget.codAmount)}</strong> về tài khoản cửa hàng.
            </p>
            <div>
              <label htmlFor="cod-evidence" className="block text-xs font-medium text-[#424245] mb-1">
                Mã bảng kê / sao kê đối soát COD *
              </label>
              <input
                id="cod-evidence"
                type="text"
                value={settleEvidence}
                onChange={(e) => setSettleEvidence(e.target.value)}
                placeholder="VD: GHN-SETTLE-20261202-01"
                className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm font-mono"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSettleTarget(null)}
                className="sk-btn sk-btn-secondary-neutral"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => setSettleConfirmOpen(true)}
                className="sk-btn sk-btn-primary"
              >
                Tiếp tục đối soát
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmActionModal
        open={createConfirmOpen}
        title="Xác nhận xuất kho vận chuyển"
        description={`Xuất ${parsedScannedImeis.length} thiết bị cho đơn ${selectedOrder?.code} qua ${carrier} (${trackingCode}). Device chuyển reserved → shipped.`}
        affectedCount={parsedScannedImeis.length || 1}
        affectedUnit="thiết bị xuất kho"
        affectedAmountVnd={codAmount}
        pending={creating}
        onConfirm={() => void executeCreateShipment()}
        onClose={() => setCreateConfirmOpen(false)}
      />

      <ConfirmActionModal
        open={settleConfirmOpen}
        title="Xác nhận đối soát tiền COD"
        description={`Ghi nhận thực thu tiền COD cho vận đơn ${settleTarget?.code} theo chứng từ "${settleEvidence}" và hoàn tất đơn hàng.`}
        affectedCount={1}
        affectedUnit="phiếu đối soát COD"
        affectedAmountVnd={settleTarget?.codAmount}
        pending={settling}
        onConfirm={() => void executeSettleCod()}
        onClose={() => setSettleConfirmOpen(false)}
      />
    </div>
  );
}

export default ShipmentsPage;
