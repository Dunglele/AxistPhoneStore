import { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Edit2, Plus, RefreshCw, Tag, X } from 'lucide-react';
import { toast } from 'sonner';
import { api, parseApiError } from '../../api/client';
import type { PromotionDTO } from '../../contracts/types';
import { formatDateTimeVN, formatVnd } from '../../contracts/format';
import { hasPermission, ROLE_LABELS } from '../../contracts/permissions';
import type { DashboardOutletContext } from '../../layout/DashboardLayout';
import { StatusBadge } from '../../components/store/StatusBadge';
import {
  EmptyState,
  ErrorState,
  PageSkeleton,
  PermissionDeniedState,
} from '../../components/store/FeedbackStates';
import { PaginationBar } from '../../components/store/PaginationBar';

function toLocalDateTimeInput(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function PromotionsPage() {
  const { user } = useOutletContext<DashboardOutletContext>();
  const canManage = hasPermission(user, 'promotions:manage');
  const canView =
    canManage || hasPermission(user, 'pos:sell') || hasPermission(user, 'payments:capture');

  const [promotions, setPromotions] = useState<PromotionDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PromotionDTO | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState<'fixed' | 'percent'>('fixed');
  const [value, setValue] = useState('500000');
  const [maxDiscount, setMaxDiscount] = useState('');
  const [minOrderTotal, setMinOrderTotal] = useState('5000000');
  const [applicableSkusText, setApplicableSkusText] = useState('');
  const [startAt, setStartAt] = useState('');
  const [endAt, setEndAt] = useState('');
  const [quota, setQuota] = useState('50');
  const [active, setActive] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const loadPromotions = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/promotions', { params: { limit: 100 } });
      const list: PromotionDTO[] = Array.isArray(res.data) ? res.data : (res.data?.data ?? []);
      setPromotions(list);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    void loadPromotions();
  }, [loadPromotions]);

  const openCreateModal = () => {
    setEditing(null);
    const now = new Date();
    const nextMonth = new Date(now.getTime() + 30 * 86400_000);
    setCode('');
    setName('');
    setType('fixed');
    setValue('500000');
    setMaxDiscount('');
    setMinOrderTotal('5000000');
    setApplicableSkusText('');
    setStartAt(toLocalDateTimeInput(now.toISOString()));
    setEndAt(toLocalDateTimeInput(nextMonth.toISOString()));
    setQuota('50');
    setActive(true);
    setFieldErrors({});
    setModalOpen(true);
  };

  const openEditModal = (p: PromotionDTO) => {
    setEditing(p);
    setCode(p.code);
    setName(p.name);
    setType(p.type);
    setValue(p.value);
    setMaxDiscount(p.maxDiscount ?? '');
    setMinOrderTotal(p.minOrderTotal ?? '');
    setApplicableSkusText(p.applicableSkus?.join(', ') ?? '');
    setStartAt(toLocalDateTimeInput(p.startAt));
    setEndAt(toLocalDateTimeInput(p.endAt));
    setQuota(String(p.quota));
    setActive(p.active);
    setFieldErrors({});
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const cleanCode = code.trim().toUpperCase();
    if (!cleanCode) errs.code = 'Mã khuyến mãi là bắt buộc.';
    if (!name.trim()) errs.name = 'Tên chương trình khuyến mãi là bắt buộc.';
    const numVal = Number(value);
    if (Number.isNaN(numVal) || numVal <= 0) errs.value = 'Giá trị ưu đãi phải lớn hơn 0.';
    if (type === 'percent' && numVal > 100) errs.value = 'Phần trăm giảm tối đa là 100%.';
    const numQuota = Number(quota);
    if (Number.isNaN(numQuota) || numQuota < 0) errs.quota = 'Quota phải >= 0.';
    if (!startAt) errs.startAt = 'Chọn thời điểm bắt đầu.';
    if (!endAt) errs.endAt = 'Chọn thời điểm kết thúc.';
    if (startAt && endAt && new Date(startAt).getTime() >= new Date(endAt).getTime()) {
      errs.endAt = 'Thời điểm kết thúc phải lớn hơn thời điểm bắt đầu.';
    }

    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }

    const applicableSkus = applicableSkusText
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);

    const payload = {
      code: cleanCode,
      name: name.trim(),
      type,
      value: value.replace(/[^\d]/g, '') || '0',
      maxDiscount: maxDiscount.replace(/[^\d]/g, '') || undefined,
      minOrderTotal: minOrderTotal.replace(/[^\d]/g, '') || undefined,
      applicableSkus: applicableSkus.length > 0 ? applicableSkus : undefined,
      startAt: new Date(startAt).toISOString(),
      endAt: new Date(endAt).toISOString(),
      quota: Math.floor(numQuota),
      active,
    };

    setSaving(true);
    setFieldErrors({});
    try {
      if (editing) {
        await api.patch(`/promotions/${editing._id}`, payload);
        toast.success(`Đã cập nhật khuyến mãi ${cleanCode}`);
      } else {
        await api.post('/promotions', payload);
        toast.success(`Đã tạo mã khuyến mãi ${cleanCode}`);
      }
      setModalOpen(false);
      await loadPromotions();
    } catch (err) {
      const parsed = parseApiError(err);
      if (parsed.fieldErrors) setFieldErrors(parsed.fieldErrors);
      toast.error(parsed.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (p: PromotionDTO) => {
    try {
      await api.patch(`/promotions/${p._id}`, { active: !p.active });
      toast.success(
        `${p.code}: đã chuyển sang ${!p.active ? 'Đang kích hoạt' : 'Tạm ngưng'}.`,
      );
      await loadPromotions();
    } catch (err) {
      toast.error(parseApiError(err).message);
    }
  };

  if (!canView) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Không có quyền xem Khuyến mãi"
          description="Chỉ nhân viên bán hàng, thu ngân, quản lý hoặc quản trị viên mới được truy cập danh sách khuyến mãi."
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
            Quản lý Khuyến mãi & Quota
          </h1>
          <p className="text-sm text-[#6e6e73]">
            Kiểm soát nguyên tử lượt giữ chỗ (<code>reservedCount</code>) và lượt đã dùng (<code>usedCount</code>) trong cùng transaction tạo đơn.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadPromotions()}
            className="sk-btn sk-btn-secondary-neutral min-h-[44px]"
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            Làm mới
          </button>
          {canManage && (
            <button
              type="button"
              onClick={openCreateModal}
              className="sk-btn sk-btn-primary min-h-[44px]"
            >
              <Plus className="size-4" aria-hidden="true" />
              Tạo khuyến mãi
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <PageSkeleton variant="table" />
      ) : error ? (
        <ErrorState
          title="Không thể tải danh sách khuyến mãi"
          message={error}
          onRetry={() => void loadPromotions()}
        />
      ) : promotions.length === 0 ? (
        <EmptyState
          icon={<Tag className="size-6" aria-hidden="true" />}
          title="Chưa có chương trình khuyến mãi nào"
          description="Tạo mã giảm giá theo số tiền cố định hoặc phần trăm kèm giới hạn quota."
          action={
            canManage ? (
              <button type="button" onClick={openCreateModal} className="sk-btn sk-btn-primary">
                Tạo mã khuyến mãi đầu tiên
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
                  <th className="px-5 py-3.5">Mã & Tên chương trình</th>
                  <th className="px-4 py-3.5">Mức giảm</th>
                  <th className="px-4 py-3.5">Hiệu lực</th>
                  <th className="px-4 py-3.5">Quota (Đã dùng / Giữ chỗ / Tổng)</th>
                  <th className="px-4 py-3.5">Trạng thái</th>
                  <th className="px-5 py-3.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e8e8ed] text-sm">
                {promotions
                  .slice((Math.min(page, Math.max(1, Math.ceil(promotions.length / pageSize))) - 1) * pageSize, Math.min(page, Math.max(1, Math.ceil(promotions.length / pageSize))) * pageSize)
                  .map((p) => {
                  const consumed = p.usedCount + p.reservedCount;
                  const pct = p.quota > 0 ? Math.min(100, Math.round((consumed / p.quota) * 100)) : 0;
                  const exhausted = p.quota > 0 && consumed >= p.quota;
                  return (
                    <tr key={p._id} className="hover:bg-[#f5f5f7]/60">
                      <td className="px-5 py-3.5">
                        <p className="font-mono font-semibold text-[#0066cc]">{p.code}</p>
                        <p className="text-xs font-medium text-[#1d1d1f]">{p.name}</p>
                        {p.minOrderTotal && (
                          <p className="text-[11px] text-[#6e6e73]">
                            Đơn tối thiểu: {formatVnd(p.minOrderTotal)}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        <p className="text-sm font-semibold text-[#1d1d1f]">
                          {p.type === 'fixed' ? formatVnd(p.value) : `${p.value}%`}
                        </p>
                        {p.type === 'percent' && p.maxDiscount && (
                          <p className="text-[#6e6e73]">Tối đa {formatVnd(p.maxDiscount)}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#424245]">
                        <p>Từ: {formatDateTimeVN(p.startAt)}</p>
                        <p>Đến: {formatDateTimeVN(p.endAt)}</p>
                      </td>
                      <td className="px-4 py-3.5 min-w-[200px]">
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span>
                            Đã dùng: <strong>{p.usedCount}</strong> · Giữ: <strong>{p.reservedCount}</strong>
                          </span>
                          <span className="font-semibold text-[#1d1d1f]">/ {p.quota}</span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-[#f5f5f7] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${exhausted ? 'bg-[#e30000]' : 'bg-[#0071e3]'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge
                          tone={!p.active ? 'neutral' : exhausted ? 'danger' : 'success'}
                          label={!p.active ? 'Tạm ngưng' : exhausted ? 'Hết quota' : 'Đang áp dụng'}
                        />
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {canManage ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              className="sk-btn sk-btn-secondary py-1.5 px-3 text-xs"
                            >
                              <Edit2 className="size-3.5" aria-hidden="true" />
                              Sửa
                            </button>
                            <button
                              type="button"
                              onClick={() => void toggleActive(p)}
                              className="sk-btn sk-btn-secondary-neutral py-1.5 px-3 text-xs"
                            >
                              {p.active ? 'Tắt' : 'Bật'}
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-[#6e6e73]">Chỉ xem (áp dụng tại POS)</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={Math.min(page, Math.max(1, Math.ceil(promotions.length / pageSize)))}
            pageSize={pageSize}
            total={promotions.length}
            unitLabel="chương trình khuyến mãi"
            pageSizeOptions={[10, 20]}
            onPageChange={setPage}
            onPageSizeChange={(next) => {
              setPageSize(next);
              setPage(1);
            }}
          />
        </div>
      )}

      {/* CREATE / EDIT MODAL */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-[9980] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="promo-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setModalOpen(false);
          }}
        >
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-[28px] bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="promo-modal-title" className="text-xl font-semibold text-[#1d1d1f]">
                {editing ? `Chỉnh sửa mã ${editing.code}` : 'Tạo chương trình khuyến mãi'}
              </h2>
              <button
                type="button"
                aria-label="Đóng hộp thoại"
                onClick={() => setModalOpen(false)}
                className="sk-iconcontrol cursor-pointer"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="pr-code" className="block text-xs font-medium text-[#424245] mb-1">
                    Mã khuyến mãi *
                  </label>
                  <input
                    id="pr-code"
                    type="text"
                    value={code}
                    disabled={Boolean(editing)}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    aria-invalid={Boolean(fieldErrors.code)}
                    placeholder="VD: AXIST500K"
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm font-mono uppercase disabled:bg-[#f5f5f7]"
                  />
                  {fieldErrors.code && <p className="mt-1 text-xs text-[#e30000]">{fieldErrors.code}</p>}
                </div>
                <div>
                  <label htmlFor="pr-name" className="block text-xs font-medium text-[#424245] mb-1">
                    Tên chương trình *
                  </label>
                  <input
                    id="pr-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    aria-invalid={Boolean(fieldErrors.name)}
                    placeholder="Ưu đãi mùa khai trương"
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                  />
                  {fieldErrors.name && <p className="mt-1 text-xs text-[#e30000]">{fieldErrors.name}</p>}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="pr-type" className="block text-xs font-medium text-[#424245] mb-1">
                    Loại giảm giá
                  </label>
                  <select
                    id="pr-type"
                    value={type}
                    onChange={(e) => setType(e.target.value as 'fixed' | 'percent')}
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                  >
                    <option value="fixed">Số tiền cố định (VND)</option>
                    <option value="percent">Phần trăm (%)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="pr-val" className="block text-xs font-medium text-[#424245] mb-1">
                    Giá trị giảm ({type === 'fixed' ? 'VND' : '%'}) *
                  </label>
                  <input
                    id="pr-val"
                    type="number"
                    min={1}
                    max={type === 'percent' ? 100 : undefined}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    aria-invalid={Boolean(fieldErrors.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm font-semibold"
                  />
                  {fieldErrors.value && <p className="mt-1 text-xs text-[#e30000]">{fieldErrors.value}</p>}
                </div>
                <div>
                  <label htmlFor="pr-quota" className="block text-xs font-medium text-[#424245] mb-1">
                    Tổng Quota lượt dùng *
                  </label>
                  <input
                    id="pr-quota"
                    type="number"
                    min={0}
                    value={quota}
                    onChange={(e) => setQuota(e.target.value)}
                    aria-invalid={Boolean(fieldErrors.quota)}
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm font-semibold"
                  />
                  {fieldErrors.quota && <p className="mt-1 text-xs text-[#e30000]">{fieldErrors.quota}</p>}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="pr-min" className="block text-xs font-medium text-[#424245] mb-1">
                    Giá trị đơn tối thiểu (VND)
                  </label>
                  <input
                    id="pr-min"
                    type="number"
                    min={0}
                    value={minOrderTotal}
                    onChange={(e) => setMinOrderTotal(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="pr-max" className="block text-xs font-medium text-[#424245] mb-1">
                    Giảm tối đa (VND — cho loại %)
                  </label>
                  <input
                    id="pr-max"
                    type="number"
                    min={0}
                    value={maxDiscount}
                    onChange={(e) => setMaxDiscount(e.target.value)}
                    disabled={type === 'fixed'}
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm disabled:bg-[#f5f5f7]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="pr-start" className="block text-xs font-medium text-[#424245] mb-1">
                    Bắt đầu áp dụng *
                  </label>
                  <input
                    id="pr-start"
                    type="datetime-local"
                    value={startAt}
                    onChange={(e) => setStartAt(e.target.value)}
                    aria-invalid={Boolean(fieldErrors.startAt)}
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                  />
                  {fieldErrors.startAt && (
                    <p className="mt-1 text-xs text-[#e30000]">{fieldErrors.startAt}</p>
                  )}
                </div>
                <div>
                  <label htmlFor="pr-end" className="block text-xs font-medium text-[#424245] mb-1">
                    Kết thúc áp dụng *
                  </label>
                  <input
                    id="pr-end"
                    type="datetime-local"
                    value={endAt}
                    onChange={(e) => setEndAt(e.target.value)}
                    aria-invalid={Boolean(fieldErrors.endAt)}
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                  />
                  {fieldErrors.endAt && <p className="mt-1 text-xs text-[#e30000]">{fieldErrors.endAt}</p>}
                </div>
              </div>

              <div>
                <label htmlFor="pr-skus" className="block text-xs font-medium text-[#424245] mb-1">
                  Áp dụng riêng cho SKU (cách nhau dấu phẩy — để trống nếu toàn cửa hàng)
                </label>
                <input
                  id="pr-skus"
                  type="text"
                  value={applicableSkusText}
                  onChange={(e) => setApplicableSkusText(e.target.value)}
                  placeholder="IP16PM-256-DESERT, S25U-256-BLACK"
                  className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm font-mono uppercase"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1d1d1f] cursor-pointer">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                />
                Kích hoạt áp dụng ngay
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#e8e8ed]">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setModalOpen(false)}
                  className="sk-btn sk-btn-secondary-neutral min-h-[44px]"
                >
                  Hủy
                </button>
                <button type="submit" disabled={saving} className="sk-btn sk-btn-primary min-h-[44px]">
                  {saving ? 'Đang lưu...' : editing ? 'Cập nhật khuyến mãi' : 'Tạo khuyến mãi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default PromotionsPage;
