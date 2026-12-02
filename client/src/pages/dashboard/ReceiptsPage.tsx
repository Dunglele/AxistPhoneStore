import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Plus,
  RefreshCw,
  ScanBarcode,
} from 'lucide-react';
import { api, parseApiError, withIdempotency } from '../../api/client';
import type {
  GoodsReceiptDTO,
  PurchaseOrderDTO,
  UserDTO,
} from '../../contracts/types';
import { hasPermission, ROLE_LABELS } from '../../contracts/permissions';
import {
  formatDateTimeVN,
  formatVnd,
  generateIdempotencyKey,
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

interface LocationItem {
  code: string;
  name: string;
  kind?: string;
}

interface ReceiptLineDraft {
  sku: string;
  productName?: string;
  trackingMode: 'serialized' | 'bulk';
  orderedQty: number;
  receivedQty: number;
  remainingQty: number;
  unitCost: string;
  // For serialized
  imeiText: string;
  quickScan: string;
  // For bulk
  bulkQty: string;
}

interface ParsedImeiToken {
  lineIndex: number; // 1-based within SKU textarea
  value: string;
  error: string | null;
}

function parseRawImeis(rawText: string): Array<{ lineIndex: number; value: string }> {
  const result: Array<{ lineIndex: number; value: string }> = [];
  const rawLines = rawText.split(/\r?\n/);
  rawLines.forEach((line, idx) => {
    const tokens = line
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    tokens.forEach((tok) => {
      result.push({ lineIndex: idx + 1, value: tok });
    });
  });
  return result;
}

export function ReceiptsPage() {
  const { user } = useOutletContext<{ user: UserDTO }>();
  const [searchParams] = useSearchParams();
  const initialPoParam = searchParams.get('poId') ?? '';

  const canPost =
    hasPermission(user, 'receipts:post') || hasPermission(user, 'inventory:write');
  const canAccess = canPost || hasPermission(user, 'purchasing:approve');

  const [activeTab, setActiveTab] = useState<'create' | 'history'>(canPost ? 'create' : 'history');
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize, setHistoryPageSize] = useState(10);
  const [receipts, setReceipts] = useState<GoodsReceiptDTO[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrderDTO[]>([]);
  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Selected PO & draft lines
  const [selectedPoId, setSelectedPoId] = useState(initialPoParam);
  const [locationId, setLocationId] = useState('CN01-KHO-BAN');
  const [lineDrafts, setLineDrafts] = useState<ReceiptLineDraft[]>([]);
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey('gr'));

  // Submit & Confirm Modal
  const [serverError, setServerError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [posting, setPosting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [grRes, poRes, locRes] = await Promise.all([
        api.get('/goods-receipts', { params: { limit: 50 } }),
        api.get('/purchase-orders', { params: { limit: 100 } }),
        api.get('/locations', { params: { branchId: 'CN01' } }).catch(() => ({ data: { data: [] } })),
      ]);

      const grList = Array.isArray(grRes.data?.data) ? (grRes.data.data as GoodsReceiptDTO[]) : [];
      const poList = Array.isArray(poRes.data?.data) ? (poRes.data.data as PurchaseOrderDTO[]) : [];
      const locList = Array.isArray(locRes.data?.data) ? (locRes.data.data as LocationItem[]) : [];

      setReceipts(grList);
      setPurchaseOrders(poList);
      setLocations(locList);
      if (locList.length > 0) {
        const salesFloor = locList.find((l) => l.kind === 'sales_floor') ?? locList[0];
        setLocationId((prev) => (prev && locList.some((l) => l.code === prev) ? prev : salesFloor.code));
      }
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

  const receivablePOs = useMemo(
    () =>
      purchaseOrders.filter(
        (po) => po.status === 'approved' || po.status === 'partially_received',
      ),
    [purchaseOrders],
  );

  // Sync selected PO to line drafts
  useEffect(() => {
    if (!selectedPoId && receivablePOs.length > 0) {
      setSelectedPoId(receivablePOs[0]._id);
      return;
    }
    const po = receivablePOs.find((p) => p._id === selectedPoId);
    if (!po) {
      setLineDrafts([]);
      return;
    }
    setLineDrafts(
      po.lines
        .map((l) => {
          const remainingQty = Math.max(0, l.orderedQty - l.receivedQty);
          return {
            sku: l.sku,
            productName: l.productName,
            trackingMode: l.trackingMode,
            orderedQty: l.orderedQty,
            receivedQty: l.receivedQty,
            remainingQty,
            unitCost: l.expectedCost,
            imeiText: '',
            quickScan: '',
            bulkQty: '0',
          };
        })
        .filter((l) => l.remainingQty > 0),
    );
    setServerError(null);
    setIdempotencyKey(generateIdempotencyKey('gr'));
  }, [selectedPoId, receivablePOs]);

  // Real-time batch IMEI validation across ALL lines in this receipt!
  const validation = useMemo(() => {
    const globalSeen = new Map<string, { sku: string; lineIndex: number }>();
    const perLineTokens: Record<string, ParsedImeiToken[]> = {};
    const perLineErrors: Record<string, string[]> = {};

    let totalUnits = 0;
    let totalCost = 0n;
    let hasAnyError = false;

    for (const line of lineDrafts) {
      const errs: string[] = [];

      if (!/^\d+$/.test(line.unitCost.trim())) {
        errs.push('Đơn giá nhập phải là số nguyên VND không âm.');
      }
      const unitCostBig = /^\d+$/.test(line.unitCost.trim()) ? BigInt(line.unitCost.trim()) : 0n;

      if (line.trackingMode === 'serialized') {
        const rawTokens = parseRawImeis(line.imeiText);
        const parsedTokens: ParsedImeiToken[] = [];

        rawTokens.forEach((tok) => {
          let tokErr: string | null = null;
          if (!/^\d{15}$/.test(tok.value)) {
            tokErr = `Dòng #${tok.lineIndex}: "${tok.value}" không đúng chuẩn IMEI 15 chữ số.`;
          } else if (globalSeen.has(tok.value)) {
            const first = globalSeen.get(tok.value)!;
            tokErr =
              first.sku === line.sku
                ? `Dòng #${tok.lineIndex}: IMEI ${tok.value} bị quét lặp (trùng với dòng #${first.lineIndex}).`
                : `Dòng #${tok.lineIndex}: IMEI ${tok.value} trùng với SKU ${first.sku} (dòng #${first.lineIndex}).`;
          } else {
            globalSeen.set(tok.value, { sku: line.sku, lineIndex: tok.lineIndex });
          }

          if (tokErr) errs.push(tokErr);
          parsedTokens.push({ lineIndex: tok.lineIndex, value: tok.value, error: tokErr });
        });

        if (rawTokens.length > line.remainingQty) {
          errs.push(
            `Vượt quá số lượng còn lại được phép nhận (${rawTokens.length}/${line.remainingQty}).`,
          );
        }

        perLineTokens[line.sku] = parsedTokens;
        totalUnits += rawTokens.length;
        totalCost += BigInt(rawTokens.length) * unitCostBig;
      } else {
        const qty = Number.parseInt(line.bulkQty || '0', 10);
        if (Number.isNaN(qty) || qty < 0) {
          errs.push('Số lượng nhập phải ≥ 0.');
        } else if (qty > line.remainingQty) {
          errs.push(`Số lượng nhập (${qty}) vượt quá số còn lại (${line.remainingQty}).`);
        } else {
          totalUnits += qty;
          totalCost += BigInt(qty) * unitCostBig;
        }
      }

      if (errs.length > 0) hasAnyError = true;
      perLineErrors[line.sku] = errs;
    }

    if (totalUnits > 200) {
      hasAnyError = true;
    }

    return {
      perLineTokens,
      perLineErrors,
      totalUnits,
      totalCost: totalCost.toString(),
      hasAnyError,
    };
  }, [lineDrafts]);

  function updateLine(sku: string, patch: Partial<ReceiptLineDraft>) {
    setLineDrafts((prev) => prev.map((l) => (l.sku === sku ? { ...l, ...patch } : l)));
  }

  function handleQuickScanAdd(line: ReceiptLineDraft) {
    const val = line.quickScan.trim();
    if (!val) return;
    const nextText = line.imeiText.trim() ? `${line.imeiText.trim()}\n${val}` : val;
    updateLine(line.sku, { imeiText: nextText, quickScan: '' });
  }

  function handleRequestConfirm() {
    setServerError(null);
    if (!selectedPoId) {
      toast.error('Vui lòng chọn đơn mua hàng cần nhập.');
      return;
    }
    if (validation.totalUnits <= 0) {
      toast.error('Vui lòng quét ít nhất 1 IMEI hoặc nhập số lượng > 0 trước khi ghi sổ.');
      return;
    }
    if (validation.totalUnits > 200) {
      toast.error('Mỗi phiếu nhập kho chỉ tối đa 200 thiết bị theo quy định lô nhập.');
      return;
    }
    if (validation.hasAnyError) {
      toast.error('Phiếu nhập còn IMEI lỗi hoặc bị trùng. Vui lòng xử lý trước khi ghi sổ.');
      return;
    }
    setConfirmOpen(true);
  }

  async function confirmPostReceipt() {
    if (!selectedPoId) return;

    const payloadLines = lineDrafts
      .map((line) => {
        if (line.trackingMode === 'serialized') {
          const imeis = (validation.perLineTokens[line.sku] ?? []).map((t) => t.value);
          if (imeis.length === 0) return null;
          return {
            sku: line.sku,
            quantity: imeis.length,
            imeis,
            unitCost: line.unitCost.trim(),
          };
        }
        const qty = Number.parseInt(line.bulkQty || '0', 10);
        if (!qty || qty <= 0) return null;
        return {
          sku: line.sku,
          quantity: qty,
          unitCost: line.unitCost.trim(),
        };
      })
      .filter(Boolean);

    if (payloadLines.length === 0) return;

    setPosting(true);
    setServerError(null);
    try {
      const { data } = await api.post(
        '/goods-receipts/post',
        {
          purchaseOrderId: selectedPoId,
          locationId,
          lines: payloadLines,
        },
        withIdempotency(idempotencyKey),
      );
      const code = data?.data?.code ?? 'PNK';
      toast.success(
        `Đã ghi sổ phiếu nhập kho ${code} thành công (${validation.totalUnits} đơn vị).`,
      );
      setConfirmOpen(false);
      setIdempotencyKey(generateIdempotencyKey('gr'));
      await loadData();
    } catch (err) {
      // Preserve all scanned IMEIs so warehouse staff never lose work!
      const parsed = parseApiError(err);
      setServerError(parsed.message);
      setConfirmOpen(false);
      toast.error(parsed.message);
    } finally {
      setPosting(false);
    }
  }

  if (!canAccess) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Bạn không có quyền Nhập kho IMEI"
          description="Cần quyền receipts:post hoặc inventory:write để ghi sổ phiếu nhập kho."
          roleLabel={ROLE_LABELS[user.role] ?? user.role}
        />
      </div>
    );
  }

  const selectedPo = receivablePOs.find((p) => p._id === selectedPoId) ?? null;

  return (
    <div className="space-y-6 px-4 lg:px-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#0071e3]">
            UI09 · Atomic Goods Receipt & IMEI Scanner
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#1d1d1f] sm:text-[28px]">
            Nhập kho & Quét lô IMEI
          </h1>
          <p className="mt-1 text-[15px] text-[#6e6e73]">
            Quét liên tiếp IMEI 15 số từ đơn mua đã duyệt. Toàn bộ phiếu được ghi sổ nguyên tử trong một MongoDB Transaction (sai 1 IMEI rollback cả phiếu).
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadData()}
          className="sk-btn sk-btn-secondary-neutral shrink-0"
        >
          <RefreshCw className="size-4" aria-hidden="true" />
          Làm mới
        </button>
      </div>

      {/* Tabs */}
      <div role="tablist" className="inline-flex rounded-full bg-[#e8e8ed] p-1">
        {canPost && (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'create'}
            onClick={() => setActiveTab('create')}
            className={`inline-flex items-center gap-2 rounded-full px-5 py-2 text-sm font-semibold cursor-pointer ${
              activeTab === 'create'
                ? 'bg-white text-[#1d1d1f] shadow-xs'
                : 'text-[#6e6e73] hover:text-[#1d1d1f]'
            }`}
          >
            <ScanBarcode className="size-4" aria-hidden="true" />
            Nhập hàng từ PO ({receivablePOs.length})
          </button>
        )}
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'history' || !canPost}
          onClick={() => setActiveTab('history')}
          className={`inline-flex items-center gap-2 rounded-full px-5 py-2 text-sm font-semibold cursor-pointer ${
            activeTab === 'history' || !canPost
              ? 'bg-white text-[#1d1d1f] shadow-xs'
              : 'text-[#6e6e73] hover:text-[#1d1d1f]'
          }`}
        >
          <ClipboardList className="size-4" aria-hidden="true" />
          Lịch sử phiếu nhập ({receipts.length})
        </button>
      </div>

      {loading ? (
        <PageSkeleton variant="table" />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadData()} />
      ) : activeTab === 'create' && canPost ? (
        receivablePOs.length === 0 ? (
          <EmptyState
            icon={<ScanBarcode className="size-7" aria-hidden="true" />}
            title="Không có đơn mua nào đang chờ nhập kho"
            description="Chỉ đơn mua ở trạng thái Đã duyệt (approved) hoặc Nhận một phần (partially_received) mới có thể lập phiếu nhập."
          />
        ) : (
          <div className="space-y-5">
            {serverError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl border border-[#e30000]/25 bg-[#fdecec] px-5 py-4 text-sm text-[#c40000]"
              >
                <AlertCircle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Ghi sổ phiếu nhập thất bại (đã rollback toàn bộ phiếu):</p>
                  <p className="mt-0.5">{serverError}</p>
                  <p className="mt-1 text-xs text-[#6e6e73]">
                    Danh sách IMEI bạn đã quét vẫn được giữ nguyên bên dưới để chỉnh sửa và thử lại.
                  </p>
                </div>
              </div>
            )}

            {/* PO & Location selector */}
            <div className="grid grid-cols-1 gap-4 rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] md:grid-cols-12">
              <div className="md:col-span-7">
                <label htmlFor="gr-po" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                  Chọn Đơn mua hàng (PO đã duyệt)
                </label>
                <select
                  id="gr-po"
                  value={selectedPoId}
                  onChange={(e) => setSelectedPoId(e.target.value)}
                  className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-white px-3.5 text-sm font-medium text-[#1d1d1f]"
                >
                  {receivablePOs.map((po) => (
                    <option key={po._id} value={po._id}>
                      {po.code} — {po.supplierName ?? 'NCC'} ({formatVnd(po.totalExpectedCost)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-5">
                <label htmlFor="gr-loc" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                  Vị trí kho tiếp nhận (Chi nhánh CN01)
                </label>
                {locations.length > 0 ? (
                  <select
                    id="gr-loc"
                    value={locationId}
                    onChange={(e) => setLocationId(e.target.value)}
                    className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-white px-3.5 text-sm text-[#1d1d1f]"
                  >
                    {locations.map((loc) => (
                      <option key={loc.code} value={loc.code}>
                        {loc.code} — {loc.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="gr-loc"
                    type="text"
                    value={locationId}
                    onChange={(e) => setLocationId(e.target.value.toUpperCase())}
                    className="h-11 w-full rounded-xl border border-[#d2d2d7] px-3.5 font-mono text-sm text-[#1d1d1f]"
                  />
                )}
              </div>

              {selectedPo && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e8e8ed] pt-3 text-xs text-[#6e6e73] md:col-span-12">
                  <span>
                    Trạng thái PO: <StatusBadge status={selectedPo.status} domain="po" />
                  </span>
                  <span className="font-mono text-[11px]">
                    Idempotency-Key: <strong className="text-[#1d1d1f]">{idempotencyKey}</strong>
                  </span>
                </div>
              )}
            </div>

            {/* Lines Scanner Cards */}
            <div className="space-y-4">
              {lineDrafts.map((line) => {
                const tokens = validation.perLineTokens[line.sku] ?? [];
                const lineErrs = validation.perLineErrors[line.sku] ?? [];
                const validCount = tokens.filter((t) => !t.error).length;

                return (
                  <section
                    key={line.sku}
                    className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-lg bg-[#f5f5f7] px-2.5 py-1 font-mono text-xs font-semibold text-[#1d1d1f]">
                            {line.sku}
                          </span>
                          <StatusBadge
                            label={
                              line.trackingMode === 'serialized'
                                ? 'Quét IMEI 15 số'
                                : 'Nhập theo số lượng (Bulk)'
                            }
                            tone={line.trackingMode === 'serialized' ? 'info' : 'neutral'}
                          />
                        </div>
                        <p className="mt-1.5 text-sm font-medium text-[#1d1d1f]">
                          {line.productName ?? line.sku}
                        </p>
                        <p className="text-xs text-[#6e6e73]">
                          Đã nhận: <strong>{line.receivedQty}</strong> / {line.orderedQty} ·{' '}
                          <span className="font-semibold text-[#0066cc]">
                            Còn lại tối đa: {line.remainingQty}
                          </span>
                        </p>
                      </div>

                      <div className="w-full sm:w-56">
                        <label className="mb-1 block text-xs font-semibold text-[#424245]">
                          Đơn giá vốn thực nhập (VND)
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={line.unitCost}
                          onChange={(e) => updateLine(line.sku, { unitCost: e.target.value })}
                          className="h-11 w-full rounded-xl border border-[#d2d2d7] px-3.5 text-sm font-semibold text-[#1d1d1f]"
                        />
                        <p className="mt-0.5 text-[11px] text-[#6e6e73]">
                          Hiển thị: {formatVnd(line.unitCost)}
                        </p>
                      </div>
                    </div>

                    {line.trackingMode === 'serialized' ? (
                      <div className="space-y-3">
                        {/* Quick single barcode scanner box */}
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={line.quickScan}
                            onChange={(e) => updateLine(line.sku, { quickScan: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleQuickScanAdd(line);
                              }
                            }}
                            placeholder="Quét máy đọc mã vạch IMEI 15 số rồi nhấn Enter..."
                            className="h-11 flex-1 rounded-xl border border-[#d2d2d7] bg-[#fafafc] px-3.5 font-mono text-sm text-[#1d1d1f] focus:border-[#0071e3] focus:bg-white focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleQuickScanAdd(line)}
                            className="sk-btn sk-btn-secondary shrink-0 px-4 text-xs"
                          >
                            <Plus className="size-4" aria-hidden="true" />
                            Thêm IMEI
                          </button>
                        </div>

                        {/* Multi-line batch paste/scan textarea */}
                        <div>
                          <div className="mb-1 flex items-center justify-between text-xs">
                            <span className="font-semibold text-[#424245]">
                              Danh sách IMEI (mỗi dòng hoặc dấu phẩy 1 IMEI 15 chữ số)
                            </span>
                            <span
                              className={`font-semibold ${
                                tokens.length > line.remainingQty
                                  ? 'text-[#e30000]'
                                  : 'text-[#008009]'
                              }`}
                            >
                              Đã quét: {tokens.length} / {line.remainingQty} ({validCount} hợp lệ)
                            </span>
                          </div>
                          <textarea
                            rows={4}
                            value={line.imeiText}
                            onChange={(e) => updateLine(line.sku, { imeiText: e.target.value })}
                            placeholder={'356789012345671\n356789012345672'}
                            className={`w-full rounded-2xl border p-3.5 font-mono text-sm text-[#1d1d1f] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20 ${
                              lineErrs.length > 0
                                ? 'border-[#e30000] bg-[#fdecec]/25'
                                : 'border-[#d2d2d7] bg-white focus:border-[#0071e3]'
                            }`}
                          />
                        </div>

                        {/* Real-time Token Status Pills */}
                        {tokens.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {tokens.map((t, i) => (
                              <span
                                key={`${t.lineIndex}-${t.value}-${i}`}
                                title={t.error ?? 'IMEI hợp lệ'}
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-mono text-xs font-medium ${
                                  t.error
                                    ? 'bg-[#fdecec] text-[#c40000] ring-1 ring-[#e30000]/30'
                                    : 'bg-[#e8f6ea] text-[#008009]'
                                }`}
                              >
                                <span className="text-[10px] opacity-70">#{t.lineIndex}</span>
                                {t.value}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="max-w-xs">
                        <label className="mb-1.5 block text-xs font-semibold text-[#424245]">
                          Số lượng thực nhận (tối đa {line.remainingQty})
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={line.remainingQty}
                          value={line.bulkQty}
                          onChange={(e) => updateLine(line.sku, { bulkQty: e.target.value })}
                          className={`h-11 w-full rounded-xl border px-3.5 text-sm font-semibold text-[#1d1d1f] ${
                            lineErrs.length > 0 ? 'border-[#e30000]' : 'border-[#d2d2d7]'
                          }`}
                        />
                      </div>
                    )}

                    {/* Exact Line Index Errors */}
                    {lineErrs.length > 0 && (
                      <div
                        role="alert"
                        className="rounded-2xl bg-[#fdecec] p-3.5 text-xs text-[#c40000] space-y-1"
                      >
                        {lineErrs.map((msg, i) => (
                          <p key={i} className="font-medium">
                            • {msg}
                          </p>
                        ))}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>

            {/* Sticky Submit Summary Bar */}
            <div className="sticky bottom-4 flex flex-col gap-3 rounded-[28px] bg-[#1d1d1f] p-5 text-white shadow-[2px_8px_24px_rgba(0,0,0,0.22)] sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs text-white/70">
                  Tổng số lượng ghi sổ:{' '}
                  <strong className="text-white">{validation.totalUnits} thiết bị / đơn vị</strong>
                </p>
                <p className="mt-0.5 text-xl font-semibold">
                  Tổng giá vốn nhập: {formatVnd(validation.totalCost)}
                </p>
              </div>
              <button
                type="button"
                disabled={posting || validation.totalUnits === 0 || validation.hasAnyError}
                onClick={handleRequestConfirm}
                className="sk-btn sk-btn-primary sk-btn-elevated shrink-0"
              >
                <CheckCircle2 className="size-5" aria-hidden="true" />
                Ghi sổ phiếu nhập kho
              </button>
            </div>
          </div>
        )
      ) : /* TAB 2: RECEIPTS HISTORY */
      receipts.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="size-7" aria-hidden="true" />}
          title="Chưa có phiếu nhập kho nào"
          description="Các phiếu nhập kho sau khi ghi sổ sẽ hiển thị tại đây cùng danh sách IMEI đã tạo."
        />
      ) : (
        <div className="space-y-4">
          {receipts
            .slice((Math.min(historyPage, Math.max(1, Math.ceil(receipts.length / historyPageSize))) - 1) * historyPageSize, Math.min(historyPage, Math.max(1, Math.ceil(receipts.length / historyPageSize))) * historyPageSize)
            .map((gr) => (
            <article
              key={gr._id}
              className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-base font-semibold text-[#1d1d1f]">
                      {gr.code}
                    </span>
                    <StatusBadge
                      status={gr.status}
                      label={gr.status === 'posted' ? 'Đã ghi sổ' : 'Nháp'}
                    />
                    {gr.purchaseOrderCode && (
                      <span className="rounded-lg bg-[#f5f5f7] px-2.5 py-0.5 font-mono text-xs text-[#424245]">
                        PO: {gr.purchaseOrderCode}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-[#6e6e73]">
                    Vị trí: {gr.branchId} / {gr.locationId} · Ghi sổ lúc{' '}
                    {formatDateTimeVN(gr.postedAt ?? gr.createdAt)}
                  </p>
                </div>
                <p className="text-lg font-semibold text-[#1d1d1f]">{formatVnd(gr.totalCost)}</p>
              </div>

              <div className="overflow-x-auto border-t border-[#e8e8ed] pt-3">
                <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#e8e8ed] text-[#6e6e73]">
                      <th className="pb-2 pr-3">SKU</th>
                      <th className="pb-2 pr-3 text-right">SL nhập</th>
                      <th className="pb-2 pr-3 text-right">Đơn giá nhập</th>
                      <th className="pb-2">IMEI / Serial đã ghi nhận</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e8e8ed]">
                    {gr.lines.map((line, i) => (
                      <tr key={`${line.sku}-${i}`}>
                        <td className="py-2.5 pr-3 font-mono font-semibold text-[#1d1d1f]">
                          {line.sku}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-semibold">{line.quantity}</td>
                        <td className="py-2.5 pr-3 text-right font-semibold">
                          {formatVnd(line.unitCost)}
                        </td>
                        <td className="py-2.5">
                          {line.imeis && line.imeis.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {line.imeis.map((imei) => (
                                <span
                                  key={imei}
                                  className="rounded bg-[#f5f5f7] px-2 py-0.5 font-mono text-[11px] text-[#1d1d1f]"
                                >
                                  {imei}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[#6e6e73]">Hàng quản lý theo số lượng</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>
          ))}
          <div className="overflow-hidden rounded-[22px] bg-white shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
            <PaginationBar
              page={Math.min(historyPage, Math.max(1, Math.ceil(receipts.length / historyPageSize)))}
              pageSize={historyPageSize}
              total={receipts.length}
              unitLabel="phiếu nhập kho"
              pageSizeOptions={[10, 20]}
              className="border-t-0 bg-white"
              onPageChange={setHistoryPage}
              onPageSizeChange={(next) => {
                setHistoryPageSize(next);
                setHistoryPage(1);
              }}
            />
          </div>
        </div>
      )}

      {/* Confirm Post Modal */}
      <ConfirmActionModal
        open={confirmOpen}
        title="Xác nhận ghi sổ Phiếu Nhập Kho?"
        description={`Hệ thống sẽ thực thi MongoDB Transaction tạo thiết bị IMEI, cập nhật tồn kho khả dụng (stock) và ghi lịch sử device_events tại vị trí ${locationId}. Chứng từ đã ghi sổ là bất biến.`}
        affectedCount={validation.totalUnits}
        affectedUnit="thiết bị / sản phẩm"
        affectedAmountVnd={validation.totalCost}
        confirmLabel="Ghi sổ ngay"
        pending={posting}
        onConfirm={() => void confirmPostReceipt()}
        onClose={() => setConfirmOpen(false)}
      />
    </div>
  );
}
