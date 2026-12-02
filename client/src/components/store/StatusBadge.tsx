import {
  DEVICE_STATUS_LABEL,
  ORDER_STATUS_LABEL,
  PO_STATUS_LABEL,
  RETURN_STATUS_LABEL,
  SHIPMENT_STATUS_LABEL,
  TRADE_IN_STATUS_LABEL,
  WARRANTY_STATUS_LABEL,
} from '../../contracts/format';

export type BadgeTone = 'success' | 'info' | 'warning' | 'danger' | 'neutral' | 'purple';

const TONE_STYLES: Record<BadgeTone, { bg: string; text: string; dot: string }> = {
  success: { bg: '#e8f6ea', text: '#008009', dot: '#008009' },
  info: { bg: '#e8f2fc', text: '#0066cc', dot: '#0071e3' },
  warning: { bg: '#fff4eb', text: '#b64400', dot: '#f56300' },
  danger: { bg: '#fdecec', text: '#c40000', dot: '#e30000' },
  neutral: { bg: '#e8e8ed', text: '#424245', dot: '#6e6e73' },
  purple: { bg: '#f2ecfb', text: '#5c2d91', dot: '#7a42b8' },
};

const STATUS_TONE_MAP: Record<string, BadgeTone> = {
  // Positive / Completed / Available
  available: 'success',
  completed: 'success',
  delivered: 'success',
  received: 'success',
  approved: 'success',
  resale_ready: 'success',
  posted: 'success',
  succeeded: 'success',
  open: 'success',
  active: 'success',

  // In-progress / Reserved / Paid / Info
  reserved: 'info',
  paid: 'info',
  confirmed_cod: 'info',
  shipped: 'info',
  in_transit: 'info',
  diagnosing: 'info',
  repairing: 'info',
  inspected: 'info',
  quoted: 'info',
  purchased: 'purple',
  sent_to_brand: 'purple',
  ready_for_pickup: 'info',
  submitted: 'info',
  closed: 'neutral',

  // Warning / Pending / Quarantined
  pending_payment: 'warning',
  pending: 'warning',
  partially_received: 'warning',
  delivered_pending_settlement: 'warning',
  waiting_customer_approval: 'warning',
  quarantined: 'warning',
  returning: 'warning',
  refund_pending: 'warning',
  requested: 'warning',
  draft: 'neutral',
  created: 'neutral',
  returned: 'neutral',

  // Negative / Failed / Cancelled / Rejected
  cancelled: 'danger',
  rejected: 'danger',
  failed: 'danger',
  return_to_supplier: 'danger',
  written_off: 'danger',
  inactive: 'neutral',
};

export interface StatusBadgeProps {
  status?: string;
  label?: string;
  domain?: 'device' | 'order' | 'warranty' | 'trade_in' | 'return' | 'shipment' | 'po';
  tone?: BadgeTone;
  className?: string;
}

function resolveLabel(status: string, domain?: StatusBadgeProps['domain']): string {
  if (domain === 'device') return DEVICE_STATUS_LABEL[status] ?? status;
  if (domain === 'order') return ORDER_STATUS_LABEL[status] ?? status;
  if (domain === 'warranty') return WARRANTY_STATUS_LABEL[status] ?? status;
  if (domain === 'trade_in') return TRADE_IN_STATUS_LABEL[status] ?? status;
  if (domain === 'return') return RETURN_STATUS_LABEL[status] ?? status;
  if (domain === 'shipment') return SHIPMENT_STATUS_LABEL[status] ?? status;
  if (domain === 'po') return PO_STATUS_LABEL[status] ?? status;
  return (
    ORDER_STATUS_LABEL[status] ??
    DEVICE_STATUS_LABEL[status] ??
    WARRANTY_STATUS_LABEL[status] ??
    TRADE_IN_STATUS_LABEL[status] ??
    RETURN_STATUS_LABEL[status] ??
    SHIPMENT_STATUS_LABEL[status] ??
    PO_STATUS_LABEL[status] ??
    status
  );
}

/**
 * Semantic status badge — ALWAYS renders visible text label + colored dot/tint
 * (never relies on color alone, per design.md & section 4.1).
 */
export function StatusBadge({ status = '', label, domain, tone, className = '' }: StatusBadgeProps) {
  const resolvedTone: BadgeTone = tone ?? STATUS_TONE_MAP[status] ?? 'neutral';
  const style = TONE_STYLES[resolvedTone];
  const displayLabel = label ?? resolveLabel(status, domain);

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold leading-none whitespace-nowrap ${className}`}
      style={{ backgroundColor: style.bg, color: style.text }}
    >
      <span
        className="size-1.5 rounded-full shrink-0"
        style={{ backgroundColor: style.dot }}
        aria-hidden="true"
      />
      <span>{displayLabel}</span>
    </span>
  );
}
