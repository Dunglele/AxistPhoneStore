import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  Edit2,
  Eye,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, parseApiError } from '../../api/client';
import type {
  CustomerAddressDTO,
  CustomerDTO,
  OrderDTO,
  PageInfo,
  WarrantyDTO,
} from '../../contracts/types';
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

const MAX_ADDRESSES = 5;

function emptyAddress(isDefault = false): CustomerAddressDTO {
  return { label: 'Nhà riêng', recipient: '', phone: '', address: '', isDefault };
}

export function CustomersPage() {
  const { user } = useOutletContext<DashboardOutletContext>();

  const canRead = hasPermission(user, 'customers:read') || hasPermission(user, 'customers:write');
  const canWrite = hasPermission(user, 'customers:write');

  const [customers, setCustomers] = useState<CustomerDTO[]>([]);
  const [pageInfo, setPageInfo] = useState<PageInfo>({
    page: 1,
    limit: 20,
    total: 0,
    hasNext: false,
  });
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Create/Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerDTO | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [addresses, setAddresses] = useState<CustomerAddressDTO[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // Detail Panel (Orders & Warranties)
  const [viewingCustomer, setViewingCustomer] = useState<CustomerDTO | null>(null);
  const [custOrders, setCustOrders] = useState<OrderDTO[]>([]);
  const [custWarranties, setCustWarranties] = useState<WarrantyDTO[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadCustomers = useCallback(async () => {
    if (!canRead) return;
    setLoading(true);
    setError('');
    try {
      const params: Record<string, string | number> = { page, limit: 20 };
      if (query.trim()) params.q = query.trim();
      const res = await api.get('/customers', { params });
      const list: CustomerDTO[] = Array.isArray(res.data) ? res.data : (res.data?.data ?? []);
      setCustomers(list);
      if (res.data?.pageInfo) setPageInfo(res.data.pageInfo);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [canRead, page, query]);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  const openCreateModal = () => {
    setEditingCustomer(null);
    setFullName('');
    setPhone('');
    setEmail('');
    setNotes('');
    setAddresses([]);
    setFieldErrors({});
    setModalOpen(true);
  };

  const openEditModal = (c: CustomerDTO) => {
    setEditingCustomer(c);
    setFullName(c.fullName);
    setPhone(c.phoneNormalized ?? '');
    setEmail(c.emailNormalized ?? '');
    setNotes(c.notes ?? '');
    setAddresses(c.addresses?.map((a) => ({ ...a })) ?? []);
    setFieldErrors({});
    setModalOpen(true);
  };

  const openDetailPanel = async (c: CustomerDTO) => {
    setViewingCustomer(c);
    setCustOrders([]);
    setCustWarranties([]);
    setDetailLoading(true);
    try {
      const [ordRes, warRes] = await Promise.allSettled([
        api.get('/orders', { params: { customerId: c._id, limit: 20 } }),
        api.get('/warranties', { params: { customerId: c._id, limit: 20 } }),
      ]);
      if (ordRes.status === 'fulfilled') {
        const list = Array.isArray(ordRes.value.data)
          ? ordRes.value.data
          : (ordRes.value.data?.data ?? []);
        setCustOrders(list);
      }
      if (warRes.status === 'fulfilled') {
        const list = Array.isArray(warRes.value.data)
          ? warRes.value.data
          : (warRes.value.data?.data ?? []);
        setCustWarranties(list);
      }
    } finally {
      setDetailLoading(false);
    }
  };

  const handleAddAddress = () => {
    if (addresses.length >= MAX_ADDRESSES) {
      toast.warning(`Mỗi khách hàng chỉ được lưu tối đa ${MAX_ADDRESSES} địa chỉ.`);
      return;
    }
    setAddresses((prev) => [...prev, emptyAddress(prev.length === 0)]);
  };

  const updateAddress = (idx: number, patch: Partial<CustomerAddressDTO>) => {
    setAddresses((prev) =>
      prev.map((a, i) => {
        if (patch.isDefault && i !== idx) return { ...a, isDefault: false };
        return i === idx ? { ...a, ...patch } : a;
      }),
    );
  };

  const removeAddress = (idx: number) => {
    setAddresses((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!fullName.trim()) errs.fullName = 'Họ tên khách hàng là bắt buộc.';
    if (addresses.length > MAX_ADDRESSES) {
      errs.addresses = `Tối đa ${MAX_ADDRESSES} địa chỉ cho mỗi khách hàng.`;
    }
    addresses.forEach((a, idx) => {
      if (!a.recipient.trim()) errs[`addresses[${idx}].recipient`] = 'Nhập tên người nhận.';
      if (!a.phone.trim()) errs[`addresses[${idx}].phone`] = 'Nhập SĐT nhận hàng.';
      if (!a.address.trim()) errs[`addresses[${idx}].address`] = 'Nhập địa chỉ chi tiết.';
    });

    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }

    setSaving(true);
    setFieldErrors({});
    const payload = {
      fullName: fullName.trim(),
      phone: phone.trim() || undefined,
      email: email.trim() || undefined,
      notes: notes.trim() || undefined,
      addresses,
    };

    try {
      if (editingCustomer) {
        await api.patch(`/customers/${editingCustomer._id}`, payload);
        toast.success(`Đã cập nhật hồ sơ khách hàng ${fullName.trim()}`);
      } else {
        await api.post('/customers', payload);
        toast.success(`Đã tạo hồ sơ khách hàng ${fullName.trim()}`);
      }
      setModalOpen(false);
      await loadCustomers();
    } catch (err) {
      const parsed = parseApiError(err);
      if (parsed.fieldErrors) setFieldErrors(parsed.fieldErrors);
      toast.error(parsed.message);
    } finally {
      setSaving(false);
    }
  };

  if (!canRead) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Không có quyền truy cập hồ sơ khách hàng"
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
            Quản lý Khách hàng
          </h1>
          <p className="text-sm text-[#6e6e73]">
            Hồ sơ khách hàng độc lập với tài khoản đăng nhập, hỗ trợ tối đa 5 địa chỉ giao hàng và lịch sử đơn/bảo hành.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadCustomers()}
            className="sk-btn sk-btn-secondary-neutral min-h-[44px]"
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            Làm mới
          </button>
          {canWrite && (
            <button
              type="button"
              onClick={openCreateModal}
              className="sk-btn sk-btn-primary min-h-[44px]"
            >
              <UserPlus className="size-4" aria-hidden="true" />
              Thêm khách hàng
            </button>
          )}
        </div>
      </div>

      {/* Search Bar */}
      <div className="rounded-[24px] bg-white p-4 sm:p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setQuery(searchInput.trim());
          }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[#6e6e73]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm theo họ tên, số điện thoại hoặc email..."
              aria-label="Tìm kiếm khách hàng"
              className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] pl-10 pr-3 text-sm"
            />
          </div>
          <button type="submit" className="sk-btn sk-btn-primary min-h-[44px]">
            Tìm kiếm
          </button>
          {query && (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setQuery('');
                setPage(1);
              }}
              className="sk-btn sk-btn-secondary-neutral min-h-[44px]"
            >
              Xóa lọc
            </button>
          )}
        </form>
      </div>

      {/* Main Content */}
      {loading ? (
        <PageSkeleton variant="table" />
      ) : error ? (
        <ErrorState
          title="Không thể tải danh sách khách hàng"
          message={error}
          onRetry={() => void loadCustomers()}
        />
      ) : customers.length === 0 ? (
        <EmptyState
          title="Chưa có khách hàng phù hợp"
          description="Tạo hồ sơ khách hàng mới hoặc điều chỉnh từ khóa tìm kiếm."
          action={
            canWrite ? (
              <button type="button" onClick={openCreateModal} className="sk-btn sk-btn-primary">
                Thêm khách hàng đầu tiên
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
                  <th className="px-5 py-3.5">Khách hàng</th>
                  <th className="px-4 py-3.5">Liên hệ</th>
                  <th className="px-4 py-3.5">Địa chỉ</th>
                  <th className="px-4 py-3.5 text-right">Số đơn</th>
                  <th className="px-4 py-3.5 text-right">Tổng chi tiêu</th>
                  <th className="px-5 py-3.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e8e8ed] text-sm">
                {customers.map((c) => (
                  <tr key={c._id} className="hover:bg-[#f5f5f7]/60">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-[#1d1d1f]">{c.fullName}</p>
                      {c.notes && <p className="text-xs text-[#6e6e73] truncate max-w-xs">{c.notes}</p>}
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <p className="font-medium text-[#1d1d1f]">{c.phoneNormalized || '—'}</p>
                      <p className="text-[#6e6e73]">{c.emailNormalized || '—'}</p>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#424245]">
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#f5f5f7] px-2.5 py-1 font-medium">
                        <MapPin className="size-3" aria-hidden="true" />
                        {c.addresses?.length ?? 0}/{MAX_ADDRESSES} địa chỉ
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right font-medium">{c.orderCount ?? 0}</td>
                    <td className="px-4 py-3.5 text-right font-semibold text-[#1d1d1f]">
                      {formatVnd(c.totalSpent ?? '0')}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void openDetailPanel(c)}
                          className="sk-btn sk-btn-secondary py-1.5 px-3 text-xs"
                        >
                          <Eye className="size-3.5" aria-hidden="true" />
                          Hồ sơ
                        </button>
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => openEditModal(c)}
                            className="sk-btn sk-btn-secondary-neutral py-1.5 px-3 text-xs"
                          >
                            <Edit2 className="size-3.5" aria-hidden="true" />
                            Sửa
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-[#e8e8ed] px-5 py-3 text-xs text-[#6e6e73]">
            <span>
              Trang {pageInfo.page} · Tổng {pageInfo.total} khách hàng
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="sk-btn sk-btn-secondary-neutral py-1.5 px-3 text-xs"
              >
                Trước
              </button>
              <button
                type="button"
                disabled={!pageInfo.hasNext}
                onClick={() => setPage((p) => p + 1)}
                className="sk-btn sk-btn-secondary-neutral py-1.5 px-3 text-xs"
              >
                Sau
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Detail Modal (Customer Orders & Warranties) */}
      {viewingCustomer && (
        <div
          className="fixed inset-0 z-[9990] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cust-detail-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setViewingCustomer(null);
          }}
        >
          <div className="w-full max-w-3xl max-h-[88vh] overflow-y-auto rounded-[28px] bg-white p-6 shadow-xl space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="cust-detail-title" className="text-xl font-semibold text-[#1d1d1f]">
                  {viewingCustomer.fullName}
                </h2>
                <p className="text-xs text-[#6e6e73] mt-0.5">
                  SĐT: {viewingCustomer.phoneNormalized || '—'} · Email:{' '}
                  {viewingCustomer.emailNormalized || '—'} · Tổng chi tiêu:{' '}
                  <strong className="text-[#1d1d1f]">{formatVnd(viewingCustomer.totalSpent ?? '0')}</strong>
                </p>
              </div>
              <button
                type="button"
                aria-label="Đóng hồ sơ"
                onClick={() => setViewingCustomer(null)}
                className="sk-iconcontrol cursor-pointer"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            {/* Saved Addresses */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
                Sổ địa chỉ ({viewingCustomer.addresses?.length ?? 0}/{MAX_ADDRESSES})
              </h3>
              {viewingCustomer.addresses?.length ? (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {viewingCustomer.addresses.map((addr, idx) => (
                    <div key={idx} className="rounded-2xl bg-[#f5f5f7] p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#1d1d1f]">{addr.label}</span>
                        {addr.isDefault && <StatusBadge tone="info" label="Mặc định" />}
                      </div>
                      <p className="font-medium text-[#424245]">
                        {addr.recipient} · {addr.phone}
                      </p>
                      <p className="text-[#6e6e73]">{addr.address}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#6e6e73]">Chưa lưu địa chỉ giao hàng nào.</p>
              )}
            </div>

            {detailLoading ? (
              <PageSkeleton variant="table" />
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {/* Customer Orders */}
                <div className="rounded-2xl border border-[#e8e8ed] p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#1d1d1f]">
                    <ShoppingBag className="size-4 text-[#0071e3]" aria-hidden="true" />
                    Đơn hàng gần đây ({custOrders.length})
                  </div>
                  {custOrders.length === 0 ? (
                    <p className="text-xs text-[#6e6e73]">Chưa có đơn hàng nào gắn với hồ sơ này.</p>
                  ) : (
                    <ul className="divide-y divide-[#e8e8ed] text-xs">
                      {custOrders.map((o) => (
                        <li key={o._id} className="py-2 flex items-center justify-between gap-2">
                          <div>
                            <Link
                              to={`/dashboard/orders/${o._id}`}
                              onClick={() => setViewingCustomer(null)}
                              className="font-mono font-semibold text-[#0066cc] hover:underline no-underline"
                            >
                              {o.code}
                            </Link>
                            <p className="text-[#6e6e73]">{formatDateTimeVN(o.createdAt)}</p>
                          </div>
                          <div className="text-right">
                            <p className="font-semibold text-[#1d1d1f]">{formatVnd(o.total)}</p>
                            <StatusBadge status={o.status} domain="order" />
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Customer Warranties */}
                <div className="rounded-2xl border border-[#e8e8ed] p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#1d1d1f]">
                    <ShieldCheck className="size-4 text-[#008009]" aria-hidden="true" />
                    Phiếu bảo hành ({custWarranties.length})
                  </div>
                  {custWarranties.length === 0 ? (
                    <p className="text-xs text-[#6e6e73]">Chưa phát sinh phiếu bảo hành.</p>
                  ) : (
                    <ul className="divide-y divide-[#e8e8ed] text-xs">
                      {custWarranties.map((w) => (
                        <li key={w._id} className="py-2 flex items-center justify-between gap-2">
                          <div>
                            <p className="font-mono font-semibold text-[#1d1d1f]">{w.code}</p>
                            <p className="text-[#6e6e73]">
                              {w.sku} · IMEI: {w.imei || '—'}
                            </p>
                          </div>
                          <StatusBadge status={w.status} domain="warranty" />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-[9990] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cust-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setModalOpen(false);
          }}
        >
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-[28px] bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 id="cust-modal-title" className="text-xl font-semibold text-[#1d1d1f]">
                {editingCustomer ? 'Cập nhật hồ sơ khách hàng' : 'Thêm khách hàng mới'}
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

            <form onSubmit={handleSaveCustomer} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label htmlFor="c-fullname" className="block text-xs font-medium text-[#424245] mb-1">
                    Họ và tên *
                  </label>
                  <input
                    id="c-fullname"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    aria-invalid={Boolean(fieldErrors.fullName)}
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                  />
                  {fieldErrors.fullName && (
                    <p className="mt-1 text-xs text-[#e30000]">{fieldErrors.fullName}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="c-phone" className="block text-xs font-medium text-[#424245] mb-1">
                    Số điện thoại
                  </label>
                  <input
                    id="c-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    aria-invalid={Boolean(fieldErrors.phone)}
                    placeholder="090xxxxxxx"
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                  />
                  {fieldErrors.phone && (
                    <p className="mt-1 text-xs text-[#e30000]">{fieldErrors.phone}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="c-email" className="block text-xs font-medium text-[#424245] mb-1">
                    Email
                  </label>
                  <input
                    id="c-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    aria-invalid={Boolean(fieldErrors.email)}
                    placeholder="khach@example.com"
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                  />
                  {fieldErrors.email && (
                    <p className="mt-1 text-xs text-[#e30000]">{fieldErrors.email}</p>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="c-notes" className="block text-xs font-medium text-[#424245] mb-1">
                    Ghi chú nội bộ
                  </label>
                  <input
                    id="c-notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Khách VIP, ưu tiên giao giờ hành chính..."
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                  />
                </div>
              </div>

              {/* Addresses Editor (max 5) */}
              <div className="space-y-3 border-t border-[#e8e8ed] pt-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase text-[#6e6e73]">
                    Địa chỉ giao hàng ({addresses.length}/{MAX_ADDRESSES})
                  </span>
                  <button
                    type="button"
                    disabled={addresses.length >= MAX_ADDRESSES}
                    onClick={handleAddAddress}
                    className="sk-btn sk-btn-secondary py-1.5 px-3 text-xs"
                  >
                    <Plus className="size-3.5" aria-hidden="true" />
                    Thêm địa chỉ
                  </button>
                </div>
                {fieldErrors.addresses && (
                  <p className="text-xs text-[#e30000]">{fieldErrors.addresses}</p>
                )}

                {addresses.map((addr, idx) => (
                  <div key={idx} className="rounded-2xl bg-[#f5f5f7] p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#1d1d1f]">Địa chỉ #{idx + 1}</span>
                      <div className="flex items-center gap-3">
                        <label className="inline-flex items-center gap-1.5 text-xs text-[#424245] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(addr.isDefault)}
                            onChange={(e) => updateAddress(idx, { isDefault: e.target.checked })}
                          />
                          Mặc định
                        </label>
                        <button
                          type="button"
                          aria-label={`Xóa địa chỉ ${idx + 1}`}
                          onClick={() => removeAddress(idx)}
                          className="text-[#e30000] bg-transparent border-0 cursor-pointer"
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <input
                        type="text"
                        value={addr.label}
                        onChange={(e) => updateAddress(idx, { label: e.target.value })}
                        placeholder="Nhãn (Nhà / Công ty)"
                        className="min-h-[40px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs"
                      />
                      <div>
                        <input
                          type="text"
                          value={addr.recipient}
                          onChange={(e) => updateAddress(idx, { recipient: e.target.value })}
                          placeholder="Người nhận *"
                          className="w-full min-h-[40px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs"
                        />
                        {fieldErrors[`addresses[${idx}].recipient`] && (
                          <p className="text-[11px] text-[#e30000] mt-0.5">
                            {fieldErrors[`addresses[${idx}].recipient`]}
                          </p>
                        )}
                      </div>
                      <div>
                        <input
                          type="tel"
                          value={addr.phone}
                          onChange={(e) => updateAddress(idx, { phone: e.target.value })}
                          placeholder="SĐT nhận *"
                          className="w-full min-h-[40px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs"
                        />
                        {fieldErrors[`addresses[${idx}].phone`] && (
                          <p className="text-[11px] text-[#e30000] mt-0.5">
                            {fieldErrors[`addresses[${idx}].phone`]}
                          </p>
                        )}
                      </div>
                    </div>
                    <div>
                      <input
                        type="text"
                        value={addr.address}
                        onChange={(e) => updateAddress(idx, { address: e.target.value })}
                        placeholder="Số nhà, đường, phường/xã, quận/huyện, tỉnh/thành *"
                        className="w-full min-h-[40px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs"
                      />
                      {fieldErrors[`addresses[${idx}].address`] && (
                        <p className="text-[11px] text-[#e30000] mt-0.5">
                          {fieldErrors[`addresses[${idx}].address`]}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>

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
                  {saving ? 'Đang lưu...' : editingCustomer ? 'Lưu thay đổi' : 'Tạo khách hàng'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default CustomersPage;
