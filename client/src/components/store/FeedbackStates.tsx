import { useEffect, useRef, type ReactNode } from 'react';
import { AlertCircle, Inbox, Lock, RefreshCw, ShieldAlert, X } from 'lucide-react';
import { formatVnd } from '../../contracts/format';

/* ==========================================================================
   PAGE SKELETON
   ========================================================================== */
export function PageSkeleton({
  variant = 'catalog',
}: {
  variant?: 'home' | 'catalog' | 'detail' | 'table';
}) {
  if (variant === 'home') {
    return (
      <div role="status" aria-label="Đang tải cửa hàng" className="animate-pulse">
        <div className="sk-gutter-box py-16 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="h-16 w-64 rounded-2xl bg-[#e8e8ed]" />
          <div className="h-12 w-72 rounded-2xl bg-[#e8e8ed]" />
        </div>
        <div className="sk-gutter-box flex gap-6 overflow-hidden pb-12">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex flex-col items-center gap-3 shrink-0">
              <div className="h-16 w-20 rounded-2xl bg-[#e8e8ed]" />
              <div className="h-4 w-16 rounded bg-[#e8e8ed]" />
            </div>
          ))}
        </div>
        <div className="sk-gutter-box pb-12">
          <div className="h-7 w-80 rounded-lg bg-[#e8e8ed] mb-6" />
          <div className="flex gap-5 overflow-hidden">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-[460px] w-[340px] shrink-0 rounded-[28px] bg-white shadow-xs" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'detail') {
    return (
      <div role="status" aria-label="Đang tải chi tiết sản phẩm" className="sk-gutter-box py-12 animate-pulse">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-2">
          <div className="h-[460px] rounded-[28px] bg-white" />
          <div className="space-y-4">
            <div className="h-5 w-24 rounded bg-[#e8e8ed]" />
            <div className="h-10 w-3/4 rounded-xl bg-[#e8e8ed]" />
            <div className="h-6 w-1/2 rounded bg-[#e8e8ed]" />
            <div className="h-24 w-full rounded-2xl bg-white" />
            <div className="h-12 w-48 rounded-full bg-[#e8e8ed]" />
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'table') {
    return (
      <div role="status" aria-label="Đang tải dữ liệu" className="space-y-4 p-6 animate-pulse">
        <div className="flex items-center justify-between">
          <div className="h-8 w-56 rounded-lg bg-[#e8e8ed]" />
          <div className="h-10 w-32 rounded-full bg-[#e8e8ed]" />
        </div>
        <div className="rounded-[20px] bg-white p-4 space-y-3 shadow-xs">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-11 w-full rounded-xl bg-[#f5f5f7]" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div role="status" aria-label="Đang tải danh sách sản phẩm" className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 animate-pulse">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="h-[450px] rounded-[28px] bg-white p-7 flex flex-col gap-4">
          <div className="h-[200px] w-full rounded-2xl bg-[#f5f5f7]" />
          <div className="mx-auto flex gap-2">
            <div className="size-3 rounded-full bg-[#e8e8ed]" />
            <div className="size-3 rounded-full bg-[#e8e8ed]" />
          </div>
          <div className="h-5 w-3/4 rounded bg-[#e8e8ed]" />
          <div className="mt-auto h-5 w-1/2 rounded bg-[#e8e8ed]" />
        </div>
      ))}
    </div>
  );
}

/* ==========================================================================
   EMPTY STATE
   ========================================================================== */
