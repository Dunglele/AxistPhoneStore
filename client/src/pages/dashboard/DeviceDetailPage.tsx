import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  BatteryCharging,
  Clock,
  Cpu,
  FileText,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  User as UserIcon,
} from 'lucide-react';
import { api, parseApiError } from '../../api/client';
import type {
  DeviceDTO,
  DeviceEventDTO,
  DeviceEventType,
  UserDTO,
} from '../../contracts/types';
import { hasPermission, ROLE_LABELS } from '../../contracts/permissions';
import {
  formatDateTimeVN,
  formatDateVN,
  formatVnd,
} from '../../contracts/format';
import { StatusBadge, type BadgeTone } from '../../components/store/StatusBadge';
import {
  EmptyState,
  ErrorState,
  PageSkeleton,
  PermissionDeniedState,
} from '../../components/store/FeedbackStates';

const EVENT_META: Record<DeviceEventType, { label: string; tone: BadgeTone }> = {
  import: { label: 'Nhập kho từ nhà cung cấp', tone: 'success' },
  reserve: { label: 'Giữ chỗ cho đơn hàng', tone: 'info' },
  release: { label: 'Giải phóng giữ chỗ', tone: 'neutral' },
  ship: { label: 'Xuất kho giao vận', tone: 'info' },
  sale: { label: 'Bán & Bàn giao khách hàng', tone: 'success' },
  delivery_failed: { label: 'Giao hàng thất bại', tone: 'danger' },
  return_received: { label: 'Nhận hàng trả về khu cách ly', tone: 'warning' },
  warranty_in: { label: 'Tiếp nhận bảo hành (giữ hộ)', tone: 'purple' },
  warranty_out: { label: 'Hoàn trả máy sau bảo hành', tone: 'success' },
  trade_in: { label: 'Thu cũ đổi mới vào kho cách ly', tone: 'purple' },
  resale_approved: { label: 'Duyệt tái bán máy cũ', tone: 'success' },
  stock_adjustment: { label: 'Điều chỉnh kiểm kê kho', tone: 'warning' },
};

const GRADE_LABEL: Record<string, string> = {
  new: 'Mới 100% nguyên seal',
  like_new: 'Như mới (99%)',
  good: 'Tốt',
  fair: 'Khá / Có trầy nhẹ',
  damaged: 'Hư hỏng / Cần sửa',
};

const SOURCE_TYPE_LABEL: Record<string, string> = {
  goods_receipt: 'Phiếu nhập kho',
  order: 'Đơn hàng',
  warranty: 'Phiếu bảo hành',
  trade_in: 'Phiếu thu cũ',
  return: 'Phiếu đổi trả',
  shipment: 'Vận đơn giao hàng',
  stock_count: 'Phiếu kiểm kê',
};

