import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Plus,
  RefreshCw,
  ScanBarcode,
  Send,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, parseApiError, withIdempotency } from '../../api/client';
import type { StockCountDTO } from '../../contracts/types';
import {
  DEVICE_STATUS_LABEL,
  formatDateTimeVN,
  generateIdempotencyKey,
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

interface LocationOption {
  code: string;
  name: string;
  kind?: string;
}

const DEFAULT_LOCATIONS: LocationOption[] = [
  { code: 'LOC_SALES', name: 'Khu trưng bày & bán hàng (LOC_SALES)' },
  { code: 'LOC_STORAGE', name: 'Kho lưu trữ chính (LOC_STORAGE)' },
  { code: 'LOC_QUARANTINE', name: 'Khu cách ly / kiểm định (LOC_QUARANTINE)' },
];

const STOCK_COUNT_STATUS_LABEL: Record<StockCountDTO['status'], string> = {
  draft: 'Nháp',
  submitted: 'Chờ duyệt ghi sổ',
  approved: 'Đã duyệt',
  posted: 'Đã ghi sổ',
  rejected: 'Từ chối',
};

export function StockCountsPage() {
  const { user } = useOutletContext<DashboardOutletContext>();
  const canCreate = hasPermission(user, 'stockcounts:create');
  const canApprove = hasPermission(user, 'stockcounts:approve');
  const canAccess = canCreate || canApprove;

  const [counts, setCounts] = useState<StockCountDTO[]>([]);
  const [locations, setLocations] = useState<LocationOption[]>(DEFAULT_LOCATIONS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Create Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [locationId, setLocationId] = useState('LOC_SALES');
  const [scannedText, setScannedText] = useState('');
  const [createErrors, setCreateErrors] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);

  // Submit / Post Confirm
  const [submitTarget, setSubmitTarget] = useState<StockCountDTO | null>(null);
  const [submittingId, setSubmittingId] = useState(false);
  const [postTarget, setPostTarget] = useState<StockCountDTO | null>(null);
  const [postIdemKey, setPostIdemKey] = useState(() => generateIdempotencyKey('stock_post'));
  const [posting, setPosting] = useState(false);

  const loadData = useCallback(async () => {
    if (!canAccess) return;
    setLoading(true);
    setError('');
    try {
      const [scRes, locRes] = await Promise.allSettled([
        api.get('/stock-counts', { params: { limit: 50 } }),
        api.get('/locations', { params: { branchId: 'CN01' } }),
      ]);
      if (scRes.status === 'rejected') throw scRes.reason;
      const list: StockCountDTO[] = Array.isArray(scRes.value.data)
        ? scRes.value.data
        : (scRes.value.data?.data ?? []);
      setCounts(list);

      if (locRes.status === 'fulfilled') {
        const lList: LocationOption[] = Array.isArray(locRes.value.data)
          ? locRes.value.data
          : (locRes.value.data?.data ?? []);
        if (lList.length > 0) setLocations(lList);
      }
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [canAccess]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const scanAnalysis = useMemo(() => {
    const rawList = scannedText
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const seen = new Set<string>();
    const duplicates: string[] = [];
    const unique: string[] = [];
    for (const code of rawList) {
      if (seen.has(code)) {
        if (!duplicates.includes(code)) duplicates.push(code);
      } else {
        seen.add(code);
        unique.push(code);
      }
    }
    return { unique, duplicates };
  }, [scannedText]);

  const handleCreateStockCount = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!locationId) errs.locationId = 'Vui lòng chọn vị trí kho kiểm kê.';
    if (scanAnalysis.duplicates.length > 0) {
      errs.scannedImeis = `Phát hiện IMEI quét lặp trong danh sách: ${scanAnalysis.duplicates.join(', ')}`;
    }
    if (Object.keys(errs).length > 0) {
      setCreateErrors(errs);
      return;
    }

    setCreating(true);
    setCreateErrors({});
    try {
      const res = await api.post('/stock-counts', {
        branchId: 'CN01',
        locationId,
        cutoffAt: new Date().toISOString(),
        scannedImeis: scanAnalysis.unique,
      });
      const created: StockCountDTO = res.data?.data ?? res.data;
      toast.success(`Đã tạo phiếu kiểm kê ${created.code} tại ${locationId}.`);
      setCreateOpen(false);
      setScannedText('');
      await loadData();
    } catch (err) {
      const parsed = parseApiError(err);
      if (parsed.fieldErrors) setCreateErrors(parsed.fieldErrors);
      toast.error(parsed.message);
    } finally {
      setCreating(false);
    }
  };

  const executeSubmitCount = async () => {
    if (!submitTarget) return;
    setSubmittingId(true);
    try {
      await api.post(`/stock-counts/${submitTarget._id}/submit`, {});
      toast.success(`Đã gửi duyệt phiếu kiểm kê ${submitTarget.code}.`);
      setSubmitTarget(null);
      await loadData();
    } catch (err) {
      toast.error(parseApiError(err).message);
      setSubmitTarget(null);
    } finally {
      setSubmittingId(false);
    }
  };

  const executePostCount = async () => {
    if (!postTarget) return;
    setPosting(true);
    try {
      await api.post(
        `/stock-counts/${postTarget._id}/post`,
        {},
        withIdempotency(postIdemKey),
      );
      toast.success(`Quản lý đã duyệt & ghi sổ phiếu kiểm kê ${postTarget.code}!`);
      setPostTarget(null);
      setPostIdemKey(generateIdempotencyKey('stock_post'));
      await loadData();
    } catch (err) {
      toast.error(parseApiError(err).message);
      setPostTarget(null);
    } finally {
      setPosting(false);
    }
  };

  if (!canAccess) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Không có quyền truy cập Kiểm kê kho"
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
            Kiểm kê kho theo IMEI (Stock Counts)
          </h1>
          <p className="text-sm text-[#6e6e73]">
            Quét thực tế theo vị trí & mốc cutoff, phân tách người lập / người duyệt và bảo vệ thiết bị đang giữ chỗ hoặc đang giao.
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
              Lập phiếu kiểm kê
            </button>
          )}
        </div>
      </div>

      {/* Warning Policy Banner */}
      <div className="rounded-[20px] bg-[#fff4eb] border border-[#f56300]/30 px-5 py-3.5 flex items-start gap-3 text-xs text-[#b64400]">
        <AlertTriangle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
        <p className="leading-relaxed">
          <strong>Nguyên tắc kiểm kê an toàn:</strong> Hệ thống tuyệt đối không tự điều chỉnh thiết bị đang ở trạng thái{' '}
          <code>reserved</code> (đang giữ chỗ cho đơn) hoặc <code>shipped</code> (đang vận chuyển) thành <code>available</code>. Người lập phiếu không được tự duyệt ghi sổ (Maker-Checker).
        </p>
      </div>

      {loading ? (
        <PageSkeleton variant="table" />
      ) : error ? (
        <ErrorState
          title="Không thể tải danh sách kiểm kê"
          message={error}
          onRetry={() => void loadData()}
        />
      ) : counts.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck className="size-6" aria-hidden="true" />}
          title="Chưa có phiếu kiểm kê nào"
          description="Lập phiếu kiểm kê mới theo khu vực kho và quét danh sách IMEI thực tế."
          action={
            canCreate ? (
              <button type="button" onClick={() => setCreateOpen(true)} className="sk-btn sk-btn-primary">
                Tạo phiếu kiểm kê
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          {counts
            .slice((Math.min(page, Math.max(1, Math.ceil(counts.length / pageSize))) - 1) * pageSize, Math.min(page, Math.max(1, Math.ceil(counts.length / pageSize))) * pageSize)
            .map((sc) => {
            const isSameMaker = sc.createdBy === user._id;
            const hasProtectedDiff = sc.differences?.some(
              (d) => d.expectedStatus === 'reserved' || d.expectedStatus === 'shipped',
            );
            return (
              <div
                key={sc._id}
                className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-base font-semibold text-[#1d1d1f]">
                        {sc.code}
                      </span>
                      <StatusBadge
                        status={sc.status}
                        label={STOCK_COUNT_STATUS_LABEL[sc.status] ?? sc.status}
                      />
                      <span className="rounded-full bg-[#f5f5f7] px-2.5 py-0.5 text-xs font-mono text-[#424245]">
                        {sc.locationId}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#6e6e73]">
                      Mốc cutoff: <strong className="text-[#1d1d1f]">{formatDateTimeVN(sc.cutoffAt)}</strong>
                      {sc.postedAt ? ` · Ghi sổ lúc ${formatDateTimeVN(sc.postedAt)}` : ''}
                    </p>
                  </div>

                  <div className="flex gap-5 text-xs text-right">
                    <div>
                      <p className="text-[#6e6e73]">Tồn sổ sách</p>
                      <p className="text-base font-semibold text-[#1d1d1f]">{sc.expectedCount}</p>
                    </div>
                    <div>
                      <p className="text-[#6e6e73]">Quét thực tế</p>
                      <p className="text-base font-semibold text-[#0071e3]">{sc.scannedCount}</p>
                    </div>
                    <div>
                      <p className="text-[#6e6e73]">Chênh lệch</p>
                      <p
                        className={`text-base font-semibold ${
                          (sc.differences?.length ?? 0) > 0 ? 'text-[#e30000]' : 'text-[#008009]'
                        }`}
                      >
                        {sc.differences?.length ?? 0}
                      </p>
                    </div>
                  </div>
                </div>

                {hasProtectedDiff && (
                  <div className="rounded-xl bg-[#fdecec] px-3.5 py-2.5 text-xs text-[#c40000] flex items-center gap-2">
                    <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                    <span>
                      Cảnh báo: Chênh lệch có chứa thiết bị đang <strong>reserved / shipped</strong> — cần kiểm tra biến động phát sinh sau cutoff trước khi ghi sổ.
                    </span>
                  </div>
                )}

                {sc.differences && sc.differences.length > 0 && (
                  <div className="overflow-x-auto rounded-2xl border border-[#e8e8ed]">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-[#e8e8ed] bg-[#fafafc] text-[#6e6e73] uppercase">
                          <th className="px-4 py-2.5">IMEI</th>
                          <th className="px-3 py-2.5">SKU</th>
                          <th className="px-3 py-2.5">Trạng thái sổ sách</th>
                          <th className="px-3 py-2.5">Thực tế kiểm kê</th>
                          <th className="px-4 py-2.5">Ghi chú</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#e8e8ed]">
                        {sc.differences.map((diff, i) => {
                          const isProtected =
                            diff.expectedStatus === 'reserved' || diff.expectedStatus === 'shipped';
                          return (
                            <tr key={`${diff.imei || diff.sku}-${i}`}>
                              <td className="px-4 py-2.5 font-mono font-semibold text-[#1d1d1f]">
                                {diff.imei || '—'}
                              </td>
                              <td className="px-3 py-2.5 font-mono">{diff.sku}</td>
                              <td className="px-3 py-2.5">
                                <StatusBadge
                                  status={diff.expectedStatus}
                                  domain="device"
                                  label={DEVICE_STATUS_LABEL[diff.expectedStatus] ?? diff.expectedStatus}
                                />
                                {isProtected && (
                                  <span className="ml-1.5 text-[10px] font-semibold text-[#c40000]">
                                    (Được bảo vệ)
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 font-medium text-[#b64400]">
                                {DEVICE_STATUS_LABEL[diff.actualStatus] ?? diff.actualStatus}
                              </td>
                              <td className="px-4 py-2.5 text-[#6e6e73]">{diff.reason || '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#e8e8ed]">
                  <span className="text-[11px] text-[#6e6e73]">
                    Lập lúc {formatDateTimeVN(sc.createdAt)}
                    {isSameMaker ? ' (Phiếu do bạn lập)' : ''}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {sc.status === 'draft' && canCreate && (
                      <button
                        type="button"
                        onClick={() => setSubmitTarget(sc)}
                        className="sk-btn sk-btn-secondary py-1.5 px-3 text-xs"
                      >
                        <Send className="size-3.5" aria-hidden="true" />
                        Gửi quản lý duyệt
                      </button>
                    )}
                    {(sc.status === 'submitted' || sc.status === 'draft' || sc.status === 'approved') &&
                      canApprove && (
                        <button
                          type="button"
                          onClick={() => {
                            setPostTarget(sc);
                            setPostIdemKey(generateIdempotencyKey('stock_post'));
                          }}
                          className="sk-btn sk-btn-primary py-1.5 px-3 text-xs"
                        >
                          <CheckCircle2 className="size-3.5" aria-hidden="true" />
                          Duyệt & Ghi sổ kiểm kê
                          {isSameMaker ? ' (Chặn tự duyệt)' : ''}
                        </button>
                      )}
                  </div>
                </div>
              </div>
            );
          })}
          <div className="overflow-hidden rounded-[22px] bg-white shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
            <PaginationBar
              page={Math.min(page, Math.max(1, Math.ceil(counts.length / pageSize)))}
              pageSize={pageSize}
              total={counts.length}
              unitLabel="phiếu kiểm kê"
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

      {/* CREATE STOCK COUNT MODAL */}
      {createOpen && (
        <div
          className="fixed inset-0 z-[9980] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sc-create-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !creating) setCreateOpen(false);
          }}
        >
          <div className="w-full max-w-xl rounded-[28px] bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="sc-create-title" className="text-xl font-semibold text-[#1d1d1f]">
                Lập phiếu kiểm kê kho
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

            <form onSubmit={handleCreateStockCount} className="space-y-4">
              <div>
                <label htmlFor="sc-loc" className="block text-xs font-medium text-[#424245] mb-1">
                  Vị trí kho kiểm kê *
                </label>
                <select
                  id="sc-loc"
                  value={locationId}
                  onChange={(e) => setLocationId(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                >
                  {locations.map((loc) => (
                    <option key={loc.code} value={loc.code}>
                      {loc.name} ({loc.code})
                    </option>
                  ))}
                </select>
                {createErrors.locationId && (
                  <p className="mt-1 text-xs text-[#e30000]">{createErrors.locationId}</p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="sc-imeis" className="text-xs font-medium text-[#424245]">
                    <ScanBarcode className="inline size-3.5 mr-1" aria-hidden="true" />
                    Danh sách IMEI quét thực tế (mỗi dòng 1 IMEI)
                  </label>
                  <span className="text-xs font-semibold text-[#0071e3]">
                    {scanAnalysis.unique.length} IMEI duy nhất
                  </span>
                </div>
                <textarea
                  id="sc-imeis"
                  rows={6}
                  value={scannedText}
                  onChange={(e) => setScannedText(e.target.value)}
                  aria-invalid={Boolean(createErrors.scannedImeis)}
                  placeholder="Quét liên tiếp các mã IMEI có mặt thực tế tại vị trí này..."
                  className="w-full rounded-xl border border-[#d2d2d7] p-3 text-sm font-mono"
                />
                {scanAnalysis.duplicates.length > 0 && (
                  <p className="mt-1 text-xs text-[#e30000]">
                    Trùng lặp trong phiếu: {scanAnalysis.duplicates.join(', ')}
                  </p>
                )}
                {createErrors.scannedImeis && (
                  <p className="mt-1 text-xs text-[#e30000]">{createErrors.scannedImeis}</p>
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
                  {creating ? 'Đang đối chiếu...' : 'Tạo phiếu & Tính chênh lệch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmActionModal
        open={Boolean(submitTarget)}
        title="Gửi duyệt phiếu kiểm kê"
        description={`Gửi phiếu ${submitTarget?.code} (${submitTarget?.differences?.length ?? 0} mục chênh lệch) lên Quản lý xem xét phê duyệt.`}
        affectedCount={submitTarget?.scannedCount ?? 0}
        affectedUnit="thiết bị đã quét"
        pending={submittingId}
        onConfirm={() => void executeSubmitCount()}
        onClose={() => setSubmitTarget(null)}
      />

      <ConfirmActionModal
        open={Boolean(postTarget)}
        title="Xác nhận duyệt & ghi sổ kiểm kê"
        description={`Ghi sổ phiếu ${postTarget?.code} tại ${postTarget?.locationId}. Thiết bị đang reserved/shipped sẽ không bị ghi đè.`}
        affectedCount={postTarget?.differences?.length ?? 0}
        affectedUnit="mục chênh lệch"
        pending={posting}
        onConfirm={() => void executePostCount()}
        onClose={() => setPostTarget(null)}
      />
    </div>
  );
}

export default StockCountsPage;