export function EmptyState({
  icon,
  title = 'Chưa có dữ liệu phù hợp',
  description = 'Thử điều chỉnh từ khóa hoặc bộ lọc hiện tại.',
  action,
  className = '',
}: {
  icon?: ReactNode;
  title?: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-[28px] bg-white px-6 py-14 text-center shadow-[2px_4px_12px_rgba(0,0,0,0.06)] ${className}`}
    >
      <div className="mb-4 flex size-14 items-center justify-center rounded-full bg-[#f5f5f7] text-[#6e6e73]">
        {icon ?? <Inbox className="size-7" aria-hidden="true" />}
      </div>
      <h3 className="text-xl font-semibold text-[#1d1d1f]">{title}</h3>
      <p className="mt-2 max-w-md text-[15px] leading-relaxed text-[#6e6e73]">{description}</p>
      {action && <div className="mt-6 flex flex-wrap items-center justify-center gap-3">{action}</div>}
    </div>
  );
}

/* ==========================================================================
   ERROR STATE
   ========================================================================== */
export function ErrorState({
  title = 'Không thể tải dữ liệu',
  message,
  onRetry,
  secondaryAction,
  className = '',
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  secondaryAction?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={`flex flex-col items-center justify-center rounded-[28px] bg-white px-6 py-14 text-center shadow-[2px_4px_12px_rgba(0,0,0,0.06)] ${className}`}
    >
      <div className="mb-4 flex size-14 items-center justify-center rounded-full bg-[#fdecec] text-[#e30000]">
        <AlertCircle className="size-7" aria-hidden="true" />
      </div>
      <h3 className="text-xl font-semibold text-[#1d1d1f]">{title}</h3>
      <p className="mt-2 max-w-lg text-[15px] leading-relaxed text-[#6e6e73]">{message}</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        {onRetry && (
          <button type="button" onClick={onRetry} className="sk-btn sk-btn-primary">
            <RefreshCw className="size-4" aria-hidden="true" />
            Thử lại
          </button>
        )}
        {secondaryAction}
      </div>
    </div>
  );
}

/* ==========================================================================
   PERMISSION DENIED STATE (403)
   ========================================================================== */
export function PermissionDeniedState({
  title = 'Bạn không có quyền truy cập khu vực này',
  description = 'Tài khoản hiện tại chưa được cấp quyền thực hiện thao tác hoặc truy cập phân hệ này.',
  roleLabel,
  actions,
}: {
  title?: string;
  description?: string;
  roleLabel?: string;
  actions?: ReactNode;
}) {
  return (
    <div
      role="alert"
      className="mx-auto my-12 flex max-w-xl flex-col items-center justify-center rounded-[28px] bg-white px-8 py-14 text-center shadow-[2px_4px_12px_rgba(0,0,0,0.08)]"
    >
      <div className="mb-4 flex size-14 items-center justify-center rounded-full bg-[#fff4eb] text-[#b64400]">
        <Lock className="size-7" aria-hidden="true" />
      </div>
      <p className="sk-caption font-semibold uppercase tracking-wide text-[#b64400]">Mã lỗi 403</p>
      <h2 className="mt-1 text-2xl font-semibold text-[#1d1d1f]">{title}</h2>
      <p className="mt-2 text-[15px] leading-relaxed text-[#6e6e73]">{description}</p>
      {roleLabel && (
        <p className="mt-3 rounded-full bg-[#f5f5f7] px-3.5 py-1 text-xs font-medium text-[#424245]">
          Vai trò hiện tại: {roleLabel}
        </p>
      )}
      {actions && <div className="mt-6 flex flex-wrap items-center justify-center gap-3">{actions}</div>}
    </div>
  );
}

/* ==========================================================================
   CONFIRM ACTION MODAL (shows affected count/amount before commit)
   ========================================================================== */
export interface ConfirmActionModalProps {
  open: boolean;
  title: string;
  description: string;
  affectedCount?: number;
  affectedUnit?: string;
  affectedAmountVnd?: string | number;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  pending?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmActionModal({
  open,
  title,
  description,
  affectedCount,
  affectedUnit = 'mục',
  affectedAmountVnd,
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy',
  destructive = false,
  pending = false,
  onConfirm,
  onClose,
}: ConfirmActionModalProps) {
  const cancelBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const prevActive = document.activeElement as HTMLElement | null;
    cancelBtnRef.current?.focus();

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !pending) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('keydown', handleKey);
      prevActive?.focus?.();
    };
  }, [open, pending, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      aria-describedby="confirm-modal-desc"
      onClick={(e) => {
        if (e.target === e.currentTarget && !pending) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-[28px] bg-white p-7 shadow-[2px_8px_24px_2px_rgba(0,0,0,0.14)]">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span
              className={`flex size-10 shrink-0 items-center justify-center rounded-full ${
                destructive ? 'bg-[#fdecec] text-[#e30000]' : 'bg-[#e8f2fc] text-[#0071e3]'
              }`}
            >
              <ShieldAlert className="size-5" aria-hidden="true" />
            </span>
            <h3 id="confirm-modal-title" className="text-lg font-semibold text-[#1d1d1f]">
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            aria-label="Đóng hộp thoại"
            className="sk-iconcontrol shrink-0 cursor-pointer"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <p id="confirm-modal-desc" className="mt-3 text-[15px] leading-relaxed text-[#424245]">
          {description}
        </p>

        {(affectedCount !== undefined || affectedAmountVnd !== undefined) && (
          <div className="mt-4 grid grid-cols-1 gap-2 rounded-2xl bg-[#f5f5f7] p-4 sm:grid-cols-2">
            {affectedCount !== undefined && (
              <div>
                <p className="sk-caption text-[#6e6e73]">Phạm vi ảnh hưởng</p>
                <p className="mt-0.5 text-base font-semibold text-[#1d1d1f]">
                  {affectedCount} {affectedUnit}
                </p>
              </div>
            )}
            {affectedAmountVnd !== undefined && (
              <div>
                <p className="sk-caption text-[#6e6e73]">Giá trị giao dịch</p>
                <p className="mt-0.5 text-base font-semibold text-[#1d1d1f]">
                  {formatVnd(affectedAmountVnd)}
                </p>
              </div>
            )}
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            ref={cancelBtnRef}
            type="button"
            disabled={pending}
            onClick={onClose}
            className="sk-btn sk-btn-secondary-neutral"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={onConfirm}
            className={`sk-btn ${
              destructive ? 'bg-[#e30000] text-white hover:bg-[#c40000]' : 'sk-btn-primary'
            }`}
          >
            {pending ? 'Đang xử lý…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