export function DeviceDetailPage() {
  const { user } = useOutletContext<{ user: UserDTO }>();
  const { id } = useParams<{ id: string }>();

  const canRead =
    hasPermission(user, 'inventory:read') || hasPermission(user, 'inventory:write');
  const canViewCost = hasPermission(user, 'reports:cost');

  const [device, setDevice] = useState<DeviceDTO | null>(null);
  const [events, setEvents] = useState<DeviceEventDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDevice = useCallback(async () => {
    if (!id) {
      setError('Thiếu mã định danh thiết bị trên đường dẫn.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [devRes, evRes] = await Promise.all([
        api.get(`/devices/${id}`),
        api.get(`/devices/${id}/events`, { params: { limit: 100 } }),
      ]);
      const devData = (devRes.data?.data ?? devRes.data) as DeviceDTO;
      const evData = Array.isArray(evRes.data?.data)
        ? (evRes.data.data as DeviceEventDTO[])
        : [];
      setDevice(devData);
      setEvents(evData);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (canRead) {
      void loadDevice();
    } else {
      setLoading(false);
    }
  }, [canRead, loadDevice]);

  if (!canRead) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Bạn không có quyền xem chi tiết vòng đời thiết bị"
          roleLabel={ROLE_LABELS[user.role] ?? user.role}
        />
      </div>
    );
  }

  if (loading) {
    return <PageSkeleton variant="detail" />;
  }

  if (error || !device) {
    return (
      <div className="px-4 lg:px-6">
        <ErrorState
          title="Không thể tải hồ sơ thiết bị"
          message={error ?? 'Thiết bị không tồn tại.'}
          onRetry={() => void loadDevice()}
          secondaryAction={
            <Link to="/dashboard/inventory" className="sk-btn sk-btn-secondary-neutral">
              Về sổ tồn kho
            </Link>
          }
        />
      </div>
    );
  }

  const showCost = canViewCost && device.currentCost !== undefined;

  return (
    <div className="space-y-6 px-4 lg:px-6">
      {/* Top Breadcrumb & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/dashboard/inventory"
          className="inline-flex items-center gap-2 text-sm font-medium text-[#0066cc] hover:underline"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Quay lại Tồn kho & Sổ thiết bị
        </Link>
        <button
          type="button"
          onClick={() => void loadDevice()}
          className="sk-btn sk-btn-secondary-neutral px-3.5 py-2 text-xs"
        >
          <RefreshCw className="size-3.5" aria-hidden="true" />
          Làm mới lịch sử
        </button>
      </div>

      {/* Hero Identity Card */}
      <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] sm:p-7">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-[#f5f5f7] px-2.5 py-1 font-mono text-xs font-semibold text-[#1d1d1f]">
                {device.sku}
              </span>
              <StatusBadge status={device.status} domain="device" />
              <StatusBadge
                label={
                  device.ownership === 'store'
                    ? 'Quyền sở hữu: Cửa hàng'
                    : 'Quyền sở hữu: Khách hàng (giữ hộ)'
                }
                tone={device.ownership === 'store' ? 'neutral' : 'purple'}
              />
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-[#1d1d1f] sm:text-[28px]">
              {device.productName ?? device.sku}
            </h1>
            <p className="flex flex-wrap items-center gap-4 text-sm text-[#6e6e73]">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-4 text-[#0071e3]" aria-hidden="true" />
                Chi nhánh {device.branchId} · Vị trí {device.locationId}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="size-4 text-[#6e6e73]" aria-hidden="true" />
                Tạo lúc {formatDateTimeVN(device.createdAt)}
              </span>
            </p>
          </div>

          {showCost && (
            <div className="rounded-2xl bg-[#f5f5f7] px-5 py-3.5 text-left lg:text-right">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
                Giá vốn hiện tại (currentCost)
              </p>
              <p className="mt-1 text-2xl font-semibold text-[#1d1d1f]">
                {formatVnd(device.currentCost)}
              </p>
            </div>
          )}
        </div>

        {/* Identity Metadata Grid */}
        <div className="mt-6 grid grid-cols-1 gap-4 border-t border-[#e8e8ed] pt-5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl bg-[#fafafc] p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
              IMEI chính
            </p>
            <p className="mt-1 font-mono text-sm font-semibold text-[#1d1d1f]">
              {device.imei ?? '—'}
            </p>
          </div>
          <div className="rounded-2xl bg-[#fafafc] p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
              IMEI phụ (SIM 2)
            </p>
            <p className="mt-1 font-mono text-sm font-semibold text-[#1d1d1f]">
              {device.secondaryImei ?? '—'}
            </p>
          </div>
          <div className="rounded-2xl bg-[#fafafc] p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
              Số Serial
            </p>
            <p className="mt-1 font-mono text-sm font-semibold text-[#1d1d1f]">
              {device.serialNumber ?? '—'}
            </p>
          </div>
          <div className="rounded-2xl bg-[#fafafc] p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
              Hạn bảo hành
            </p>
            <p className="mt-1 text-sm font-semibold text-[#1d1d1f]">
              {device.warrantyExpiresAt ? formatDateVN(device.warrantyExpiresAt) : 'Chưa kích hoạt'}
            </p>
          </div>
        </div>

        {/* Normalized Identifiers */}
        {device.identifiers && device.identifiers.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-[#6e6e73]">Định danh chuẩn hóa:</span>
            {device.identifiers.map((ident) => (
              <span
                key={ident}
                className="rounded-lg bg-[#e8f2fc] px-2.5 py-1 font-mono text-xs font-medium text-[#0066cc]"
              >
                {ident}
              </span>
            ))}
          </div>
        )}

        {/* Active Reservation or Sale Reference */}
        {(device.reservedOrderId || device.soldOrderId) && (
          <div className="mt-4 flex flex-wrap gap-3">
            {device.reservedOrderId && (
              <Link
                to={`/dashboard/orders/${device.reservedOrderId}`}
                className="inline-flex items-center gap-2 rounded-2xl bg-[#e8f2fc] px-4 py-2.5 text-xs font-semibold text-[#0066cc] hover:underline"
              >
                <FileText className="size-4" aria-hidden="true" />
                Đang giữ cho đơn #{device.reservedOrderId.slice(-6).toUpperCase()}
                {device.reservationExpiresAt &&
                  ` (hết hạn ${formatDateTimeVN(device.reservationExpiresAt)})`}
              </Link>
            )}
            {device.soldOrderId && (
              <Link
                to={`/dashboard/orders/${device.soldOrderId}`}
                className="inline-flex items-center gap-2 rounded-2xl bg-[#e8f6ea] px-4 py-2.5 text-xs font-semibold text-[#008009] hover:underline"
              >
                <ShieldCheck className="size-4" aria-hidden="true" />
                Đơn bán gần nhất #{device.soldOrderId.slice(-6).toUpperCase()}
                {device.soldAt && ` · Bán lúc ${formatDateTimeVN(device.soldAt)}`}
              </Link>
            )}
          </div>
        )}
      </section>

      {/* Condition & Lifecycle Timeline */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Condition Card */}
        <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] lg:col-span-4 space-y-4">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-full bg-[#f5f5f7] text-[#1d1d1f]">
              <Smartphone className="size-4" aria-hidden="true" />
            </span>
            <h2 className="text-lg font-semibold text-[#1d1d1f]">Tình trạng vật lý</h2>
          </div>

          <dl className="space-y-3 text-sm">
            <div className="flex items-center justify-between border-b border-[#e8e8ed] pb-2.5">
              <dt className="text-[#6e6e73]">Phân hạng</dt>
              <dd className="font-semibold text-[#1d1d1f]">
                {GRADE_LABEL[device.condition?.grade] ?? device.condition?.grade ?? '—'}
              </dd>
            </div>

            <div className="border-b border-[#e8e8ed] pb-2.5">
              <div className="flex items-center justify-between">
                <dt className="inline-flex items-center gap-1.5 text-[#6e6e73]">
                  <BatteryCharging className="size-4" aria-hidden="true" />
                  Độ chai pin (Battery Health)
                </dt>
                <dd className="font-semibold text-[#1d1d1f]">
                  {device.condition?.batteryHealth !== undefined
                    ? `${device.condition.batteryHealth}%`
                    : '—'}
                </dd>
              </div>
              {device.condition?.batteryHealth !== undefined && (
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#e8e8ed]">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, Math.max(0, device.condition.batteryHealth))}%`,
                      backgroundColor:
                        device.condition.batteryHealth >= 85
                          ? '#008009'
                          : device.condition.batteryHealth >= 75
                            ? '#f56300'
                            : '#e30000',
                    }}
                  />
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-b border-[#e8e8ed] pb-2.5">
              <dt className="text-[#6e6e73]">Màn hình</dt>
              <dd className="font-medium text-[#1d1d1f]">{device.condition?.screen ?? 'Nguyên bản'}</dd>
            </div>

            <div className="flex items-center justify-between border-b border-[#e8e8ed] pb-2.5">
              <dt className="text-[#6e6e73]">Ngoại hình khung vỏ</dt>
              <dd className="font-medium text-[#1d1d1f]">{device.condition?.body ?? 'Nguyên bản'}</dd>
            </div>

            <div className="flex items-center justify-between border-b border-[#e8e8ed] pb-2.5">
              <dt className="inline-flex items-center gap-1.5 text-[#6e6e73]">
                <Cpu className="size-4" aria-hidden="true" />
                Face ID / Sinh trắc học
              </dt>
              <dd className="font-semibold text-[#1d1d1f]">
                {device.condition?.faceId === undefined
                  ? '—'
                  : device.condition.faceId
                    ? 'Hoạt động tốt'
                    : 'Lỗi / Không hoạt động'}
              </dd>
            </div>

            <div>
              <dt className="text-[#6e6e73]">Linh kiện đã thay thế</dt>
              <dd className="mt-1.5 flex flex-wrap gap-1.5">
                {device.condition?.replacedParts && device.condition.replacedParts.length > 0 ? (
                  device.condition.replacedParts.map((part) => (
                    <span
                      key={part}
                      className="rounded-full bg-[#fff4eb] px-2.5 py-0.5 text-xs font-medium text-[#b64400]"
                    >
                      {part}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-[#6e6e73]">Chưa từng thay thế linh kiện</span>
                )}
              </dd>
            </div>

            {device.condition?.notes && (
              <div className="rounded-2xl bg-[#f5f5f7] p-3 text-xs text-[#424245]">
                <p className="font-semibold text-[#1d1d1f]">Ghi chú kỹ thuật:</p>
                <p className="mt-1">{device.condition.notes}</p>
              </div>
            )}
          </dl>
        </section>

        {/* Right: Chronological Lifecycle Timeline */}
        <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] lg:col-span-8">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-[#1d1d1f]">
                Vòng đời thiết bị (Append-only Lifecycle Timeline)
              </h2>
              <p className="text-xs text-[#6e6e73]">
                {events.length} sự kiện được ghi nhận bất biến từ collection{' '}
                <code className="font-mono">device_events</code>.
              </p>
            </div>
          </div>

          {events.length === 0 ? (
            <EmptyState
              title="Chưa có lịch sử sự kiện"
              description="Thiết bị này chưa phát sinh bản ghi sự kiện nào trong hệ thống."
              className="shadow-none py-10"
            />
          ) : (
            <ol className="relative space-y-5 border-l-2 border-[#e8e8ed] pl-6">
              {events.map((ev) => {
                const meta = EVENT_META[ev.type] ?? { label: ev.type, tone: 'neutral' as BadgeTone };
                const payloadEntries = Object.entries(ev.payload ?? {}).filter(
                  ([, val]) => val !== undefined && val !== null && val !== '',
                );
                return (
                  <li key={ev._id} className="relative">
                    <span
                      className="absolute -left-[31px] top-1.5 flex size-4 items-center justify-center rounded-full border-2 border-white bg-[#0071e3] shadow-xs"
                      aria-hidden="true"
                    />
                    <div className="rounded-2xl border border-[#e8e8ed] bg-[#fafafc] p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge label={meta.label} tone={meta.tone} />
                          {(ev.fromStatus || ev.toStatus) && (
                            <span className="inline-flex items-center gap-1.5 text-xs text-[#6e6e73]">
                              {ev.fromStatus && (
                                <StatusBadge status={ev.fromStatus} domain="device" />
                              )}
                              {ev.fromStatus && ev.toStatus && <span>→</span>}
                              {ev.toStatus && <StatusBadge status={ev.toStatus} domain="device" />}
                            </span>
                          )}
                        </div>
                        <time
                          dateTime={ev.occurredAt}
                          className="text-xs font-medium text-[#6e6e73]"
                        >
                          {formatDateTimeVN(ev.occurredAt)}
                        </time>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-[#424245]">
                        <span className="inline-flex items-center gap-1">
                          <FileText className="size-3.5 text-[#6e6e73]" aria-hidden="true" />
                          Chứng từ:{' '}
                          <strong className="font-mono text-[#1d1d1f]">
                            {SOURCE_TYPE_LABEL[ev.sourceType] ?? ev.sourceType} ·{' '}
                            {ev.sourceType === 'order' ? (
                              <Link
                                to={`/dashboard/orders/${ev.sourceId}`}
                                className="text-[#0066cc] hover:underline"
                              >
                                {ev.sourceCode ?? ev.sourceId}
                              </Link>
                            ) : (
                              ev.sourceCode ?? ev.sourceId
                            )}
                          </strong>
                        </span>

                        {ev.actorName && (
                          <span className="inline-flex items-center gap-1">
                            <UserIcon className="size-3.5 text-[#6e6e73]" aria-hidden="true" />
                            {ev.actorName}
                          </span>
                        )}

                        {ev.locationId && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="size-3.5 text-[#6e6e73]" aria-hidden="true" />
                            {ev.branchId} / {ev.locationId}
                          </span>
                        )}

                        {ev.amount && (
                          <span className="font-semibold text-[#1d1d1f]">
                            Giá trị: {formatVnd(ev.amount)}
                          </span>
                        )}
                      </div>

                      {payloadEntries.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {payloadEntries.map(([k, v]) => (
                            <span
                              key={k}
                              className="rounded-lg bg-white px-2.5 py-1 text-[11px] text-[#424245] shadow-2xs"
                            >
                              <span className="font-mono text-[#6e6e73]">{k}: </span>
                              <span className="font-medium text-[#1d1d1f]">
                                {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                              </span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}
