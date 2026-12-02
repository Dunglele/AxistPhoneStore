/**
 * Formatting helpers strictly following design.md section 3.3:
 * - Price: `3.799.000đ` (dot thousands separator, `đ` directly attached with no space)
 * - Dates: Asia/Ho_Chi_Minh timezone
 */

export function formatVnd(amount: string | number | bigint | null | undefined): string {
  if (amount === null || amount === undefined || amount === '') return '0đ';
  const raw = typeof amount === 'string' ? amount.replace(/[^\d-]/g, '') : String(Math.round(Number(amount)));
  if (!raw || raw === '-') return '0đ';
  const negative = raw.startsWith('-');
  const digits = negative ? raw.slice(1) : raw;
  const formatted = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negative ? '-' : ''}${formatted}đ`;
}

export function formatDateTimeVN(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatDateVN(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function generateIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export const DEVICE_STATUS_LABEL: Record<string, string> = {
  available: 'Khả dụng',
  reserved: 'Đang giữ chỗ',
  shipped: 'Đang giao hàng',
  sold: 'Đã bán',
  quarantined: 'Khu cách ly',
  return_to_supplier: 'Trả nhà cung cấp',
  written_off: 'Đã xuất hủy',
};

export const ORDER_STATUS_LABEL: Record<string, string> = {
  pending_payment: 'Chờ thanh toán',
  confirmed_cod: 'Xác nhận COD',
  paid: 'Đã thanh toán',
  shipped: 'Đang giao',
  delivered_pending_settlement: 'Đã giao — chờ đối soát COD',
  completed: 'Hoàn tất',
  returning: 'Đang hoàn về',
  cancelled: 'Đã hủy',
};

export const WARRANTY_STATUS_LABEL: Record<string, string> = {
  received: 'Đã tiếp nhận',
  diagnosing: 'Đang chẩn đoán',
  waiting_customer_approval: 'Chờ khách duyệt phí',
  repairing: 'Đang sửa chữa',
  sent_to_brand: 'Gửi trung tâm hãng',
  ready_for_pickup: 'Chờ khách nhận',
  completed: 'Đã bàn giao',
  rejected: 'Từ chối',
};

export const TRADE_IN_STATUS_LABEL: Record<string, string> = {
  inspected: 'Đã kiểm định',
  quoted: 'Đã định giá',
  approved: 'Đã duyệt mua',
  purchased: 'Đã thu mua (Cách ly)',
  resale_ready: 'Đã duyệt tái bán',
  rejected: 'Không đạt',
  cancelled: 'Đã hủy',
};

export const RETURN_STATUS_LABEL: Record<string, string> = {
  requested: 'Yêu cầu trả',
  inspected: 'Đã kiểm tra',
  approved: 'Đã duyệt',
  refund_pending: 'Đang đối soát hoàn tiền',
  completed: 'Hoàn tất',
  rejected: 'Từ chối',
};

export const SHIPMENT_STATUS_LABEL: Record<string, string> = {
  created: 'Đã tạo vận đơn',
  in_transit: 'Đang vận chuyển',
  delivered: 'Giao thành công',
  failed: 'Giao thất bại',
  returning: 'Đang hoàn kho',
  returned: 'Đã hoàn kho',
};

export const PO_STATUS_LABEL: Record<string, string> = {
  draft: 'Nháp',
  approved: 'Đã duyệt',
  partially_received: 'Nhận một phần',
  received: 'Đã nhận đủ',
  cancelled: 'Đã hủy',
};
