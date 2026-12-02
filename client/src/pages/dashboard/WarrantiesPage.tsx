import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  AlertTriangle,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, parseApiError } from '../../api/client';
import type { DeviceDTO, WarrantyDTO, WarrantyStatus } from '../../contracts/types';
import {
  formatDateTimeVN,
  formatDateVN,
  formatVnd,
  WARRANTY_STATUS_LABEL,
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

const STATUS_FLOW: WarrantyStatus[] = [
  'received',
  'diagnosing',
  'waiting_customer_approval',
  'repairing',
  'sent_to_brand',
  'ready_for_pickup',
  'completed',
  'rejected',
];

const COMMON_ACCESSORIES = ['Thân máy', 'Hộp máy', 'Cáp sạc', 'Củ sạc', 'Khay SIM', 'Ốp lưng'];

export function WarrantiesPage() {
  const { user } = useOutletContext<DashboardOutletContext>();
  const canManage = hasPermission(user, 'warranties:manage');
  const canView = canManage || hasPermission(user, 'orders:read');

  const [tickets, setTickets] = useState<WarrantyDTO[]>([]);
  const [statusFilter, setStatusFilter] = useState<'' | WarrantyStatus>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [total, setTotal] = useState(0);
  const [hasNext, setHasNext] = useState(false);

  // Create Intake Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [lookupImei, setLookupImei] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [lookedUpDevice, setLookedUpDevice] = useState<DeviceDTO | null>(null);
  const [lookupMessage, setLookupMessage] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [issueDescription, setIssueDescription] = useState('');
  const [selectedAccessories, setSelectedAccessories] = useState<string[]>(['Thân máy']);
  const [extraAccessory, setExtraAccessory] = useState('');
  const [createErrors, setCreateErrors] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);

  // Update Workflow Modal
  const [activeTicket, setActiveTicket] = useState<WarrantyDTO | null>(null);
  const [nextStatus, setNextStatus] = useState<WarrantyStatus>('diagnosing');
  const [diagnosis, setDiagnosis] = useState('');
  const [estimatedFee, setEstimatedFee] = useState('0');
  const [approvedFee, setApprovedFee] = useState('0');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [replacementImei, setReplacementImei] = useState('');
  const [updateErrors, setUpdateErrors] = useState<Record<string, string>>({});
  const [updating, setUpdating] = useState(false);
  const [confirmCompleteOpen, setConfirmCompleteOpen] = useState(false);

  const loadWarranties = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setError('');
    try {
      const params: Record<string, string | number> = { page, limit: pageSize };
      if (statusFilter) params.status = statusFilter;
      if (searchQuery.trim()) params.q = searchQuery.trim();
      const res = await api.get('/warranties', { params });
      const list: WarrantyDTO[] = Array.isArray(res.data) ? res.data : (res.data?.data ?? []);
      setTickets(list);
      setTotal(Number(res.data?.pageInfo?.total ?? list.length));
      setHasNext(Boolean(res.data?.pageInfo?.hasNext));
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [canView, statusFilter, searchQuery, page, pageSize]);

  useEffect(() => {
    void loadWarranties();
  }, [loadWarranties]);

  const handleLookupImei = async () => {
    const imei = lookupImei.trim();
    if (!imei) {
      setCreateErrors((prev) => ({ ...prev, imei: 'Vui lòng nhập IMEI cần tra cứu.' }));
      return;
    }
    setLookingUp(true);
    setLookupMessage('');
    setLookedUpDevice(null);
    setCreateErrors({});
    try {
      const res = await api.get('/devices', { params: { imei, q: imei, limit: 10 } });
      const list: DeviceDTO[] = Array.isArray(res.data) ? res.data : (res.data?.data ?? []);
      const found =
        list.find((d) => d.imei === imei || d.secondaryImei === imei || d.serialNumber === imei) ??
        list[0];
      if (!found) {
        setLookupMessage(`Không tìm thấy thiết bị với IMEI "${imei}" trong hệ thống.`);
      } else {
        setLookedUpDevice(found);
        if (found.soldOrderId) {
          try {
            const ordRes = await api.get(`/orders/${found.soldOrderId}`);
            const ord = ordRes.data?.data ?? ordRes.data;
            if (ord?.customerName) setCustomerName(ord.customerName);
            if (ord?.customerPhone) setCustomerPhone(ord.customerPhone);
          } catch {
            // Optional auto-fill
          }
        }
      }
    } catch (err) {
      setLookupMessage(parseApiError(err).message);
    } finally {
      setLookingUp(false);
    }
  };

  const toggleAccessory = (acc: string) => {
    setSelectedAccessories((prev) =>
      prev.includes(acc) ? prev.filter((x) => x !== acc) : [...prev, acc],
    );
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!lookedUpDevice) errs.imei = 'Vui lòng tra cứu và xác nhận thiết bị theo IMEI trước.';
    if (!customerName.trim()) errs.customerName = 'Tên khách gửi máy là bắt buộc.';
    if (!customerPhone.trim()) errs.customerPhone = 'Số điện thoại liên hệ là bắt buộc.';
    if (!issueDescription.trim()) errs.issueDescription = 'Vui lòng mô tả tình trạng lỗi tiếp nhận.';
    if (Object.keys(errs).length > 0) {
      setCreateErrors(errs);
      return;
    }

    const accessories = [...selectedAccessories];
    if (extraAccessory.trim()) accessories.push(extraAccessory.trim());

    setCreating(true);
    setCreateErrors({});
    try {
      const res = await api.post('/warranties', {
        deviceId: lookedUpDevice!._id,
        imei: lookedUpDevice!.imei || lookupImei.trim(),
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        issueDescription: issueDescription.trim(),
        accessories,
      });
      const created: WarrantyDTO = res.data?.data ?? res.data;
      toast.success(`Đã tiếp nhận phiếu bảo hành ${created.code} (quyền sở hữu giữ hộ của khách).`);
      setCreateOpen(false);
      setLookupImei('');
      setLookedUpDevice(null);
      setCustomerName('');
      setCustomerPhone('');
      setIssueDescription('');
      setExtraAccessory('');
      setSelectedAccessories(['Thân máy']);
      await loadWarranties();
    } catch (err) {
      const parsed = parseApiError(err);
      if (parsed.fieldErrors) setCreateErrors(parsed.fieldErrors);
      toast.error(parsed.message);
    } finally {
      setCreating(false);
    }
  };

  const openUpdateModal = (ticket: WarrantyDTO) => {
    setActiveTicket(ticket);
    const currentIdx = STATUS_FLOW.indexOf(ticket.status);
    const suggested =
      currentIdx >= 0 && currentIdx < STATUS_FLOW.length - 2
        ? STATUS_FLOW[currentIdx + 1]
        : ticket.status;
    setNextStatus(suggested);
    setDiagnosis(ticket.diagnosis ?? '');
    setEstimatedFee(ticket.estimatedFee ?? '0');
    setApprovedFee(ticket.approvedFee ?? '0');
    setResolutionNotes(ticket.resolutionNotes ?? '');
    setReplacementImei(ticket.replacementImei ?? '');
    setUpdateErrors({});
  };

  const executeUpdateTicket = async () => {
    if (!activeTicket) return;
    setUpdating(true);
    setUpdateErrors({});
    try {
      await api.patch(`/warranties/${activeTicket._id}`, {
        status: nextStatus,
        diagnosis: diagnosis.trim() || undefined,
        estimatedFee: estimatedFee.replace(/[^\d]/g, '') || '0',
        approvedFee: approvedFee.replace(/[^\d]/g, '') || '0',
        resolutionNotes: resolutionNotes.trim() || undefined,
        replacementImei: replacementImei.trim() || undefined,
      });
      setConfirmCompleteOpen(false);
      setActiveTicket(null);
      toast.success(`Đã cập nhật phiếu bảo hành ${activeTicket.code} → ${WARRANTY_STATUS_LABEL[nextStatus]}`);
      await loadWarranties();
    } catch (err) {
      setConfirmCompleteOpen(false);
      const parsed = parseApiError(err);
      if (parsed.fieldErrors) setUpdateErrors(parsed.fieldErrors);
      toast.error(parsed.message);
    } finally {
      setUpdating(false);
    }
  };

  if (!canView) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Không có quyền xem Bảo hành"
          description="Chỉ nhân viên có quyền liên quan mới được tra cứu hoặc xử lý phiếu bảo hành."
          roleLabel={ROLE_LABELS[user.role] ?? user.role}
        />
      </div>
    );
  }

  const deviceInWarranty = lookedUpDevice?.warrantyExpiresAt
    ? new Date(lookedUpDevice.warrantyExpiresAt).getTime() >= Date.now()
    : false;

  return (
    <div className="px-4 lg:px-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] font-semibold tracking-tight text-[#1d1d1f]">
            Quản lý Bảo hành & Sửa chữa
          </h1>
          <p className="text-sm text-[#6e6e73]">
            Tra cứu IMEI đối chiếu lần bán gốc, quản lý quy trình kỹ thuật và bàn giao trả khách.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadWarranties()}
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
              Tiếp nhận bảo hành
            </button>
          )}
        </div>
      </div>

      {/* Mandatory Custody Banner */}
      <div className="rounded-[20px] bg-[#e8f2fc] border border-[#0071e3]/25 px-5 py-3.5 flex items-start gap-3 text-sm text-[#004a99]">
        <ShieldCheck className="size-5 shrink-0 text-[#0071e3] mt-0.5" aria-hidden="true" />
        <p className="leading-relaxed">
          <strong>Nguyên tắc giữ hộ (Custody):</strong> Máy khách gửi bảo hành thuộc quyền sở hữu khách —{' '}
          <strong>KHÔNG cộng vào tồn kho bán hàng</strong> (<code>inventory.stock</code>). Mọi sự kiện tiếp nhận và bàn giao trả máy được ghi nhận trên timeline IMEI.
        </p>
      </div>

      {/* Filters */}
      <div className="rounded-[24px] bg-white p-4 sm:p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[#6e6e73]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Tìm mã phiếu, IMEI, tên khách hoặc SĐT..."
            aria-label="Tìm kiếm phiếu bảo hành"
            className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] pl-10 pr-3 text-sm"
          />
        </div>
        <select
          aria-label="Lọc theo trạng thái bảo hành"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as '' | WarrantyStatus);
            setPage(1);
          }}
          className="min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm md:w-60"
        >
          <option value="">Tất cả trạng thái</option>
          {STATUS_FLOW.map((st) => (
            <option key={st} value={st}>
              {WARRANTY_STATUS_LABEL[st]}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      {loading ? (
        <PageSkeleton variant="table" />
      ) : error ? (
        <ErrorState
          title="Không thể tải danh sách bảo hành"
          message={error}
          onRetry={() => void loadWarranties()}
        />
      ) : tickets.length === 0 ? (
        <EmptyState
          icon={<Wrench className="size-6" aria-hidden="true" />}
          title="Chưa có phiếu bảo hành phù hợp"
          description="Bấm Tiếp nhận bảo hành để tra cứu IMEI và tạo phiếu mới."
          action={
            canManage ? (
              <button type="button" onClick={() => setCreateOpen(true)} className="sk-btn sk-btn-primary">
                Tiếp nhận máy bảo hành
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
                  <th className="px-5 py-3.5">Mã phiếu</th>
                  <th className="px-4 py-3.5">Thiết bị & IMEI</th>
                  <th className="px-4 py-3.5">Khách hàng</th>
                  <th className="px-4 py-3.5">Hạn bảo hành</th>
                  <th className="px-4 py-3.5">Trạng thái</th>
                  <th className="px-4 py-3.5 text-right">Phí dự kiến / duyệt</th>
                  <th className="px-5 py-3.5 text-right">Xử lý</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e8e8ed] text-sm">
                {tickets.map((t) => (
                  <tr key={t._id} className="hover:bg-[#f5f5f7]/60">
                    <td className="px-5 py-3.5">
                      <p className="font-mono font-semibold text-[#1d1d1f]">{t.code}</p>
                      <p className="text-xs text-[#6e6e73]">{formatDateTimeVN(t.createdAt)}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-medium text-[#1d1d1f]">{t.productName || t.sku}</p>
                      <Link
                        to={`/dashboard/devices/${t.deviceId}`}
                        className="text-xs font-mono text-[#0066cc] hover:underline no-underline"
                      >
                        IMEI: {t.imei || '—'}
                      </Link>
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <p className="font-semibold text-[#1d1d1f]">{t.customerName}</p>
                      <p className="text-[#6e6e73]">{t.customerPhone}</p>
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <StatusBadge
                        tone={t.inWarranty ? 'success' : 'warning'}
                        label={t.inWarranty ? 'Trong hạn BH' : 'Ngoài hạn / Dịch vụ'}
                      />
                      <p className="text-[#6e6e73] mt-1">
                        Hết hạn: {formatDateVN(t.warrantyExpiresAt)}
                      </p>
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={t.status} domain="warranty" />
                    </td>
                    <td className="px-4 py-3.5 text-right text-xs">
                      <p className="font-semibold text-[#1d1d1f]">{formatVnd(t.approvedFee ?? t.estimatedFee ?? '0')}</p>
                      {t.replacementImei && (
                        <p className="font-mono text-[#5c2d91]">Đổi IMEI: {t.replacementImei}</p>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {canManage ? (
                        <button
                          type="button"
                          onClick={() => openUpdateModal(t)}
                          className="sk-btn sk-btn-secondary py-1.5 px-3 text-xs"
                        >
                          Cập nhật quy trình
                        </button>
                      ) : (
                        <span className="text-xs text-[#6e6e73]">Chỉ xem tiến độ</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={page}
            pageSize={pageSize}
            total={total}
            hasNext={hasNext}
            unitLabel="phiếu bảo hành"
            pageSizeOptions={[10, 15, 30]}
            onPageChange={setPage}
            onPageSizeChange={(next) => {
              setPageSize(next);
              setPage(1);
            }}
          />
        </div>
      )}

      {/* CREATE WARRANTY INTAKE MODAL */}
      {createOpen && (
        <div
          className="fixed inset-0 z-[9990] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="war-create-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !creating) setCreateOpen(false);
          }}
        >
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-[28px] bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="war-create-title" className="text-xl font-semibold text-[#1d1d1f]">
                Tiếp nhận máy bảo hành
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

            <div className="rounded-xl bg-[#fff4eb] px-4 py-2.5 text-xs text-[#b64400] flex items-center gap-2">
              <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
              <span>Máy khách gửi bảo hành thuộc quyền sở hữu khách — KHÔNG cộng vào tồn kho bán hàng.</span>
            </div>

            {/* Step 1: IMEI Lookup */}
            <div className="space-y-2">
              <label htmlFor="war-imei-lookup" className="block text-xs font-medium text-[#424245]">
                Tra cứu IMEI thiết bị *
              </label>
              <div className="flex gap-2">
                <input
                  id="war-imei-lookup"
                  type="text"
                  value={lookupImei}
                  onChange={(e) => setLookupImei(e.target.value)}
                  placeholder="Nhập IMEI 15 số để đối chiếu lần bán gốc..."
                  aria-invalid={Boolean(createErrors.imei)}
                  className="flex-1 min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm font-mono"
                />
                <button
                  type="button"
                  disabled={lookingUp}
                  onClick={() => void handleLookupImei()}
                  className="sk-btn sk-btn-primary min-h-[44px]"
                >
                  {lookingUp ? 'Đang tra...' : 'Tra cứu IMEI'}
                </button>
              </div>
              {createErrors.imei && <p className="text-xs text-[#e30000]">{createErrors.imei}</p>}
              {lookupMessage && <p className="text-xs text-[#e30000]">{lookupMessage}</p>}

              {lookedUpDevice && (
                <div className="rounded-2xl bg-[#f5f5f7] p-4 text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#1d1d1f]">
                      {lookedUpDevice.productName || lookedUpDevice.sku} ({lookedUpDevice.sku})
                    </span>
                    <StatusBadge
                      tone={deviceInWarranty ? 'success' : 'warning'}
                      label={deviceInWarranty ? 'Còn hạn bảo hành' : 'Ngoài hạn / Chưa có hạn BH'}
                    />
                  </div>
                  <p className="text-[#424245]">
                    IMEI: <strong className="font-mono">{lookedUpDevice.imei || '—'}</strong> · Trạng thái kho:{' '}
                    <strong>{lookedUpDevice.status}</strong>
                  </p>
                  <p className="text-[#424245]">
                    Ngày bán: <strong>{formatDateVN(lookedUpDevice.soldAt)}</strong> · Hạn bảo hành snapshot:{' '}
                    <strong>{formatDateVN(lookedUpDevice.warrantyExpiresAt)}</strong>
                    {lookedUpDevice.soldOrderId && (
                      <>
                        {' '}·{' '}
                        <Link
                          to={`/dashboard/orders/${lookedUpDevice.soldOrderId}`}
                          className="text-[#0066cc] underline"
                        >
                          Xem đơn gốc
                        </Link>
                      </>
                    )}
                  </p>
                </div>
              )}
            </div>

            <form onSubmit={handleCreateTicket} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="war-cust-name" className="block text-xs font-medium text-[#424245] mb-1">
                    Tên khách hàng *
                  </label>
                  <input
                    id="war-cust-name"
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
                  <label htmlFor="war-cust-phone" className="block text-xs font-medium text-[#424245] mb-1">
                    Số điện thoại *
                  </label>
                  <input
                    id="war-cust-phone"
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

              {/* Accessories checklist */}
              <div className="space-y-2">
                <span className="block text-xs font-medium text-[#424245]">
                  Phụ kiện bàn giao kèm theo
                </span>
                <div className="flex flex-wrap gap-2">
                  {COMMON_ACCESSORIES.map((acc) => {
                    const checked = selectedAccessories.includes(acc);
                    return (
                      <button
                        key={acc}
                        type="button"
                        aria-pressed={checked}
                        onClick={() => toggleAccessory(acc)}
                        className={`rounded-full px-3 py-1.5 text-xs font-medium border cursor-pointer ${
                          checked
                            ? 'bg-[#1d1d1f] text-white border-[#1d1d1f]'
                            : 'bg-white text-[#424245] border-[#d2d2d7]'
                        }`}
                      >
                        {acc}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  value={extraAccessory}
                  onChange={(e) => setExtraAccessory(e.target.value)}
                  placeholder="Phụ kiện khác (nếu có)..."
                  className="w-full min-h-[40px] rounded-xl border border-[#d2d2d7] px-3 text-xs"
                />
              </div>

              <div>
                <label htmlFor="war-issue" className="block text-xs font-medium text-[#424245] mb-1">
                  Mô tả lỗi & tình trạng ngoại quan khi nhận *
                </label>
                <textarea
                  id="war-issue"
                  rows={3}
                  value={issueDescription}
                  onChange={(e) => setIssueDescription(e.target.value)}
                  aria-invalid={Boolean(createErrors.issueDescription)}
                  placeholder="VD: Màn hình sọc xanh khi tăng độ sáng, pin tụt nhanh..."
                  className="w-full rounded-xl border border-[#d2d2d7] p-3 text-sm"
                />
                {createErrors.issueDescription && (
                  <p className="mt-1 text-xs text-[#e30000]">{createErrors.issueDescription}</p>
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
                  {creating ? 'Đang tạo phiếu...' : 'Tạo phiếu bảo hành'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* UPDATE WORKFLOW MODAL */}
      {activeTicket && (
        <div
          className="fixed inset-0 z-[9990] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="war-update-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !updating) setActiveTicket(null);
          }}
        >
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-[28px] bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 id="war-update-title" className="text-xl font-semibold text-[#1d1d1f]">
                  Cập nhật phiếu {activeTicket.code}
                </h2>
                <p className="text-xs text-[#6e6e73]">
                  IMEI: {activeTicket.imei || '—'} · Khách: {activeTicket.customerName}
                </p>
              </div>
              <button
                type="button"
                aria-label="Đóng hộp thoại"
                onClick={() => setActiveTicket(null)}
                className="sk-iconcontrol cursor-pointer"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="rounded-2xl bg-[#f5f5f7] p-3.5 text-xs space-y-1">
              <p className="font-semibold text-[#1d1d1f]">Lỗi tiếp nhận: {activeTicket.issueDescription}</p>
              <p className="text-[#424245]">
                Phụ kiện kèm: {activeTicket.accessories?.join(', ') || 'Không có'}
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label htmlFor="war-next-status" className="block text-xs font-medium text-[#424245] mb-1">
                  Trạng thái tiếp theo
                </label>
                <select
                  id="war-next-status"
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as WarrantyStatus)}
                  className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                >
                  {STATUS_FLOW.map((st) => (
                    <option key={st} value={st}>
                      {WARRANTY_STATUS_LABEL[st]}
                    </option>
                  ))}
                </select>
                {updateErrors.status && (
                  <p className="mt-1 text-xs text-[#e30000]">{updateErrors.status}</p>
                )}
              </div>

              <div>
                <label htmlFor="war-diagnosis" className="block text-xs font-medium text-[#424245] mb-1">
                  Kết quả chẩn đoán kỹ thuật
                </label>
                <textarea
                  id="war-diagnosis"
                  rows={2}
                  value={diagnosis}
                  onChange={(e) => setDiagnosis(e.target.value)}
                  className="w-full rounded-xl border border-[#d2d2d7] p-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="war-est-fee" className="block text-xs font-medium text-[#424245] mb-1">
                    Phí dự kiến (VND)
                  </label>
                  <input
                    id="war-est-fee"
                    type="number"
                    min={0}
                    value={estimatedFee}
                    onChange={(e) => setEstimatedFee(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="war-app-fee" className="block text-xs font-medium text-[#424245] mb-1">
                    Phí khách đã duyệt (VND)
                  </label>
                  <input
                    id="war-app-fee"
                    type="number"
                    min={0}
                    value={approvedFee}
                    onChange={(e) => setApprovedFee(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="war-repl-imei" className="block text-xs font-medium text-[#424245] mb-1">
                  IMEI máy đổi trả từ hãng (nếu đổi mới)
                </label>
                <input
                  id="war-repl-imei"
                  type="text"
                  value={replacementImei}
                  onChange={(e) => setReplacementImei(e.target.value)}
                  placeholder="Để trống nếu sửa chữa máy gốc"
                  className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm font-mono"
                />
              </div>

              <div>
                <label htmlFor="war-res-notes" className="block text-xs font-medium text-[#424245] mb-1">
                  Ghi chú xử lý / bàn giao
                </label>
                <textarea
                  id="war-res-notes"
                  rows={2}
                  value={resolutionNotes}
                  onChange={(e) => setResolutionNotes(e.target.value)}
                  className="w-full rounded-xl border border-[#d2d2d7] p-3 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#e8e8ed]">
                <button
                  type="button"
                  disabled={updating}
                  onClick={() => setActiveTicket(null)}
                  className="sk-btn sk-btn-secondary-neutral min-h-[44px]"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  disabled={updating}
                  onClick={() => {
                    if (nextStatus === 'completed' || nextStatus === 'rejected') {
                      setConfirmCompleteOpen(true);
                    } else {
                      void executeUpdateTicket();
                    }
                  }}
                  className="sk-btn sk-btn-primary min-h-[44px]"
                >
                  {updating ? 'Đang lưu...' : 'Lưu trạng thái'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmActionModal
        open={confirmCompleteOpen}
        title={
          nextStatus === 'completed'
            ? 'Xác nhận bàn giao trả máy cho khách'
            : 'Xác nhận từ chối bảo hành'
        }
        description={
          nextStatus === 'completed'
            ? `Hoàn tất phiếu ${activeTicket?.code} và ghi nhận sự kiện warranty_out trên timeline thiết bị.`
            : `Chuyển phiếu ${activeTicket?.code} sang trạng thái Từ chối và trả máy lại cho khách.`
        }
        affectedCount={1}
        affectedUnit="thiết bị khách"
        affectedAmountVnd={approvedFee}
        destructive={nextStatus === 'rejected'}
        pending={updating}
        onConfirm={() => void executeUpdateTicket()}
        onClose={() => setConfirmCompleteOpen(false)}
      />
    </div>
  );
}

export default WarrantiesPage;
