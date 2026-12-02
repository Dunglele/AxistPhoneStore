import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { toast } from 'sonner';
import {
  Building2,
  Edit3,
  Mail,
  MapPin,
  Phone,
  Plus,
  Power,
  Search,
  X,
} from 'lucide-react';
import { api, parseApiError } from '../../api/client';
import type { SupplierDTO, UserDTO } from '../../contracts/types';
import { hasPermission, ROLE_LABELS } from '../../contracts/permissions';
import { StatusBadge } from '../../components/store/StatusBadge';
import {
  ConfirmActionModal,
  EmptyState,
  ErrorState,
  PageSkeleton,
  PermissionDeniedState,
} from '../../components/store/FeedbackStates';
import { PaginationBar } from '../../components/store/PaginationBar';

export function SuppliersPage() {
  const { user } = useOutletContext<{ user: UserDTO }>();
  const canAccess =
    hasPermission(user, 'purchasing:create') || hasPermission(user, 'purchasing:approve');

  const [suppliers, setSuppliers] = useState<SupplierDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Form modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SupplierDTO | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('');
  const [active, setActive] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Toggle active confirmation
  const [toggleTarget, setToggleTarget] = useState<SupplierDTO | null>(null);
  const [toggling, setToggling] = useState(false);

  const fetchSuppliers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/suppliers', { params: { limit: 100 } });
      setSuppliers(Array.isArray(data?.data) ? (data.data as SupplierDTO[]) : []);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (canAccess) {
      void fetchSuppliers();
    } else {
      setLoading(false);
    }
  }, [canAccess, fetchSuppliers]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) setModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen, saving]);

  const filteredSuppliers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return suppliers.filter((s) => {
      if (activeFilter === 'active' && !s.active) return false;
      if (activeFilter === 'inactive' && s.active) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        (s.contactName ?? '').toLowerCase().includes(q) ||
        (s.phone ?? '').toLowerCase().includes(q)
      );
    });
  }, [suppliers, search, activeFilter]);

  function openCreate() {
    setEditing(null);
    setCode('');
    setName('');
    setContactName('');
    setPhone('');
    setEmail('');
    setAddress('');
    setPaymentTerms('Công nợ 15 ngày / Chuyển khoản');
    setActive(true);
    setFieldErrors({});
    setBannerError(null);
    setModalOpen(true);
  }

  function openEdit(s: SupplierDTO) {
    setEditing(s);
    setCode(s.code);
    setName(s.name);
    setContactName(s.contactName ?? '');
    setPhone(s.phone ?? '');
    setEmail(s.email ?? '');
    setAddress(s.address ?? '');
    setPaymentTerms(s.paymentTerms ?? '');
    setActive(s.active);
    setFieldErrors({});
    setBannerError(null);
    setModalOpen(true);
  }

  async function handleSave() {
    setBannerError(null);
    const errs: Record<string, string> = {};
    if (!name.trim()) errs.name = 'Tên nhà cung cấp là bắt buộc.';
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errs.email = 'Địa chỉ email không hợp lệ.';
    }
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await api.patch(`/suppliers/${editing._id}`, {
          name: name.trim(),
          contactName: contactName.trim(),
          phone: phone.trim(),
          email: email.trim(),
          address: address.trim(),
          paymentTerms: paymentTerms.trim(),
          active,
        });
        toast.success(`Đã cập nhật nhà cung cấp "${name.trim()}".`);
      } else {
        await api.post('/suppliers', {
          code: code.trim() ? code.trim().toUpperCase() : undefined,
          name: name.trim(),
          contactName: contactName.trim() || undefined,
          phone: phone.trim() || undefined,
          email: email.trim() || undefined,
          address: address.trim() || undefined,
          paymentTerms: paymentTerms.trim() || undefined,
          active,
        });
        toast.success(`Đã thêm nhà cung cấp "${name.trim()}".`);
      }
      setModalOpen(false);
      await fetchSuppliers();
    } catch (err) {
      const parsed = parseApiError(err);
      setFieldErrors(parsed.fieldErrors ?? {});
      setBannerError(parsed.message);
      toast.error(parsed.message);
    } finally {
      setSaving(false);
    }
  }

  async function confirmToggleActive() {
    if (!toggleTarget) return;
    setToggling(true);
    try {
      const nextState = !toggleTarget.active;
      await api.patch(`/suppliers/${toggleTarget._id}`, { active: nextState });
      toast.success(
        nextState
          ? `Đã kích hoạt lại nhà cung cấp "${toggleTarget.name}".`
          : `Đã ngừng hợp tác với "${toggleTarget.name}" (bảo toàn toàn bộ lịch sử đơn mua).`,
      );
      setToggleTarget(null);
      await fetchSuppliers();
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setToggling(false);
    }
  }

  if (!canAccess) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Bạn không có quyền truy cập Nhà cung cấp"
          roleLabel={ROLE_LABELS[user.role] ?? user.role}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 px-4 lg:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#0071e3]">
            UI08a · Master Data Suppliers
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#1d1d1f] sm:text-[28px]">
            Quản lý Nhà cung cấp
          </h1>
          <p className="mt-1 text-[15px] text-[#6e6e73]">
            Danh mục đối tác phân phối thiết bị & phụ kiện. Nhà cung cấp ngừng hoạt động được giữ nguyên tham chiếu cho chứng từ cũ.
          </p>
        </div>

        <button type="button" onClick={openCreate} className="sk-btn sk-btn-primary shrink-0">
          <Plus className="size-4" aria-hidden="true" />
          Thêm nhà cung cấp
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-[24px] bg-white p-4 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] sm:flex-row">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[#86868b]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo mã NCC, tên công ty, người liên hệ hoặc SĐT..."
            className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-white pl-10 pr-4 text-[15px] text-[#1d1d1f]"
          />
        </div>
        <select
          aria-label="Lọc trạng thái nhà cung cấp"
          value={activeFilter}
          onChange={(e) => setActiveFilter(e.target.value as 'all' | 'active' | 'inactive')}
          className="h-11 rounded-xl border border-[#d2d2d7] bg-white px-3.5 text-[15px] text-[#1d1d1f]"
        >
          <option value="all">Tất cả trạng thái</option>
          <option value="active">Đang hợp tác</option>
          <option value="inactive">Đã ngừng hoạt động</option>
        </select>
      </div>

      {/* List */}
      {loading ? (
        <PageSkeleton variant="table" />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void fetchSuppliers()} />
      ) : filteredSuppliers.length === 0 ? (
        <EmptyState
          icon={<Building2 className="size-7" aria-hidden="true" />}
          title="Chưa có nhà cung cấp nào"
          description="Thêm nhà cung cấp để bắt đầu tạo đơn mua hàng và nhập kho IMEI."
          action={
            <button type="button" onClick={openCreate} className="sk-btn sk-btn-primary">
              <Plus className="size-4" aria-hidden="true" />
              Thêm nhà cung cấp
            </button>
          }
        />
      ) : (
        <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filteredSuppliers
            .slice((Math.min(page, Math.max(1, Math.ceil(filteredSuppliers.length / pageSize))) - 1) * pageSize, Math.min(page, Math.max(1, Math.ceil(filteredSuppliers.length / pageSize))) * pageSize)
            .map((s) => (
            <article
              key={s._id}
              className="flex flex-col justify-between rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-lg bg-[#f5f5f7] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#424245]">
                        {s.code}
                      </span>
                      <StatusBadge
                        status={s.active ? 'active' : 'inactive'}
                        label={s.active ? 'Đang hợp tác' : 'Ngừng sử dụng'}
                      />
                    </div>
                    <h2 className="mt-2 text-lg font-semibold text-[#1d1d1f]">{s.name}</h2>
                    {s.contactName && (
                      <p className="text-xs text-[#6e6e73]">Đầu mối: {s.contactName}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEdit(s)}
                      className="sk-btn sk-btn-secondary px-3 py-1.5 text-xs"
                    >
                      <Edit3 className="size-3.5" aria-hidden="true" />
                      Sửa
                    </button>
                    <button
                      type="button"
                      onClick={() => setToggleTarget(s)}
                      title={s.active ? 'Ngừng hoạt động' : 'Kích hoạt lại'}
                      aria-label={s.active ? `Ngừng dùng ${s.name}` : `Kích hoạt lại ${s.name}`}
                      className={`inline-flex size-9 items-center justify-center rounded-full border transition-colors cursor-pointer ${
                        s.active
                          ? 'border-[#e30000]/30 text-[#e30000] hover:bg-[#fdecec]'
                          : 'border-[#008009]/30 text-[#008009] hover:bg-[#e8f6ea]'
                      }`}
                    >
                      <Power className="size-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="mt-4 space-y-1.5 text-sm text-[#424245]">
                  {s.phone && (
                    <p className="flex items-center gap-2">
                      <Phone className="size-4 text-[#6e6e73]" aria-hidden="true" />
                      {s.phone}
                    </p>
                  )}
                  {s.email && (
                    <p className="flex items-center gap-2">
                      <Mail className="size-4 text-[#6e6e73]" aria-hidden="true" />
                      {s.email}
                    </p>
                  )}
                  {s.address && (
                    <p className="flex items-center gap-2">
                      <MapPin className="size-4 shrink-0 text-[#6e6e73]" aria-hidden="true" />
                      <span>{s.address}</span>
                    </p>
                  )}
                </div>

                {s.paymentTerms && (
                  <p className="mt-3 rounded-xl bg-[#f5f5f7] px-3 py-2 text-xs text-[#424245]">
                    <span className="font-semibold text-[#1d1d1f]">Điều khoản thanh toán: </span>
                    {s.paymentTerms}
                  </p>
                )}
              </div>
            </article>
          ))}
        </div>
        <div className="overflow-hidden rounded-[22px] bg-white shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
          <PaginationBar
            page={Math.min(page, Math.max(1, Math.ceil(filteredSuppliers.length / pageSize)))}
            pageSize={pageSize}
            total={filteredSuppliers.length}
            unitLabel="nhà cung cấp"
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

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="supplier-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setModalOpen(false);
          }}
        >
          <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-[28px] bg-white shadow-[2px_12px_36px_rgba(0,0,0,0.22)]">
            <div className="flex items-center justify-between border-b border-[#e8e8ed] px-6 py-4">
              <h2 id="supplier-modal-title" className="text-lg font-semibold text-[#1d1d1f]">
                {editing ? `Cập nhật: ${editing.name}` : 'Thêm nhà cung cấp mới'}
              </h2>
              <button
                type="button"
                onClick={() => !saving && setModalOpen(false)}
                aria-label="Đóng"
                className="sk-iconcontrol cursor-pointer"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-6">
              {bannerError && (
                <div
                  role="alert"
                  className="rounded-2xl bg-[#fdecec] px-4 py-3 text-sm font-medium text-[#c40000]"
                >
                  {bannerError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="sup-code" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                    Mã nhà cung cấp {editing && '(cố định)'}
                  </label>
                  <input
                    id="sup-code"
                    type="text"
                    value={code}
                    disabled={Boolean(editing)}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="SUP-APPLE-VN (tự sinh nếu trống)"
                    className={`h-11 w-full rounded-xl border px-3.5 font-mono text-sm text-[#1d1d1f] disabled:bg-[#f5f5f7] ${
                      fieldErrors.code ? 'border-[#e30000]' : 'border-[#d2d2d7]'
                    }`}
                  />
                  {fieldErrors.code && (
                    <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
                      {fieldErrors.code}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="sup-name" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                    Tên nhà cung cấp <span className="text-[#e30000]">*</span>
                  </label>
                  <input
                    id="sup-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Công ty TNHH Phân phối Apple VN"
                    className={`h-11 w-full rounded-xl border px-3.5 text-sm text-[#1d1d1f] ${
                      fieldErrors.name ? 'border-[#e30000]' : 'border-[#d2d2d7]'
                    }`}
                  />
                  {fieldErrors.name && (
                    <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
                      {fieldErrors.name}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="sup-contact" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                    Người liên hệ
                  </label>
                  <input
                    id="sup-contact"
                    type="text"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="Nguyễn Văn A"
                    className="h-11 w-full rounded-xl border border-[#d2d2d7] px-3.5 text-sm text-[#1d1d1f]"
                  />
                </div>

                <div>
                  <label htmlFor="sup-phone" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                    Số điện thoại
                  </label>
                  <input
                    id="sup-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0901234567"
                    className="h-11 w-full rounded-xl border border-[#d2d2d7] px-3.5 text-sm text-[#1d1d1f]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="sup-email" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                    Email liên hệ
                  </label>
                  <input
                    id="sup-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="sales@supplier.vn"
                    className={`h-11 w-full rounded-xl border px-3.5 text-sm text-[#1d1d1f] ${
                      fieldErrors.email ? 'border-[#e30000]' : 'border-[#d2d2d7]'
                    }`}
                  />
                  {fieldErrors.email && (
                    <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
                      {fieldErrors.email}
                    </p>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="sup-address" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                    Địa chỉ
                  </label>
                  <input
                    id="sup-address"
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Quận 1, TP. Hồ Chí Minh"
                    className="h-11 w-full rounded-xl border border-[#d2d2d7] px-3.5 text-sm text-[#1d1d1f]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="sup-terms" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                    Điều khoản thanh toán
                  </label>
                  <input
                    id="sup-terms"
                    type="text"
                    value={paymentTerms}
                    onChange={(e) => setPaymentTerms(e.target.value)}
                    placeholder="Thanh toán 100% trước khi giao hoặc công nợ 15 ngày"
                    className="h-11 w-full rounded-xl border border-[#d2d2d7] px-3.5 text-sm text-[#1d1d1f]"
                  />
                </div>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-[#1d1d1f]">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="size-4 accent-[#0071e3]"
                />
                Đang hợp tác (cho phép chọn khi tạo đơn mua hàng mới)
              </label>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-[#e8e8ed] px-6 py-4">
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="sk-btn sk-btn-secondary-neutral"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="sk-btn sk-btn-primary"
              >
                {saving ? 'Đang lưu…' : editing ? 'Lưu thay đổi' : 'Thêm nhà cung cấp'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toggle Active Confirmation */}
      <ConfirmActionModal
        open={Boolean(toggleTarget)}
        title={
          toggleTarget?.active
            ? 'Ngừng sử dụng nhà cung cấp?'
            : 'Kích hoạt lại nhà cung cấp?'
        }
        description={
          toggleTarget?.active
            ? `Nhà cung cấp "${toggleTarget.name}" sẽ không thể chọn khi tạo đơn mua mới. Mọi đơn mua hàng và phiếu nhập kho trước đây vẫn được bảo toàn nguyên vẹn.`
            : `Kích hoạt lại "${toggleTarget?.name}" để tiếp tục tạo đơn mua hàng mới.`
        }
        confirmLabel={toggleTarget?.active ? 'Ngừng hoạt động' : 'Kích hoạt lại'}
        destructive={Boolean(toggleTarget?.active)}
        pending={toggling}
        onConfirm={() => void confirmToggleActive()}
        onClose={() => setToggleTarget(null)}
      />
    </div>
  );
}
