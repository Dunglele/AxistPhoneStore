import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  ClipboardList,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Store,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, parseApiError, withIdempotency } from '../../api/client';
import type {
  DeviceDTO,
  SkuProjectionDTO,
  TradeInDTO,
  TradeInStatus,
} from '../../contracts/types';
import {
  formatDateTimeVN,
  formatVnd,
  generateIdempotencyKey,
  TRADE_IN_STATUS_LABEL,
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

export function TradeInsPage() {
  const { user } = useOutletContext<DashboardOutletContext>();

  const canInspect = hasPermission(user, 'tradeins:inspect');
  const canApprove = hasPermission(user, 'tradeins:approve');
  const canPurchase = hasPermission(user, 'tradeins:purchase');
  const canAccess = canInspect || canApprove || canPurchase;

  const [records, setRecords] = useState<TradeInDTO[]>([]);
  const [skus, setSkus] = useState<SkuProjectionDTO[]>([]);
  const [statusFilter, setStatusFilter] = useState<'' | TradeInStatus>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);
  const [hasNext, setHasNext] = useState(false);

  // Step 1: Create Inspection & Quote modal
  const [createOpen, setCreateOpen] = useState(false);
  const [origin, setOrigin] = useState<'store_sold' | 'external'>('store_sold');
  const [imei, setImei] = useState('');
  const [sku, setSku] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [batteryHealth, setBatteryHealth] = useState('88');
  const [screenCond, setScreenCond] = useState('Đẹp, không trầy xước');
  const [bodyCond, setBodyCond] = useState('Khung viền đẹp 98%');
  const [faceId, setFaceId] = useState(true);
  const [functionalityOk, setFunctionalityOk] = useState(true);
  const [replacedPartsText, setReplacedPartsText] = useState('');
  const [inspectionNotes, setInspectionNotes] = useState('');
  const [proposedPrice, setProposedPrice] = useState('15000000');
  const [lookingUpImei, setLookingUpImei] = useState(false);
  const [foundDeviceHint, setFoundDeviceHint] = useState<DeviceDTO | null>(null);
  const [createErrors, setCreateErrors] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);

  // Step 2: Approve modal
  const [approveTarget, setApproveTarget] = useState<TradeInDTO | null>(null);
  const [approvedPriceInput, setApprovedPriceInput] = useState('');
  const [approveConfirmOpen, setApproveConfirmOpen] = useState(false);
  const [approving, setApproving] = useState(false);

  // Step 3: Purchase into Quarantine modal
  const [purchaseTarget, setPurchaseTarget] = useState<TradeInDTO | null>(null);
  const [linkedOrderId, setLinkedOrderId] = useState('');
  const [purchaseIdemKey, setPurchaseIdemKey] = useState(() =>
    generateIdempotencyKey('tradein_buy'),
  );
  const [purchaseConfirmOpen, setPurchaseConfirmOpen] = useState(false);
  const [purchasing, setPurchasing] = useState(false);

  // Step 4: Approve Resale modal
  const [resaleTarget, setResaleTarget] = useState<TradeInDTO | null>(null);
  const [resalePriceInput, setResalePriceInput] = useState('');
  const [resaleGrade, setResaleGrade] = useState<'like_new' | 'good' | 'fair'>('like_new');
  const [resaleConfirmOpen, setResaleConfirmOpen] = useState(false);
  const [resaling, setResaling] = useState(false);

  const loadTradeIns = useCallback(async () => {
    if (!canAccess) return;
    setLoading(true);
    setError('');
    try {
      const params: Record<string, string | number> = { page, limit: pageSize };
      if (statusFilter) params.status = statusFilter;
      const [tiRes, skuRes] = await Promise.allSettled([
        api.get('/trade-ins', { params }),
        api.get('/skus', { params: { limit: 100 } }),
      ]);
      if (tiRes.status === 'rejected') throw tiRes.reason;
      const list: TradeInDTO[] = Array.isArray(tiRes.value.data)
        ? tiRes.value.data
        : (tiRes.value.data?.data ?? []);
      setRecords(list);
      setTotal(Number(tiRes.value.data?.pageInfo?.total ?? list.length));
      setHasNext(Boolean(tiRes.value.data?.pageInfo?.hasNext));

      if (skuRes.status === 'fulfilled') {
        const skuList: SkuProjectionDTO[] = Array.isArray(skuRes.value.data)
          ? skuRes.value.data
          : (skuRes.value.data?.data ?? []);
        setSkus(skuList.filter((s) => s.trackingMode === 'serialized'));
      }
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [canAccess, statusFilter, page, pageSize]);

  useEffect(() => {
    void loadTradeIns();
  }, [loadTradeIns]);

  const handleLookupStoreDevice = async () => {
    const cleaned = imei.trim();
    if (!cleaned) return;
    setLookingUpImei(true);
    setFoundDeviceHint(null);
    try {
      const res = await api.get('/devices', { params: { imei: cleaned, q: cleaned, limit: 5 } });
      const list: DeviceDTO[] = Array.isArray(res.data) ? res.data : (res.data?.data ?? []);
      const match = list.find((d) => d.imei === cleaned || d.secondaryImei === cleaned) ?? list[0];
      if (match) {
        setFoundDeviceHint(match);
        setSku(match.sku);
        setOrigin('store_sold');
        toast.success(`Tìm thấy máy từng bán tại cửa hàng (${match.sku}) — hệ thống sẽ tái sử dụng định danh IMEI và bảo toàn lịch sử.`);
      } else {
        setOrigin('external');
        toast.info('IMEI chưa có trong hệ thống — chuyển sang chế độ Máy khách bên ngoài (external).');
      }
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setLookingUpImei(false);
    }
  };

  const handleCreateTradeIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!imei.trim()) errs.imei = 'IMEI thiết bị là bắt buộc.';
    if (!sku.trim()) errs.sku = 'Vui lòng chọn hoặc nhập mã SKU.';
    if (!customerName.trim()) errs.customerName = 'Tên khách hàng là bắt buộc.';
    if (!customerPhone.trim()) errs.customerPhone = 'Số điện thoại là bắt buộc.';
    const bat = Number(batteryHealth);
    if (Number.isNaN(bat) || bat < 0 || bat > 100) errs.batteryHealth = 'Pin phải từ 0 đến 100%.';
    const priceDigits = proposedPrice.replace(/[^\d]/g, '');
    if (!priceDigits || BigInt(priceDigits) <= 0n) errs.proposedPrice = 'Giá đề xuất phải lớn hơn 0đ.';

    if (Object.keys(errs).length > 0) {
      setCreateErrors(errs);
      return;
    }

    setCreating(true);
    setCreateErrors({});
    try {
      const replacedParts = replacedPartsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await api.post('/trade-ins', {
        branchId: 'CN01',
        origin,
        imei: imei.trim(),
        sku: sku.trim().toUpperCase(),
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        proposedPrice: priceDigits,
        inspection: {
          batteryHealth: bat,
          screen: screenCond.trim(),
          body: bodyCond.trim(),
          faceId,
          functionalityOk,
          replacedParts,
          notes: inspectionNotes.trim() || undefined,
        },
      });
      const created: TradeInDTO = res.data?.data ?? res.data;
      toast.success(`Đã lập phiếu kiểm định thu cũ ${created.code}`);
      setCreateOpen(false);
      setImei('');
      setFoundDeviceHint(null);
      setCustomerName('');
      setCustomerPhone('');
      setReplacedPartsText('');
      setInspectionNotes('');
      await loadTradeIns();
    } catch (err) {
      const parsed = parseApiError(err);
      if (parsed.fieldErrors) setCreateErrors(parsed.fieldErrors);
      toast.error(parsed.message);
    } finally {
      setCreating(false);
    }
  };

  const executeApprove = async () => {
    if (!approveTarget) return;
    const digits = approvedPriceInput.replace(/[^\d]/g, '');
    if (!digits || BigInt(digits) <= 0n) {
      toast.error('Giá duyệt thu mua phải lớn hơn 0đ.');
      setApproveConfirmOpen(false);
      return;
    }
    setApproving(true);
    try {
      await api.post(`/trade-ins/${approveTarget._id}/approve`, {
        approvedPrice: digits,
      });
      setApproveConfirmOpen(false);
      setApproveTarget(null);
      toast.success(`Quản lý đã duyệt thu cũ ${approveTarget.code} với giá ${formatVnd(digits)}`);
      await loadTradeIns();
    } catch (err) {
      setApproveConfirmOpen(false);
      toast.error(parseApiError(err).message);
    } finally {
      setApproving(false);
    }
  };

  const executePurchase = async () => {
    if (!purchaseTarget) return;
    setPurchasing(true);
    try {
      await api.post(
        `/trade-ins/${purchaseTarget._id}/purchase`,
        {
          linkedOrderId: linkedOrderId.trim() || undefined,
        },
        withIdempotency(purchaseIdemKey),
      );
      setPurchaseConfirmOpen(false);
      setPurchaseTarget(null);
      setLinkedOrderId('');
      setPurchaseIdemKey(generateIdempotencyKey('tradein_buy'));
      toast.success(
        `Đã hoàn tất thu mua ${purchaseTarget.code}! Máy được đưa vào khu Cách ly (quarantined) và cập nhật giá vốn mới.`,
      );
      await loadTradeIns();
    } catch (err) {
      setPurchaseConfirmOpen(false);
      toast.error(parseApiError(err).message);
    } finally {
      setPurchasing(false);
    }
  };

  const executeResaleApprove = async () => {
    if (!resaleTarget) return;
    const digits = resalePriceInput.replace(/[^\d]/g, '');
    if (!digits || BigInt(digits) <= 0n) {
      toast.error('Giá tái bán phải lớn hơn 0đ.');
      setResaleConfirmOpen(false);
      return;
    }
    setResaling(true);
    try {
      await api.post(`/trade-ins/${resaleTarget._id}/resale-approve`, {
        resalePrice: digits,
        conditionGrade: resaleGrade,
      });
      setResaleConfirmOpen(false);
      setResaleTarget(null);
      toast.success(
        `Đã duyệt tái bán ${resaleTarget.code}! Thiết bị chuyển quarantined → available và giữ nguyên lịch sử vòng đời cũ.`,
      );
      await loadTradeIns();
    } catch (err) {
      setResaleConfirmOpen(false);
      toast.error(parseApiError(err).message);
    } finally {
      setResaling(false);
    }
  };

  if (!canAccess) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Không có quyền truy cập Thu cũ đổi mới"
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
            Thu cũ đổi mới (Trade-In Lifecycle)
          </h1>
          <p className="text-sm text-[#6e6e73]">
            Tái sử dụng định danh IMEI, kiểm định nhúng linh hoạt, cách ly trước tái bán và tách riêng dòng tiền chi thu cũ.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadTradeIns()}
            className="sk-btn sk-btn-secondary-neutral min-h-[44px]"
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            Làm mới
          </button>
          {canInspect && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="sk-btn sk-btn-primary min-h-[44px]"
            >
              <Plus className="size-4" aria-hidden="true" />
              Tạo phiếu kiểm định thu cũ
            </button>
          )}
        </div>
      </div>

      {/* 4-Step Pipeline Showcase */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            step: 'Bước 1',
            title: 'Kiểm định & Định giá',
            desc: 'Tách máy bán từ cửa hàng & máy ngoài; lưu checklist pin, màn hình, FaceID.',
            icon: ClipboardList,
          },
          {
            step: 'Bước 2',
            title: 'Quản lý duyệt giá',
            desc: 'Phân tách Maker-Checker: người kiểm định không tự duyệt phiếu mình lập.',
            icon: CheckCircle2,
          },
          {
            step: 'Bước 3',
            title: 'Thu mua → Cách ly',
            desc: 'Idempotent purchase: tái sử dụng IMEI vào quarantined, cập nhật currentCost.',
            icon: Banknote,
          },
          {
            step: 'Bước 4',
            title: 'Duyệt tái bán',
            desc: 'Chuyển quarantined → available, bảo toàn toàn bộ lịch sử bán trước.',
            icon: Store,
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.step}
              className="rounded-[20px] bg-white p-4 shadow-[2px_4px_12px_rgba(0,0,0,0.05)] flex items-start gap-3"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#f5f5f7] text-[#0071e3]">
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <div>
                <p className="text-[11px] font-semibold uppercase text-[#0071e3]">{item.step}</p>
                <p className="text-sm font-semibold text-[#1d1d1f]">{item.title}</p>
                <p className="mt-0.5 text-xs text-[#6e6e73] leading-snug">{item.desc}</p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Status Filter Bar */}
      <div className="rounded-[24px] bg-white p-4 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] flex flex-wrap items-center gap-2">
        {(['', 'inspected', 'quoted', 'approved', 'purchased', 'resale_ready', 'rejected', 'cancelled'] as const).map(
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
              {st ? TRADE_IN_STATUS_LABEL[st] : 'Tất cả'}
            </button>
          ),
        )}
      </div>

      {/* Records List */}
      {loading ? (
        <PageSkeleton variant="table" />
      ) : error ? (
        <ErrorState
          title="Không thể tải danh sách thu cũ"
          message={error}
          onRetry={() => void loadTradeIns()}
        />
      ) : records.length === 0 ? (
        <EmptyState
          icon={<Sparkles className="size-6" aria-hidden="true" />}
          title="Chưa có phiếu thu cũ đổi mới"
          description="Tạo phiếu kiểm định để định giá máy khách mang tới thu cũ."
          action={
            canInspect ? (
              <button type="button" onClick={() => setCreateOpen(true)} className="sk-btn sk-btn-primary">
                Tạo phiếu kiểm định
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          {records.map((rec) => {
            const isSameMaker = rec.inspectedBy === user._id;
            return (
              <div
                key={rec._id}
                className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-base font-semibold text-[#1d1d1f]">
                        {rec.code}
                      </span>
                      <StatusBadge status={rec.status} domain="trade_in" />
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          rec.origin === 'store_sold'
                            ? 'bg-[#e8f2fc] text-[#0066cc]'
                            : 'bg-[#f2ecfb] text-[#5c2d91]'
                        }`}
                      >
                        {rec.origin === 'store_sold' ? 'Máy bán tại cửa hàng' : 'Máy khách bên ngoài'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#6e6e73]">
                      Khách: <strong className="text-[#1d1d1f]">{rec.customerName}</strong> ({rec.customerPhone}) ·
                      SKU: <strong className="font-mono text-[#1d1d1f]">{rec.sku}</strong> · IMEI:{' '}
                      {rec.deviceId ? (
                        <Link
                          to={`/dashboard/devices/${rec.deviceId}`}
                          className="font-mono font-semibold text-[#0066cc] hover:underline no-underline"
                        >
                          {rec.imei}
                        </Link>
                      ) : (
                        <strong className="font-mono text-[#1d1d1f]">{rec.imei}</strong>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-4 text-right text-xs">
                    <div>
                      <p className="text-[#6e6e73]">Giá đề xuất</p>
                      <p className="text-sm font-semibold text-[#1d1d1f]">{formatVnd(rec.proposedPrice)}</p>
                    </div>
                    {rec.approvedPrice && (
                      <div>
                        <p className="text-[#6e6e73]">Giá duyệt mua</p>
                        <p className="text-sm font-semibold text-[#008009]">
                          {formatVnd(rec.approvedPrice)}
                        </p>
                      </div>
                    )}
                    {rec.resalePrice && (
                      <div>
                        <p className="text-[#6e6e73]">Giá tái bán</p>
                        <p className="text-sm font-semibold text-[#0066cc]">
                          {formatVnd(rec.resalePrice)}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Inspection Document Embedded Snapshot */}
                <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-[#f5f5f7] p-3.5 text-xs sm:grid-cols-5">
                  <div>
                    <span className="text-[#6e6e73]">Pin</span>
                    <p className="font-semibold text-[#1d1d1f]">{rec.inspection.batteryHealth}%</p>
                  </div>
                  <div>
                    <span className="text-[#6e6e73]">Màn hình</span>
                    <p className="font-medium text-[#1d1d1f]">{rec.inspection.screen}</p>
                  </div>
                  <div>
                    <span className="text-[#6e6e73]">Ngoại hình</span>
                    <p className="font-medium text-[#1d1d1f]">{rec.inspection.body}</p>
                  </div>
                  <div>
                    <span className="text-[#6e6e73]">FaceID / Chức năng</span>
                    <p className="font-medium text-[#1d1d1f]">
                      {rec.inspection.faceId ? 'FaceID OK' : 'Lỗi FaceID'} ·{' '}
                      {rec.inspection.functionalityOk ? 'Đạt' : 'Cần sửa'}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#6e6e73]">Linh kiện thay thế</span>
                    <p className="font-medium text-[#1d1d1f]">
                      {rec.inspection.replacedParts?.length
                        ? rec.inspection.replacedParts.join(', ')
                        : 'Nguyên bản'}
                    </p>
                  </div>
                </div>

                {/* Workflow Actions */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <span className="text-[11px] text-[#6e6e73]">
                    Lập lúc {formatDateTimeVN(rec.createdAt)}
                    {rec.purchasedAt ? ` · Thu mua lúc ${formatDateTimeVN(rec.purchasedAt)}` : ''}
                  </span>

                  <div className="flex flex-wrap items-center gap-2">
                    {/* Step 2: Manager Approve */}
                    {(rec.status === 'inspected' || rec.status === 'quoted') && canApprove && (
                      <button
                        type="button"
                        onClick={() => {
                          setApproveTarget(rec);
                          setApprovedPriceInput(rec.proposedPrice);
                        }}
                        className="sk-btn sk-btn-primary py-2 text-xs"
                      >
                        Bước 2: Quản lý duyệt giá
                        {isSameMaker ? ' (Cảnh báo Maker-Checker)' : ''}
                      </button>
                    )}

                    {/* Step 3: Purchase into Quarantine */}
                    {rec.status === 'approved' && canPurchase && (
                      <button
                        type="button"
                        onClick={() => {
                          setPurchaseTarget(rec);
                          setPurchaseIdemKey(generateIdempotencyKey('tradein_buy'));
                        }}
                        className="sk-btn sk-btn-primary py-2 text-xs"
                      >
                        Bước 3: Chi thu mua → Khu cách ly
                      </button>
                    )}

                    {/* Step 4: Approve Resale */}
                    {rec.status === 'purchased' && canApprove && (
                      <button
                        type="button"
                        onClick={() => {
                          setResaleTarget(rec);
                          const base = BigInt((rec.approvedPrice || rec.proposedPrice).replace(/[^\d]/g, '') || '0');
                          setResalePriceInput((base + 2500000n).toString());
                        }}
                        className="sk-btn sk-btn-primary py-2 text-xs"
                      >
                        Bước 4: Duyệt tái bán (Cách ly → Khả dụng)
                      </button>
                    )}

                    {rec.deviceId && (
                      <Link
                        to={`/dashboard/devices/${rec.deviceId}`}
                        className="sk-btn sk-btn-secondary py-2 text-xs"
                      >
                        Xem timeline IMEI
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          <div className="overflow-hidden rounded-[22px] bg-white shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
            <PaginationBar
              page={page}
              pageSize={pageSize}
              total={total}
              hasNext={hasNext}
              unitLabel="phiếu thu cũ"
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

      {/* STEP 1 MODAL: CREATE INSPECTION & QUOTE */}
      {createOpen && (
        <div
          className="fixed inset-0 z-[9990] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ti-create-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !creating) setCreateOpen(false);
          }}
        >
          <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-[28px] bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="ti-create-title" className="text-xl font-semibold text-[#1d1d1f]">
                Bước 1: Kiểm định & Định giá thu cũ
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

            <form onSubmit={handleCreateTradeIn} className="space-y-4">
              {/* Origin Selector */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setOrigin('store_sold')}
                  className={`min-h-[44px] rounded-xl border text-xs font-semibold cursor-pointer ${
                    origin === 'store_sold'
                      ? 'border-[#0071e3] bg-[#e8f2fc] text-[#0066cc]'
                      : 'border-[#d2d2d7] bg-white text-[#424245]'
                  }`}
                >
                  Máy từng bán tại cửa hàng (store_sold)
                </button>
                <button
                  type="button"
                  onClick={() => setOrigin('external')}
                  className={`min-h-[44px] rounded-xl border text-xs font-semibold cursor-pointer ${
                    origin === 'external'
                      ? 'border-[#0071e3] bg-[#e8f2fc] text-[#0066cc]'
                      : 'border-[#d2d2d7] bg-white text-[#424245]'
                  }`}
                >
                  Máy khách mua ngoài (external)
                </button>
              </div>

              {/* IMEI + Lookup */}
              <div>
                <label htmlFor="ti-imei" className="block text-xs font-medium text-[#424245] mb-1">
                  IMEI 15 số *
                </label>
                <div className="flex gap-2">
                  <input
                    id="ti-imei"
                    type="text"
                    value={imei}
                    onChange={(e) => setImei(e.target.value)}
                    aria-invalid={Boolean(createErrors.imei)}
                    placeholder="Nhập 15 chữ số IMEI..."
                    className="flex-1 min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm font-mono"
                  />
                  <button
                    type="button"
                    disabled={lookingUpImei || !imei.trim()}
                    onClick={() => void handleLookupStoreDevice()}
                    className="sk-btn sk-btn-secondary min-h-[44px]"
                  >
                    <Search className="size-4" aria-hidden="true" />
                    {lookingUpImei ? 'Đang tra...' : 'Kiểm tra IMEI'}
                  </button>
                </div>
                {createErrors.imei && <p className="mt-1 text-xs text-[#e30000]">{createErrors.imei}</p>}
                {foundDeviceHint && (
                  <p className="mt-1 text-xs text-[#008009]">
                    Tìm thấy device cũ: SKU {foundDeviceHint.sku} (trạng thái: {foundDeviceHint.status}). Lịch sử sẽ được bảo toàn khi thu mua.
                  </p>
                )}
              </div>

              {/* SKU & Customer */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="ti-sku" className="block text-xs font-medium text-[#424245] mb-1">
                    SKU sản phẩm *
                  </label>
                  <select
                    id="ti-sku"
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    aria-invalid={Boolean(createErrors.sku)}
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs"
                  >
                    <option value="">-- Chọn SKU --</option>
                    {skus.map((s) => (
                      <option key={s.sku} value={s.sku}>
                        {s.sku} — {s.productName} ({s.color})
                      </option>
                    ))}
                  </select>
                  {createErrors.sku && <p className="mt-1 text-xs text-[#e30000]">{createErrors.sku}</p>}
                </div>
                <div>
                  <label htmlFor="ti-cname" className="block text-xs font-medium text-[#424245] mb-1">
                    Tên khách hàng *
                  </label>
                  <input
                    id="ti-cname"
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    aria-invalid={Boolean(createErrors.customerName)}
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                  />
                  {createErrors.customerName && (
                    <p className="mt-1 text-xs text-[#e30000]">{createErrors.customerName}</p>
                  )}
                </div>
                <div>
                  <label htmlFor="ti-cphone" className="block text-xs font-medium text-[#424245] mb-1">
                    SĐT khách hàng *
                  </label>
                  <input
                    id="ti-cphone"
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    aria-invalid={Boolean(createErrors.customerPhone)}
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                  />
                  {createErrors.customerPhone && (
                    <p className="mt-1 text-xs text-[#e30000]">{createErrors.customerPhone}</p>
                  )}
                </div>
              </div>

              {/* Embedded Inspection Checklist */}
              <div className="rounded-2xl bg-[#f5f5f7] p-4 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#424245]">
                  Phiếu kiểm định kỹ thuật nhúng (Embedded Inspection Document)
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label htmlFor="ti-bat" className="block text-xs text-[#6e6e73] mb-1">
                      Dung lượng Pin (%)
                    </label>
                    <input
                      id="ti-bat"
                      type="number"
                      min={0}
                      max={100}
                      value={batteryHealth}
                      onChange={(e) => setBatteryHealth(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                    />
                    {createErrors.batteryHealth && (
                      <p className="mt-1 text-xs text-[#e30000]">{createErrors.batteryHealth}</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="ti-screen" className="block text-xs text-[#6e6e73] mb-1">
                      Tình trạng màn hình
                    </label>
                    <input
                      id="ti-screen"
                      type="text"
                      value={screenCond}
                      onChange={(e) => setScreenCond(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="ti-body" className="block text-xs text-[#6e6e73] mb-1">
                      Tình trạng khung vỏ
                    </label>
                    <input
                      id="ti-body"
                      type="text"
                      value={bodyCond}
                      onChange={(e) => setBodyCond(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-5 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1d1d1f] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={faceId}
                      onChange={(e) => setFaceId(e.target.checked)}
                    />
                    FaceID / Sinh trắc học hoạt động bình thường
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1d1d1f] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={functionalityOk}
                      onChange={(e) => setFunctionalityOk(e.target.checked)}
                    />
                    Mọi chức năng (loa, mic, camera, sóng) đạt chuẩn
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="ti-parts" className="block text-xs text-[#6e6e73] mb-1">
                      Linh kiện đã thay (cách nhau bằng dấu phẩy)
                    </label>
                    <input
                      id="ti-parts"
                      type="text"
                      value={replacedPartsText}
                      onChange={(e) => setReplacedPartsText(e.target.value)}
                      placeholder="Để trống nếu nguyên zin"
                      className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="ti-notes" className="block text-xs text-[#6e6e73] mb-1">
                      Ghi chú kiểm định
                    </label>
                    <input
                      id="ti-notes"
                      type="text"
                      value={inspectionNotes}
                      onChange={(e) => setInspectionNotes(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="ti-price" className="block text-xs font-medium text-[#424245] mb-1">
                  Giá đề xuất thu mua (VND) *
                </label>
                <input
                  id="ti-price"
                  type="number"
                  min={1000}
                  step={50000}
                  value={proposedPrice}
                  onChange={(e) => setProposedPrice(e.target.value)}
                  aria-invalid={Boolean(createErrors.proposedPrice)}
                  className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm font-semibold"
                />
                <p className="mt-1 text-xs text-[#6e6e73]">
                  Hiển thị: <strong>{formatVnd(proposedPrice)}</strong>
                </p>
                {createErrors.proposedPrice && (
                  <p className="text-xs text-[#e30000]">{createErrors.proposedPrice}</p>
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
                  {creating ? 'Đang tạo...' : 'Lưu phiếu kiểm định'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* STEP 2 MODAL: MANAGER APPROVE */}
      {approveTarget && (
        <div
          className="fixed inset-0 z-[9980] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ti-approve-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !approving) setApproveTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-[28px] bg-white p-6 shadow-xl space-y-4">
            <h2 id="ti-approve-title" className="text-lg font-semibold text-[#1d1d1f]">
              Bước 2: Quản lý duyệt giá thu cũ ({approveTarget.code})
            </h2>
            {approveTarget.inspectedBy === user._id && (
              <div className="rounded-xl bg-[#fdecec] p-3 text-xs text-[#c40000] flex items-start gap-2">
                <AlertTriangle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Quy tắc Maker-Checker: Bạn là người lập phiếu kiểm định này nên hệ thống sẽ chặn tự phê duyệt.
                </span>
              </div>
            )}
            <div>
              <label htmlFor="ti-app-price" className="block text-xs font-medium text-[#424245] mb-1">
                Giá duyệt thu mua chính thức (VND)
              </label>
              <input
                id="ti-app-price"
                type="number"
                min={1000}
                value={approvedPriceInput}
                onChange={(e) => setApprovedPriceInput(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm font-semibold"
              />
              <p className="mt-1 text-xs text-[#6e6e73]">
                Giá đề xuất ban đầu: {formatVnd(approveTarget.proposedPrice)} → Duyệt:{' '}
                <strong>{formatVnd(approvedPriceInput)}</strong>
              </p>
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

      {/* STEP 3 MODAL: PURCHASE INTO QUARANTINE */}
      {purchaseTarget && (
        <div
          className="fixed inset-0 z-[9980] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ti-purchase-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !purchasing) setPurchaseTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-[28px] bg-white p-6 shadow-xl space-y-4">
            <h2 id="ti-purchase-title" className="text-lg font-semibold text-[#1d1d1f]">
              Bước 3: Chi tiền thu mua & Nhập khu cách ly
            </h2>
            <p className="text-xs text-[#424245] leading-relaxed">
              Thao tác dùng khóa chống trùng <code>{purchaseIdemKey.slice(-8)}</code>: ghi nhận chi thu cũ{' '}
              <strong>{formatVnd(purchaseTarget.approvedPrice || purchaseTarget.proposedPrice)}</strong>{' '}
              (tách biệt hoàn toàn khỏi doanh số bán & hoàn tiền), tạo/tái sử dụng thiết bị vào trạng thái{' '}
              <strong>quarantined</strong>, cập nhật giá vốn mới và thêm sự kiện <code>trade_in</code>.
            </p>
            <div>
              <label htmlFor="ti-linked-ord" className="block text-xs font-medium text-[#424245] mb-1">
                ID đơn mua máy mới liên kết (tùy chọn — nếu khách đổi máy)
              </label>
              <input
                id="ti-linked-ord"
                type="text"
                value={linkedOrderId}
                onChange={(e) => setLinkedOrderId(e.target.value)}
                placeholder="ObjectId đơn mới (không sửa đơn cũ)"
                className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-xs font-mono"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPurchaseTarget(null)}
                className="sk-btn sk-btn-secondary-neutral"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => setPurchaseConfirmOpen(true)}
                className="sk-btn sk-btn-primary"
              >
                Xác nhận chi & nhập cách ly
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 4 MODAL: APPROVE RESALE */}
      {resaleTarget && (
        <div
          className="fixed inset-0 z-[9980] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ti-resale-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !resaling) setResaleTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-[28px] bg-white p-6 shadow-xl space-y-4">
            <h2 id="ti-resale-title" className="text-lg font-semibold text-[#1d1d1f]">
              Bước 4: Duyệt tái bán ({resaleTarget.code})
            </h2>
            <p className="text-xs text-[#424245]">
              Chuyển thiết bị IMEI <strong className="font-mono">{resaleTarget.imei}</strong> từ{' '}
              <strong>quarantined → available</strong>, tăng tồn khả dụng đúng 1 chiếc và bảo toàn toàn bộ lịch sử vòng đời trước.
            </p>
            <div>
              <label htmlFor="ti-resale-grade" className="block text-xs font-medium text-[#424245] mb-1">
                Phân hạng máy cũ
              </label>
              <select
                id="ti-resale-grade"
                value={resaleGrade}
                onChange={(e) => setResaleGrade(e.target.value as 'like_new' | 'good' | 'fair')}
                className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
              >
                <option value="like_new">Như mới (Like New 99%)</option>
                <option value="good">Tốt (Good 95-98%)</option>
                <option value="fair">Khá (Fair &lt;95%)</option>
              </select>
            </div>
            <div>
              <label htmlFor="ti-resale-price" className="block text-xs font-medium text-[#424245] mb-1">
                Giá niêm yết tái bán (VND)
              </label>
              <input
                id="ti-resale-price"
                type="number"
                min={1000}
                value={resalePriceInput}
                onChange={(e) => setResalePriceInput(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm font-semibold"
              />
              <p className="mt-1 text-xs text-[#6e6e73]">
                Giá vốn thu mua: {formatVnd(resaleTarget.approvedPrice || resaleTarget.proposedPrice)} → Tái bán:{' '}
                <strong>{formatVnd(resalePriceInput)}</strong>
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResaleTarget(null)}
                className="sk-btn sk-btn-secondary-neutral"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => setResaleConfirmOpen(true)}
                className="sk-btn sk-btn-primary"
              >
                Duyệt đưa vào kho bán
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modals */}
      <ConfirmActionModal
        open={approveConfirmOpen}
        title="Xác nhận duyệt giá thu cũ"
        description={`Duyệt phiếu ${approveTarget?.code} cho máy IMEI ${approveTarget?.imei}.`}
        affectedCount={1}
        affectedUnit="thiết bị"
        affectedAmountVnd={approvedPriceInput}
        pending={approving}
        onConfirm={() => void executeApprove()}
        onClose={() => setApproveConfirmOpen(false)}
      />

      <ConfirmActionModal
        open={purchaseConfirmOpen}
        title="Xác nhận thu mua vào khu cách ly"
        description={`Chi thu mua cho phiếu ${purchaseTarget?.code}. Thiết bị sẽ chuyển sang quyền sở hữu cửa hàng ở khu Cách ly (quarantined).`}
        affectedCount={1}
        affectedUnit="thiết bị vào cách ly"
        affectedAmountVnd={purchaseTarget?.approvedPrice || purchaseTarget?.proposedPrice}
        pending={purchasing}
        onConfirm={() => void executePurchase()}
        onClose={() => setPurchaseConfirmOpen(false)}
      />

      <ConfirmActionModal
        open={resaleConfirmOpen}
        title="Xác nhận duyệt tái bán thiết bị"
        description={`Chuyển thiết bị IMEI ${resaleTarget?.imei} từ Khu cách ly sang Khả dụng để bán lại.`}
        affectedCount={1}
        affectedUnit="thiết bị sẵn sàng bán"
        affectedAmountVnd={resalePriceInput}
        pending={resaling}
        onConfirm={() => void executeResaleApprove()}
        onClose={() => setResaleConfirmOpen(false)}
      />
    </div>
  );
}

export default TradeInsPage;
