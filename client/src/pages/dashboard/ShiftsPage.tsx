import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Clock,
  Lock,
  Play,
  RefreshCw,
  Square,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, parseApiError, withIdempotency } from '../../api/client';
import type { ShiftClosingDTO } from '../../contracts/types';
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
  EmptyState,
  ErrorState,
  PageSkeleton,
  PermissionDeniedState,
} from '../../components/store/FeedbackStates';
import { PaginationBar } from '../../components/store/PaginationBar';

function toBigInt(v: string | undefined): bigint {
  if (!v) return 0n;
  const neg = v.trim().startsWith('-');
  const d = v.replace(/[^\d]/g, '');
  if (!d) return 0n;
  return neg ? -BigInt(d) : BigInt(d);
}

const SHIFT_STATUS_LABEL: Record<ShiftClosingDTO['status'], string> = {
  open: 'Đang mở ca',
  closed: 'Đã chốt — chờ duyệt',
  approved: 'Đã duyệt (Bất biến)',
};

export function ShiftsPage() {
  const { user } = useOutletContext<DashboardOutletContext>();
  const canManage = hasPermission(user, 'shifts:manage');
  const canApprove = hasPermission(user, 'shifts:approve');
  const canAccess = canManage || canApprove;

  const [shifts, setShifts] = useState<ShiftClosingDTO[]>([]);
  const [currentShift, setCurrentShift] = useState<ShiftClosingDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Open Shift
  const [openingCash, setOpeningCash] = useState('2000000');
  const [openConfirm, setOpenConfirm] = useState(false);
  const [opening, setOpening] = useState(false);

  // Close Shift Modal
  const [closeTarget, setCloseTarget] = useState<ShiftClosingDTO | null>(null);
  const [actualCash, setActualCash] = useState('');
  const [discrepancyReason, setDiscrepancyReason] = useState('');
  const [closeFieldErrors, setCloseFieldErrors] = useState<Record<string, string>>({});
  const [closeConfirm, setCloseConfirm] = useState(false);
  const [closing, setClosing] = useState(false);

  // Approve Shift Confirm
  const [approveTarget, setApproveTarget] = useState<ShiftClosingDTO | null>(null);
  const [approving, setApproving] = useState(false);

  const loadShifts = useCallback(async () => {
    if (!canAccess) return;
    setLoading(true);
    setError('');
    try {
      const [listRes, curRes] = await Promise.allSettled([
        api.get('/shifts', { params: { limit: 50 } }),
        api.get('/shifts/current'),
      ]);
      if (listRes.status === 'rejected') throw listRes.reason;
      const arr: ShiftClosingDTO[] = Array.isArray(listRes.value.data)
        ? listRes.value.data
        : (listRes.value.data?.data ?? []);
      setShifts(arr);

      if (curRes.status === 'fulfilled') {
        const cur = curRes.value.data?.data ?? curRes.value.data;
        setCurrentShift(cur && cur._id && cur.status === 'open' ? cur : null);
      } else {
        setCurrentShift(arr.find((s) => s.status === 'open') ?? null);
      }
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [canAccess]);

  useEffect(() => {
    void loadShifts();
  }, [loadShifts]);

  const liveDiscrepancy = useMemo(() => {
    if (!closeTarget) return 0n;
    return toBigInt(actualCash) - toBigInt(closeTarget.expectedCash);
  }, [closeTarget, actualCash]);

  const executeOpenShift = async () => {
    const digits = openingCash.replace(/[^\d]/g, '');
    if (!digits) {
      toast.error('Tiền đầu ca không hợp lệ.');
      setOpenConfirm(false);
      return;
    }
    setOpening(true);
    try {
      const res = await api.post(
        '/shifts/open',
        { branchId: 'CN01', openingCash: digits },
        withIdempotency(generateIdempotencyKey('shift_open')),
      );
      const opened: ShiftClosingDTO = res.data?.data ?? res.data;
      setOpenConfirm(false);
      toast.success(`Đã mở ca bán hàng ${opened.code} với quỹ đầu ca ${formatVnd(digits)}`);
      await loadShifts();
    } catch (err) {
      setOpenConfirm(false);
      toast.error(parseApiError(err).message);
    } finally {
      setOpening(false);
    }
  };

  const validateClose = (): boolean => {
    const errs: Record<string, string> = {};
    if (!actualCash.trim() || Number(actualCash) < 0) {
      errs.actualCash = 'Vui lòng nhập số tiền mặt thực đếm cuối ca (>= 0).';
    }
    if (liveDiscrepancy !== 0n && !discrepancyReason.trim()) {
      errs.discrepancyReason = `Phát hiện chênh lệch ${formatVnd(liveDiscrepancy)} — bắt buộc nhập lý do giải trình.`;
    }
    setCloseFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const executeCloseShift = async () => {
    if (!closeTarget || !validateClose()) {
      setCloseConfirm(false);
      return;
    }
    setClosing(true);
    try {
      await api.post(
        `/shifts/${closeTarget._id}/close`,
        {
          actualCash: actualCash.replace(/[^\d]/g, '') || '0',
          discrepancyReason: discrepancyReason.trim() || undefined,
        },
        withIdempotency(generateIdempotencyKey('shift_close')),
      );
      setCloseConfirm(false);
      setCloseTarget(null);
      setDiscrepancyReason('');
      toast.success(`Đã chốt ca ${closeTarget.code}. Chờ quản lý phê duyệt.`);
      await loadShifts();
    } catch (err) {
      setCloseConfirm(false);
      const parsed = parseApiError(err);
      if (parsed.fieldErrors) setCloseFieldErrors(parsed.fieldErrors);
      toast.error(parsed.message);
    } finally {
      setClosing(false);
    }
  };

  const executeApproveShift = async () => {
    if (!approveTarget) return;
    setApproving(true);
    try {
      await api.post(`/shifts/${approveTarget._id}/approve`, {});
      setApproveTarget(null);
      toast.success(`Đã duyệt chốt ca ${approveTarget.code}. Chứng từ đã khóa bất biến.`);
      await loadShifts();
    } catch (err) {
      setApproveTarget(null);
      toast.error(parseApiError(err).message);
    } finally {
      setApproving(false);
    }
  };

  if (!canAccess) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Không có quyền truy cập Chốt ca thu ngân"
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
            Quản lý Ca bán hàng & Chốt ca
          </h1>
          <p className="text-sm text-[#6e6e73]">
            Theo dõi tiền đầu ca, thu tiền mặt/chuyển khoản, hoàn tiền mặt, giải trình chênh lệch và khóa chứng từ chốt ca bất biến.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadShifts()}
          className="sk-btn sk-btn-secondary-neutral min-h-[44px]"
        >
          <RefreshCw className="size-4" aria-hidden="true" />
          Làm mới
        </button>
      </div>

      {/* Active Shift or Open Shift Card */}
      {currentShift ? (
        <div className="rounded-[24px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.08)] border border-[#008009]/25 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex size-11 items-center justify-center rounded-full bg-[#e8f6ea] text-[#008009]">
                <Clock className="size-5" aria-hidden="true" />
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-semibold text-[#1d1d1f] font-mono">
                    {currentShift.code}
                  </h2>
                  <StatusBadge status="open" label={SHIFT_STATUS_LABEL.open} />
                </div>
                <p className="text-xs text-[#6e6e73]">
                  Mở lúc {formatDateTimeVN(currentShift.openedAt)} · Thu ngân:{' '}
                  <strong className="text-[#1d1d1f]">
                    {currentShift.cashierName || currentShift.cashierId}
                  </strong>
                </p>
              </div>
            </div>

            {canManage && (
              <button
                type="button"
                onClick={() => {
                  setCloseTarget(currentShift);
                  setActualCash(currentShift.expectedCash);
                  setDiscrepancyReason('');
                  setCloseFieldErrors({});
                }}
                className="sk-btn bg-[#1d1d1f] text-white hover:bg-[#333336] min-h-[44px]"
              >
                <Square className="size-4" aria-hidden="true" />
                Đóng & Chốt ca này
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rounded-2xl bg-[#f5f5f7] p-3.5">
              <p className="text-[11px] text-[#6e6e73]">Tiền đầu ca</p>
              <p className="mt-1 text-base font-semibold text-[#1d1d1f]">
                {formatVnd(currentShift.openingCash)}
              </p>
            </div>
            <div className="rounded-2xl bg-[#f5f5f7] p-3.5">
              <p className="text-[11px] text-[#6e6e73]">Thu tiền mặt</p>
              <p className="mt-1 text-base font-semibold text-[#008009]">
                +{formatVnd(currentShift.cashCaptured)}
              </p>
            </div>
            <div className="rounded-2xl bg-[#f5f5f7] p-3.5">
              <p className="text-[11px] text-[#6e6e73]">Hoàn tiền mặt</p>
              <p className="mt-1 text-base font-semibold text-[#e30000]">
                -{formatVnd(currentShift.cashRefunded)}
              </p>
            </div>
            <div className="rounded-2xl bg-[#f5f5f7] p-3.5">
              <p className="text-[11px] text-[#6e6e73]">Thu chuyển khoản</p>
              <p className="mt-1 text-base font-semibold text-[#0066cc]">
                {formatVnd(currentShift.transferCaptured)}
              </p>
            </div>
            <div className="rounded-2xl bg-[#e8f2fc] p-3.5">
              <p className="text-[11px] text-[#004a99] font-semibold">Tiền mặt kỳ vọng</p>
              <p className="mt-1 text-base font-semibold text-[#004a99]">
                {formatVnd(currentShift.expectedCash)}
              </p>
            </div>
          </div>
        </div>
      ) : (
        canManage && (
          <div className="rounded-[24px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-[#1d1d1f]">Mở ca bán hàng mới (CN01)</h2>
              <p className="text-xs text-[#6e6e73] mt-0.5">
                Nhập số tiền mặt bàn giao quỹ đầu ca để bắt đầu ghi nhận giao dịch thu ngân.
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label htmlFor="sh-opening" className="block text-xs font-medium text-[#424245] mb-1">
                  Quỹ tiền mặt đầu ca (VND)
                </label>
                <input
                  id="sh-opening"
                  type="number"
                  min={0}
                  step={50000}
                  value={openingCash}
                  onChange={(e) => setOpeningCash(e.target.value)}
                  className="min-h-[44px] w-52 rounded-xl border border-[#d2d2d7] px-3 text-sm font-semibold"
                />
              </div>
              <button
                type="button"
                onClick={() => setOpenConfirm(true)}
                className="sk-btn sk-btn-primary min-h-[44px]"
              >
                <Play className="size-4" aria-hidden="true" />
                Mở ca ngay
              </button>
            </div>
          </div>
        )
      )}

      {/* Shifts History Table */}
      {loading ? (
        <PageSkeleton variant="table" />
      ) : error ? (
        <ErrorState
          title="Không thể tải lịch sử ca bán hàng"
          message={error}
          onRetry={() => void loadShifts()}
        />
      ) : shifts.length === 0 ? (
        <EmptyState
          icon={<Banknote className="size-6" aria-hidden="true" />}
          title="Chưa có lịch sử ca bán hàng"
          description="Mở ca mới ở khung phía trên để bắt đầu ghi nhận sổ quỹ thu ngân."
        />
      ) : (
        <div className="rounded-[24px] bg-white shadow-[2px_4px_12px_rgba(0,0,0,0.06)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#e8e8ed] bg-[#fafafc] text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
                  <th className="px-5 py-3.5">Mã ca & Thời gian</th>
                  <th className="px-4 py-3.5">Trạng thái</th>
                  <th className="px-4 py-3.5 text-right">Đầu ca / Kỳ vọng</th>
                  <th className="px-4 py-3.5 text-right">Thực đếm</th>
                  <th className="px-4 py-3.5 text-right">Chênh lệch</th>
                  <th className="px-4 py-3.5">Lý do chênh lệch</th>
                  <th className="px-5 py-3.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e8e8ed] text-sm">
                {shifts
                  .slice((Math.min(page, Math.max(1, Math.ceil(shifts.length / pageSize))) - 1) * pageSize, Math.min(page, Math.max(1, Math.ceil(shifts.length / pageSize))) * pageSize)
                  .map((s) => {
                  const disc = toBigInt(s.discrepancy);
                  return (
                    <tr key={s._id} className="hover:bg-[#f5f5f7]/60">
                      <td className="px-5 py-3.5">
                        <p className="font-mono font-semibold text-[#1d1d1f]">{s.code}</p>
                        <p className="text-xs text-[#6e6e73]">
                          Mở: {formatDateTimeVN(s.openedAt)}
                          {s.closedAt ? ` · Đóng: ${formatDateTimeVN(s.closedAt)}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={s.status} label={SHIFT_STATUS_LABEL[s.status]} />
                      </td>
                      <td className="px-4 py-3.5 text-right text-xs">
                        <p className="text-[#6e6e73]">Đầu: {formatVnd(s.openingCash)}</p>
                        <p className="font-semibold text-[#1d1d1f]">
                          Kỳ vọng: {formatVnd(s.expectedCash)}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold text-[#1d1d1f]">
                        {s.actualCash !== undefined ? formatVnd(s.actualCash) : '—'}
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold">
                        {s.discrepancy !== undefined ? (
                          <span className={disc === 0n ? 'text-[#008009]' : 'text-[#e30000]'}>
                            {disc > 0n ? '+' : ''}
                            {formatVnd(s.discrepancy)}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#424245] max-w-xs">
                        {s.discrepancyReason || '—'}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {s.status === 'closed' && canApprove ? (
                          <button
                            type="button"
                            onClick={() => setApproveTarget(s)}
                            className="sk-btn sk-btn-primary py-1.5 px-3 text-xs"
                          >
                            <CheckCircle2 className="size-3.5" aria-hidden="true" />
                            Quản lý duyệt chốt
                          </button>
                        ) : s.status === 'approved' ? (
                          <span className="inline-flex items-center gap-1 text-xs text-[#6e6e73]">
                            <Lock className="size-3.5" aria-hidden="true" />
                            Đã khóa sổ
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={Math.min(page, Math.max(1, Math.ceil(shifts.length / pageSize)))}
            pageSize={pageSize}
            total={shifts.length}
            unitLabel="ca bán hàng"
            pageSizeOptions={[10, 20]}
            onPageChange={setPage}
            onPageSizeChange={(next) => {
              setPageSize(next);
              setPage(1);
            }}
          />
        </div>
      )}

      {/* CLOSE SHIFT MODAL */}
      {closeTarget && (
        <div
          className="fixed inset-0 z-[9980] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sh-close-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !closing) setCloseTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-[28px] bg-white p-6 shadow-xl space-y-4">
            <h2 id="sh-close-title" className="text-xl font-semibold text-[#1d1d1f]">
              Chốt ca bán hàng ({closeTarget.code})
            </h2>
            <div className="rounded-2xl bg-[#f5f5f7] p-4 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-[#6e6e73]">Tiền mặt kỳ vọng theo sổ</span>
                <strong className="text-[#1d1d1f]">{formatVnd(closeTarget.expectedCash)}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6e6e73]">Chuyển khoản đã thu trong ca</span>
                <strong className="text-[#0066cc]">{formatVnd(closeTarget.transferCaptured)}</strong>
              </div>
            </div>

            <div>
              <label htmlFor="sh-actual" className="block text-xs font-medium text-[#424245] mb-1">
                Tiền mặt thực đếm cuối ca (VND) *
              </label>
              <input
                id="sh-actual"
                type="number"
                min={0}
                value={actualCash}
                onChange={(e) => setActualCash(e.target.value)}
                aria-invalid={Boolean(closeFieldErrors.actualCash)}
                className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm font-semibold"
              />
              {closeFieldErrors.actualCash && (
                <p className="mt-1 text-xs text-[#e30000]">{closeFieldErrors.actualCash}</p>
              )}
            </div>

            <div
              className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between ${
                liveDiscrepancy === 0n ? 'bg-[#e8f6ea] text-[#008009]' : 'bg-[#fdecec] text-[#c40000]'
              }`}
            >
              <span>Chênh lệch (Thực đếm - Kỳ vọng)</span>
              <span>
                {liveDiscrepancy > 0n ? '+' : ''}
                {formatVnd(liveDiscrepancy)}
              </span>
            </div>

            {liveDiscrepancy !== 0n && (
              <div>
                <label htmlFor="sh-reason" className="block text-xs font-medium text-[#c40000] mb-1">
                  <AlertTriangle className="inline size-3.5 mr-1" aria-hidden="true" />
                  Lý do chênh lệch (Bắt buộc) *
                </label>
                <textarea
                  id="sh-reason"
                  rows={2}
                  value={discrepancyReason}
                  onChange={(e) => setDiscrepancyReason(e.target.value)}
                  aria-invalid={Boolean(closeFieldErrors.discrepancyReason)}
                  placeholder="Giải trình cụ thể nguyên nhân thừa/thiếu quỹ..."
                  className="w-full rounded-xl border border-[#e30000]/50 p-3 text-sm"
                />
                {closeFieldErrors.discrepancyReason && (
                  <p className="mt-1 text-xs text-[#e30000]">{closeFieldErrors.discrepancyReason}</p>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCloseTarget(null)}
                className="sk-btn sk-btn-secondary-neutral"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  if (validateClose()) setCloseConfirm(true);
                }}
                className="sk-btn sk-btn-primary"
              >
                Tiếp tục chốt ca
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmActionModal
        open={openConfirm}
        title="Xác nhận mở ca bán hàng"
        description="Mở ca thu ngân mới tại chi nhánh CN01 với tiền mặt đầu ca đã khai báo."
        affectedCount={1}
        affectedUnit="ca bán hàng"
        affectedAmountVnd={openingCash}
        pending={opening}
        onConfirm={() => void executeOpenShift()}
        onClose={() => setOpenConfirm(false)}
      />

      <ConfirmActionModal
        open={closeConfirm}
        title="Xác nhận đóng & chốt ca"
        description={`Đóng ca ${closeTarget?.code} với tiền mặt thực đếm ${formatVnd(actualCash)} (chênh lệch ${formatVnd(liveDiscrepancy)}).`}
        affectedCount={1}
        affectedUnit="phiếu chốt ca"
        affectedAmountVnd={actualCash}
        pending={closing}
        onConfirm={() => void executeCloseShift()}
        onClose={() => setCloseConfirm(false)}
      />

      <ConfirmActionModal
        open={Boolean(approveTarget)}
        title="Phê duyệt & khóa sổ chốt ca"
        description={`Duyệt chốt ca ${approveTarget?.code}. Sau khi duyệt, chứng từ chốt ca trở thành bất biến (immutable).`}
        affectedCount={1}
        affectedUnit="chứng từ chốt ca"
        affectedAmountVnd={approveTarget?.actualCash ?? approveTarget?.expectedCash}
        pending={approving}
        onConfirm={() => void executeApproveShift()}
        onClose={() => setApproveTarget(null)}
      />
    </div>
  );
}

export default ShiftsPage;
