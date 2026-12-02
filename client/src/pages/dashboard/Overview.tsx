import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Boxes,
  ClipboardCheck,
  Clock,
  FileSpreadsheet,
  FileText,
  FolderTree,
  Globe,
  Image as ImageIcon,
  Package,
  Receipt,
  RefreshCw,
  RotateCcw,
  ScanBarcode,
  ShieldCheck,
  ShoppingCart,
  Tag,
  TrendingUp,
  Truck,
  UserCheck,
  Users,
  Wrench,
} from 'lucide-react';
import { api, parseApiError } from '../../api/client';
import type {
  InventoryDTO,
  OrderDTO,
  PurchaseOrderDTO,
  ReportSummaryDTO,
  ReturnDTO,
  ShiftClosingDTO,
  ShipmentDTO,
  StockCountDTO,
  TradeInDTO,
  UserDTO,
  WarrantyDTO,
} from '../../contracts/types';
import {
  getUserRoles,
  hasPermission,
  ROLE_LABELS,
  type Permission,
} from '../../contracts/permissions';
import { formatDateTimeVN, formatVnd } from '../../contracts/format';
import { StatusBadge } from '../../components/store/StatusBadge';
import {
  EmptyState,
  ErrorState,
  PageSkeleton,
} from '../../components/store/FeedbackStates';

interface QuickShortcut {
  title: string;
  description: string;
  to: string;
  icon: typeof ShoppingCart;
  anyOf: Permission[];
  accent: string;
}

interface WorkQueueItem {
  id: string;
  label: string;
  detail: string;
  count: number;
  badgeText?: string;
  to: string;
  tone: 'info' | 'warning' | 'danger' | 'success' | 'neutral';
}

interface WorkQueueGroup {
  id: string;
  title: string;
  subtitle: string;
  icon: typeof ClipboardCheck;
  items: WorkQueueItem[];
}

const QUICK_SHORTCUTS: QuickShortcut[] = [
  {
    title: 'Bán hàng POS',
    description: 'Quét IMEI, giữ chỗ & thu tiền tại quầy',
    to: '/dashboard/pos',
    icon: ShoppingCart,
    anyOf: ['pos:sell'],
    accent: 'bg-[#e8f2fc] text-[#0071e3]',
  },
  {
    title: 'Chốt ca thu ngân',
    description: 'Mở ca, đối soát tiền mặt & phê duyệt ca',
    to: '/dashboard/shifts',
    icon: Clock,
    anyOf: ['shifts:manage', 'shifts:approve'],
    accent: 'bg-[#e8f6ea] text-[#008009]',
  },
  {
    title: 'Đơn hàng',
    description: 'Tra cứu chứng từ, thanh toán & bàn giao',
    to: '/dashboard/orders',
    icon: Receipt,
    anyOf: ['orders:read', 'payments:capture'],
    accent: 'bg-[#e8f2fc] text-[#0066cc]',
  },
  {
    title: 'Vận chuyển & COD',
    description: 'Xuất kho quét IMEI & đối soát tiền COD',
    to: '/dashboard/shipments',
    icon: Truck,
    anyOf: ['shipments:manage', 'payments:capture'],
    accent: 'bg-[#fff4eb] text-[#b64400]',
  },
  {
    title: 'Bảo hành & Sửa chữa',
    description: 'Tra cứu IMEI, chẩn đoán & bàn giao máy',
    to: '/dashboard/warranties',
    icon: ShieldCheck,
    anyOf: ['warranties:manage', 'orders:read'],
    accent: 'bg-[#f2ecfb] text-[#5c2d91]',
  },
  {
    title: 'Thu cũ đổi mới',
    description: 'Kiểm định, duyệt giá, chi tiền & tái bán',
    to: '/dashboard/trade-ins',
    icon: RefreshCw,
    anyOf: ['tradeins:inspect', 'tradeins:approve', 'tradeins:purchase'],
    accent: 'bg-[#fff4eb] text-[#b64400]',
  },
  {
    title: 'Đổi trả & Hoàn tiền',
    description: 'Kiểm định máy trả, duyệt & thực hiện hoàn tiền',
    to: '/dashboard/returns',
    icon: RotateCcw,
    anyOf: ['returns:create', 'returns:approve', 'payments:refund', 'warranties:manage'],
    accent: 'bg-[#fdecec] text-[#c40000]',
  },
  {
    title: 'Khách hàng',
    description: 'Tra cứu hồ sơ, lịch sử mua & bảo hành',
    to: '/dashboard/customers',
    icon: UserCheck,
    anyOf: ['customers:read', 'customers:write'],
    accent: 'bg-[#e8f2fc] text-[#0071e3]',
  },
  {
    title: 'Tồn kho & IMEI',
    description: 'Theo dõi 4 bucket tồn kho và sổ thiết bị',
    to: '/dashboard/inventory',
    icon: Boxes,
    anyOf: ['inventory:read'],
    accent: 'bg-[#fff4eb] text-[#b64400]',
  },
  {
    title: 'Đơn mua hàng',
    description: 'Lập đơn mua và phê duyệt tách trách nhiệm',
    to: '/dashboard/purchases',
    icon: FileSpreadsheet,
    anyOf: ['purchasing:create', 'purchasing:approve'],
    accent: 'bg-[#e8f2fc] text-[#0066cc]',
  },
  {
    title: 'Nhập kho IMEI',
    description: 'Quét lô IMEI 15 số & xem lịch sử phiếu nhập',
    to: '/dashboard/receipts',
    icon: ScanBarcode,
    anyOf: ['receipts:post', 'purchasing:approve'],
    accent: 'bg-[#e8f6ea] text-[#008009]',
  },
  {
    title: 'Kiểm kê kho',
    description: 'Đếm tồn thực tế, nộp & chốt điều chỉnh kho',
    to: '/dashboard/stock-counts',
    icon: ClipboardCheck,
    anyOf: ['stockcounts:create', 'stockcounts:approve'],
    accent: 'bg-[#f2ecfb] text-[#5c2d91]',
  },
  {
    title: 'Danh mục động',
    description: 'Attribute Builder & xem trước form/bộ lọc',
    to: '/dashboard/categories',
    icon: FolderTree,
    anyOf: ['categories:read'],
    accent: 'bg-[#f2ecfb] text-[#5c2d91]',
  },
  {
    title: 'Sản phẩm & SKU',
    description: 'Quản lý thông số động và biến thể SKU',
    to: '/dashboard/products',
    icon: Package,
    anyOf: ['products:write'],
    accent: 'bg-[#e8f6ea] text-[#008009]',
  },
  {
    title: 'Khuyến mãi',
    description: 'Tra cứu mã giảm giá và quota áp dụng',
    to: '/dashboard/promotions',
    icon: Tag,
    anyOf: ['promotions:manage', 'pos:sell', 'payments:capture'],
    accent: 'bg-[#fff4eb] text-[#b64400]',
  },
  {
    title: 'Báo cáo kinh doanh',
    description: 'Doanh số, dòng tiền, lãi gộp & tồn kho',
    to: '/dashboard/reports',
    icon: BarChart3,
    anyOf: ['reports:read'],
    accent: 'bg-[#e8f2fc] text-[#0071e3]',
  },
  {
    title: 'Người dùng & RBAC',
    description: 'Phân quyền vai trò và thu hồi phiên',
    to: '/dashboard/users',
    icon: Users,
    anyOf: ['users:manage'],
    accent: 'bg-[#e8e8ed] text-[#1d1d1f]',
  },
  {
    title: 'Nhật ký kiểm toán',
    description: 'Truy vết thao tác chứng từ & requestId',
    to: '/dashboard/audit-logs',
    icon: FileText,
    anyOf: ['users:manage', 'reports:cost'],
    accent: 'bg-[#e8e8ed] text-[#1d1d1f]',
  },
  {
    title: 'Giao diện & Kệ (sk-shelf)',
    description: 'Tùy biến toàn bộ section kệ sk-shelf, thẻ Editorial & Hero Carousel',
    to: '/dashboard/storefront',
    icon: ImageIcon,
    anyOf: ['products:write', 'categories:write', 'users:manage'],
    accent: 'bg-[#f2ecfb] text-[#5c2d91]',
  },
  {
    title: 'Tối ưu SEO (Yoast-style)',
    description: 'Meta Tags, SERP Preview, Schema JSON-LD, XML Sitemap & SEO Audit',
    to: '/dashboard/seo',
    icon: Globe,
    anyOf: ['products:write', 'categories:write', 'users:manage'],
    accent: 'bg-[#e8f6ea] text-[#008009]',
  },
];

function extractArray<T>(payload: unknown): T[] {
  if (Array.isArray(payload)) return payload as T[];
  if (payload && typeof payload === 'object' && Array.isArray((payload as { data?: unknown }).data)) {
    return (payload as { data: T[] }).data;
  }
  return [];
}

function extractObject<T>(payload: unknown): T | null {
  if (!payload || typeof payload !== 'object') return null;
  if ('data' in payload) {
    const inner = (payload as { data?: unknown }).data;
    return inner && typeof inner === 'object' ? (inner as T) : null;
  }
  return payload as T;
}

export function Overview() {
  const { user } = useOutletContext<{ user: UserDTO }>();

  const canReadReports = hasPermission(user, 'reports:read');
  const canReadCost = hasPermission(user, 'reports:cost');
  const canReadInventory = hasPermission(user, 'inventory:read');
  const canReadOrders =
    hasPermission(user, 'orders:read') || hasPermission(user, 'payments:capture');

  // Role-queue permission flags
  const canApprovePo = hasPermission(user, 'purchasing:approve');
  const canApproveTradeIn = hasPermission(user, 'tradeins:approve');
  const canApproveReturn = hasPermission(user, 'returns:approve');
  const canApproveStockCount = hasPermission(user, 'stockcounts:approve');
  const canApproveShift = hasPermission(user, 'shifts:approve');

  const canManageWarranty = hasPermission(user, 'warranties:manage');
  const canInspectTradeIn = hasPermission(user, 'tradeins:inspect');
  const canPurchaseTradeIn = hasPermission(user, 'tradeins:purchase');
  const canManageShift = hasPermission(user, 'shifts:manage');
  const canCapturePayment = hasPermission(user, 'payments:capture');
  const canRefundPayment = hasPermission(user, 'payments:refund');
  const canPostReceipt = hasPermission(user, 'receipts:post');
  const canManageShipment = hasPermission(user, 'shipments:manage');
  const canCreateStockCount = hasPermission(user, 'stockcounts:create');

  const needPOs = canApprovePo || canPostReceipt;
  const needTradeIns = canApproveTradeIn || canInspectTradeIn || canPurchaseTradeIn;
  const needReturns = canApproveReturn || canManageWarranty || canRefundPayment;
  const needWarranties = canManageWarranty;
  const needStockCounts = canApproveStockCount || canCreateStockCount;
  const needShifts = canApproveShift;
  const needCurrentShift = canManageShift;
  const needShipments = canCapturePayment || canManageShipment;

  const [report, setReport] = useState<ReportSummaryDTO | null>(null);
  const [inventory, setInventory] = useState<InventoryDTO[]>([]);
  const [orders, setOrders] = useState<OrderDTO[]>([]);

  // Operational queue datasets
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrderDTO[]>([]);
  const [tradeIns, setTradeIns] = useState<TradeInDTO[]>([]);
  const [returns, setReturns] = useState<ReturnDTO[]>([]);
  const [warranties, setWarranties] = useState<WarrantyDTO[]>([]);
  const [stockCounts, setStockCounts] = useState<StockCountDTO[]>([]);
  const [shifts, setShifts] = useState<ShiftClosingDTO[]>([]);
  const [currentShift, setCurrentShift] = useState<ShiftClosingDTO | null>(null);
  const [shipments, setShipments] = useState<ShipmentDTO[]>([]);

  const [loading, setLoading] = useState(true);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [partialWarnings, setPartialWarnings] = useState<string[]>([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setFatalError(null);
    setPartialWarnings([]);

    const warnings: string[] = [];
    let attempted = 0;
    let failed = 0;

    const tasks: Promise<void>[] = [];

    if (canReadReports) {
      attempted += 1;
      tasks.push(
        api
          .get('/reports/summary')
          .then(({ data }) => {
            setReport(extractObject<ReportSummaryDTO>(data));
          })
          .catch((err) => {
            failed += 1;
            warnings.push(`Báo cáo tổng hợp: ${parseApiError(err).message}`);
          }),
      );
    }

    if (canReadInventory) {
      attempted += 1;
      tasks.push(
        api
          .get('/inventory', { params: { limit: 100 } })
          .then(({ data }) => {
            setInventory(extractArray<InventoryDTO>(data));
          })
          .catch((err) => {
            failed += 1;
            warnings.push(`Tồn kho: ${parseApiError(err).message}`);
          }),
      );
    }

    if (canReadOrders) {
      attempted += 1;
      tasks.push(
        api
          .get('/orders', { params: { limit: 50 } })
          .then(({ data }) => {
            setOrders(extractArray<OrderDTO>(data));
          })
          .catch((err) => {
            failed += 1;
            warnings.push(`Đơn hàng: ${parseApiError(err).message}`);
          }),
      );
    }

    // Best-effort role queue fetches (never block main overview)
    if (needPOs) {
      tasks.push(
        api
          .get('/purchase-orders', { params: { limit: 100 } })
          .then(({ data }) => setPurchaseOrders(extractArray<PurchaseOrderDTO>(data)))
          .catch(() => setPurchaseOrders([])),
      );
    }
    if (needTradeIns) {
      tasks.push(
        api
          .get('/trade-ins', { params: { limit: 100 } })
          .then(({ data }) => setTradeIns(extractArray<TradeInDTO>(data)))
          .catch(() => setTradeIns([])),
      );
    }
    if (needReturns) {
      tasks.push(
        api
          .get('/returns', { params: { limit: 100 } })
          .then(({ data }) => setReturns(extractArray<ReturnDTO>(data)))
          .catch(() => setReturns([])),
      );
    }
    if (needWarranties) {
      tasks.push(
        api
          .get('/warranties', { params: { limit: 100 } })
          .then(({ data }) => setWarranties(extractArray<WarrantyDTO>(data)))
          .catch(() => setWarranties([])),
      );
    }
    if (needStockCounts) {
      tasks.push(
        api
          .get('/stock-counts', { params: { limit: 100 } })
          .then(({ data }) => setStockCounts(extractArray<StockCountDTO>(data)))
          .catch(() => setStockCounts([])),
      );
    }
    if (needShifts) {
      tasks.push(
        api
          .get('/shifts', { params: { limit: 50 } })
          .then(({ data }) => setShifts(extractArray<ShiftClosingDTO>(data)))
          .catch(() => setShifts([])),
      );
    }
    if (needCurrentShift) {
      tasks.push(
        api
          .get('/shifts/current')
          .then(({ data }) => setCurrentShift(extractObject<ShiftClosingDTO>(data)))
          .catch(() => setCurrentShift(null)),
      );
    }
    if (needShipments) {
      tasks.push(
        api
          .get('/shipments', { params: { limit: 100 } })
          .then(({ data }) => setShipments(extractArray<ShipmentDTO>(data)))
          .catch(() => setShipments([])),
      );
    }

    await Promise.all(tasks);

    if (attempted > 0 && failed === attempted) {
      setFatalError(warnings[0] ?? 'Không thể tải dữ liệu bảng điều khiển.');
    } else {
      setPartialWarnings(warnings);
    }
    setLoading(false);
  }, [
    canReadReports,
    canReadInventory,
    canReadOrders,
    needPOs,
    needTradeIns,
    needReturns,
    needWarranties,
    needStockCounts,
    needShifts,
    needCurrentShift,
    needShipments,
  ]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const inventorySummary = useMemo(() => {
    let stock = 0;
    let reserved = 0;
    let shipped = 0;
    let quarantined = 0;
    for (const row of inventory) {
      stock += Number(row.stock || 0);
      reserved += Number(row.reserved || 0);
      shipped += Number(row.shipped || 0);
      quarantined += Number(row.quarantined || 0);
    }
    const lowStock = inventory.filter((r) => (r.stock ?? 0) <= 2);
    const quarantinedItems = inventory.filter((r) => (r.quarantined ?? 0) > 0);
    return { stock, reserved, shipped, quarantined, lowStock, quarantinedItems };
  }, [inventory]);

  const recentOrders = useMemo(() => orders.slice(0, 5), [orders]);

  const workQueueGroups = useMemo<WorkQueueGroup[]>(() => {
    const groups: WorkQueueGroup[] = [];

    // 1. Manager Approval Queue
    if (canApprovePo || canApproveTradeIn || canApproveReturn || canApproveStockCount || canApproveShift) {
      const items: WorkQueueItem[] = [];
      if (canApprovePo) {
        const draftPos = purchaseOrders.filter((p) => p.status === 'draft').length;
        items.push({
          id: 'mgr-po',
          label: 'Đơn mua hàng chờ duyệt',
          detail: 'PO trạng thái nháp cần phê duyệt trước khi nhập kho',
          count: draftPos,
          to: '/dashboard/purchases',
          tone: draftPos > 0 ? 'warning' : 'success',
        });
      }
      if (canApproveTradeIn) {
        const tiPending = tradeIns.filter((t) => t.status === 'quoted' || t.status === 'purchased').length;
        items.push({
          id: 'mgr-ti',
          label: 'Thu cũ chờ duyệt giá / tái bán',
          detail: 'Phiếu đã báo giá hoặc đã thu mua chờ mở bán lại',
          count: tiPending,
          to: '/dashboard/trade-ins',
          tone: tiPending > 0 ? 'warning' : 'success',
        });
      }
      if (canApproveReturn) {
        const retPending = returns.filter((r) => r.status === 'inspected').length;
        items.push({
          id: 'mgr-ret',
          label: 'Đổi trả chờ duyệt hoàn tiền',
          detail: 'Đã kiểm định kỹ thuật, chờ Quản lý chốt mức hoàn',
          count: retPending,
          to: '/dashboard/returns',
          tone: retPending > 0 ? 'danger' : 'success',
        });
      }
      if (canApproveStockCount) {
        const scPending = stockCounts.filter((s) => s.status === 'submitted').length;
        items.push({
          id: 'mgr-sc',
          label: 'Kiểm kê kho chờ chốt sổ',
          detail: 'Phiếu đã nộp cần duyệt điều chỉnh chênh lệch',
          count: scPending,
          to: '/dashboard/stock-counts',
          tone: scPending > 0 ? 'warning' : 'success',
        });
      }
      if (canApproveShift) {
        const shPending = shifts.filter((s) => s.status === 'closed').length;
        items.push({
          id: 'mgr-sh',
          label: 'Ca thu ngân chờ phê duyệt',
          detail: 'Ca đã đóng cần xác nhận chênh lệch tiền mặt',
          count: shPending,
          to: '/dashboard/shifts',
          tone: shPending > 0 ? 'info' : 'success',
        });
      }

      if (items.length > 0) {
        groups.push({
          id: 'manager-approvals',
          title: 'Hàng đợi phê duyệt (Quản lý)',
          subtitle: 'Các chứng từ tách trách nhiệm (maker-checker) đang chờ bạn phê duyệt',
          icon: ClipboardCheck,
          items,
        });
      }
    }

    // 2. Technician Queue
    if (canManageWarranty || (canInspectTradeIn && !canApproveTradeIn)) {
      const items: WorkQueueItem[] = [];
      if (canManageWarranty) {
        const openWarranties = warranties.filter(
          (w) =>
            w.status === 'received' ||
            w.status === 'diagnosing' ||
            w.status === 'repairing' ||
            w.status === 'ready_for_pickup',
        ).length;
        items.push({
          id: 'tech-war',
          label: 'Phiếu bảo hành đang xử lý',
          detail: 'Chẩn đoán, sửa chữa hoặc chờ bàn giao trả khách',
          count: openWarranties,
          to: '/dashboard/warranties',
          tone: openWarranties > 0 ? 'info' : 'success',
        });

        const retToInspect = returns.filter((r) => r.status === 'requested').length;
        items.push({
          id: 'tech-ret',
          label: 'Máy đổi trả chờ kiểm định',
          detail: 'Kiểm tra ngoại quan & tình trạng thiết bị trả hàng',
          count: retToInspect,
          to: '/dashboard/returns',
          tone: retToInspect > 0 ? 'warning' : 'success',
        });
      }
      if (canInspectTradeIn) {
        const tiToInspect = tradeIns.filter(
          (t) => t.status === 'inspected' || t.status === 'quoted',
        ).length;
        items.push({
          id: 'tech-ti',
          label: 'Thu cũ đang kiểm định / báo giá',
          detail: 'Chấm điểm ngoại quan, pin và đề xuất giá thu mua',
          count: tiToInspect,
          to: '/dashboard/trade-ins',
          tone: tiToInspect > 0 ? 'info' : 'success',
        });
      }

      if (items.length > 0) {
        groups.push({
          id: 'technician-queue',
          title: 'Hàng đợi Kỹ thuật & Kiểm định',
          subtitle: 'Thiết bị khách gửi bảo hành, máy đổi trả và máy thu cũ cần xử lý',
          icon: Wrench,
          items,
        });
      }
    }

    // 3. Cashier & Settlement Queue
    if (canManageShift || canCapturePayment || (canRefundPayment && !canApproveReturn)) {
      const items: WorkQueueItem[] = [];
      if (canManageShift) {
        items.push({
          id: 'cash-shift',
          label: 'Ca làm việc hiện tại',
          detail: currentShift
            ? `Đang mở ca ${currentShift.code} (quỹ đầu ca ${formatVnd(currentShift.openingCash)})`
            : 'Chưa mở ca — hãy mở ca trước khi thu tiền tại quầy',
          count: currentShift ? 1 : 0,
          badgeText: currentShift ? 'Đang mở ca' : 'Chưa mở ca',
          to: '/dashboard/shifts',
          tone: currentShift ? 'success' : 'warning',
        });
      }
      if (canCapturePayment) {
        const pendingPayOrders = orders.filter((o) => o.status === 'pending_payment').length;
        items.push({
          id: 'cash-orders',
          label: 'Đơn hàng chờ thu tiền',
          detail: 'Đơn đang giữ chỗ IMEI chờ ghi nhận thanh toán',
          count: pendingPayOrders,
          to: '/dashboard/orders',
          tone: pendingPayOrders > 0 ? 'warning' : 'success',
        });

        const codToSettle = shipments.filter(
          (s) => s.status === 'delivered' && !s.codSettled && Number(s.codAmount || 0) > 0,
        ).length;
        items.push({
          id: 'cash-cod',
          label: 'Vận đơn COD chờ đối soát',
          detail: 'Khách đã nhận máy, chờ xác nhận tiền thu hộ từ hãng giao',
          count: codToSettle,
          to: '/dashboard/shipments',
          tone: codToSettle > 0 ? 'warning' : 'success',
        });
      }
      if (canRefundPayment) {
        const retToRefund = returns.filter((r) => r.status === 'approved').length;
        items.push({
          id: 'cash-refund',
          label: 'Đổi trả chờ chi hoàn tiền',
          detail: 'Quản lý đã duyệt hoàn, chờ thu ngân chi trả',
          count: retToRefund,
          to: '/dashboard/returns',
          tone: retToRefund > 0 ? 'danger' : 'success',
        });
      }
      if (canPurchaseTradeIn) {
        const tiToPay = tradeIns.filter((t) => t.status === 'approved').length;
        items.push({
          id: 'cash-ti',
          label: 'Thu cũ chờ chi tiền mua lại',
          detail: 'Quản lý đã duyệt giá thu, chờ chi tiền cho khách',
          count: tiToPay,
          to: '/dashboard/trade-ins',
          tone: tiToPay > 0 ? 'info' : 'success',
        });
      }

      if (items.length > 0) {
        groups.push({
          id: 'cashier-queue',
          title: 'Hàng đợi Thu ngân & Đối soát dòng tiền',
          subtitle: 'Quản lý ca làm việc, thu tiền đơn hàng, đối soát COD và chi hoàn/thu cũ',
          icon: Clock,
          items,
        });
      }
    }

    // 4. Warehouse & Fulfillment Queue
    if (canPostReceipt || (canManageShipment && !canApprovePo) || canCreateStockCount) {
      const items: WorkQueueItem[] = [];
      if (canPostReceipt) {
        const receivablePos = purchaseOrders.filter(
          (p) => p.status === 'approved' || p.status === 'partially_received',
        ).length;
        items.push({
          id: 'wh-po',
          label: 'Đơn mua hàng chờ nhập IMEI',
          detail: 'PO đã duyệt sẵn sàng quét lô IMEI ghi sổ kho',
          count: receivablePos,
          to: '/dashboard/receipts',
          tone: receivablePos > 0 ? 'info' : 'success',
        });
      }
      if (canManageShipment) {
        const readyToShip = orders.filter(
          (o) => o.status === 'paid' || o.status === 'confirmed_cod',
        ).length;
        items.push({
          id: 'wh-ship',
          label: 'Đơn sẵn sàng xuất kho giao',
          detail: 'Đơn đã thanh toán / xác nhận COD chờ tạo vận đơn',
          count: readyToShip,
          to: '/dashboard/shipments',
          tone: readyToShip > 0 ? 'warning' : 'success',
        });
      }
      if (canCreateStockCount) {
        const openSc = stockCounts.filter((s) => s.status === 'draft').length;
        items.push({
          id: 'wh-sc',
          label: 'Phiếu kiểm kê đang mở',
          detail: 'Cần hoàn tất đếm thực tế và nộp Quản lý duyệt',
          count: openSc,
          to: '/dashboard/stock-counts',
          tone: openSc > 0 ? 'info' : 'success',
        });
      }

      if (items.length > 0) {
        groups.push({
          id: 'warehouse-queue',
          title: 'Hàng đợi Kho vận & Giao nhận',
          subtitle: 'Nhập hàng IMEI từ PO, xuất kho giao vận và kiểm kê định kỳ',
          icon: Boxes,
          items,
        });
      }
    }

    return groups;
  }, [
    canApprovePo,
    canApproveTradeIn,
    canApproveReturn,
    canApproveStockCount,
    canApproveShift,
    canManageWarranty,
    canInspectTradeIn,
    canManageShift,
    canCapturePayment,
    canRefundPayment,
    canPurchaseTradeIn,
    canPostReceipt,
    canManageShipment,
    canCreateStockCount,
    purchaseOrders,
    tradeIns,
    returns,
    warranties,
    stockCounts,
    shifts,
    currentShift,
    orders,
    shipments,
  ]);

  const shortcuts = useMemo(
    () =>
      QUICK_SHORTCUTS.filter((item) =>
        item.anyOf.some((perm) => hasPermission(user, perm)),
      ),
    [user],
  );

  const userRoles = getUserRoles(user);

  if (loading) {
    return <PageSkeleton variant="table" />;
  }

  if (fatalError) {
    return (
      <div className="px-4 lg:px-6">
        <ErrorState
          title="Không thể tải bảng tổng quan vận hành"
          message={fatalError}
          onRetry={() => void loadData()}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 px-4 lg:px-6">
      {/* Role-aware Hero Header */}
      <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0071e3]">
              Chi nhánh CN01 · Hệ thống vận hành AxistPhoneStore
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#1d1d1f] sm:text-[28px]">
              Xin chào, {user.name}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {userRoles.map((r) => (
                <span
                  key={r}
                  className="inline-flex items-center rounded-full bg-[#f5f5f7] px-3 py-1 text-xs font-semibold text-[#1d1d1f]"
                >
                  {ROLE_LABELS[r] ?? r}
                </span>
              ))}
              {canReadCost && (
                <span className="inline-flex items-center rounded-full bg-[#e8f6ea] px-3 py-1 text-xs font-semibold text-[#008009]">
                  Được phép xem giá vốn
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadData()}
              className="sk-btn sk-btn-secondary-neutral"
            >
              <RefreshCw className="size-4" aria-hidden="true" />
              Làm mới
            </button>
            {hasPermission(user, 'pos:sell') && (
              <Link to="/dashboard/pos" className="sk-btn sk-btn-primary">
                <ShoppingCart className="size-4" aria-hidden="true" />
                Mở quầy POS
              </Link>
            )}
            {!hasPermission(user, 'pos:sell') && hasPermission(user, 'shifts:manage') && (
              <Link to="/dashboard/shifts" className="sk-btn sk-btn-primary">
                <Clock className="size-4" aria-hidden="true" />
                {currentShift ? `Ca đang mở (${currentShift.code})` : 'Mở ca thu ngân'}
              </Link>
            )}
            {!hasPermission(user, 'pos:sell') &&
              !hasPermission(user, 'shifts:manage') &&
              hasPermission(user, 'warranties:manage') &&
              !hasPermission(user, 'reports:cost') && (
                <Link to="/dashboard/warranties" className="sk-btn sk-btn-primary">
                  <Wrench className="size-4" aria-hidden="true" />
                  Mở phiếu bảo hành
                </Link>
              )}
            {!hasPermission(user, 'pos:sell') &&
              hasPermission(user, 'receipts:post') &&
              !hasPermission(user, 'users:manage') && (
                <Link to="/dashboard/receipts" className="sk-btn sk-btn-primary">
                  <ScanBarcode className="size-4" aria-hidden="true" />
                  Quét nhập kho IMEI
                </Link>
              )}
          </div>
        </div>

        {partialWarnings.length > 0 && (
          <div
            role="status"
            className="mt-4 flex items-start gap-2.5 rounded-2xl bg-[#fff4eb] px-4 py-3 text-sm text-[#b64400]"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">Một số phân hệ chưa trả dữ liệu:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
                {partialWarnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </section>

      {/* Role-Specific Actionable Work Queues */}
      {workQueueGroups.length > 0 && (
        <section aria-label="Hàng đợi công việc theo vai trò" className="space-y-4">
          {workQueueGroups.map((group) => {
            const GroupIcon = group.icon;
            return (
              <div
                key={group.id}
                className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]"
              >
                <div className="mb-4 flex items-center gap-3">
                  <span className="flex size-10 items-center justify-center rounded-2xl bg-[#e8f2fc] text-[#0071e3]">
                    <GroupIcon className="size-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h2 className="text-lg font-semibold text-[#1d1d1f]">{group.title}</h2>
                    <p className="text-xs text-[#6e6e73]">{group.subtitle}</p>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {group.items.map((item) => (
                    <Link
                      key={item.id}
                      to={item.to}
                      className="group flex items-start justify-between gap-3 rounded-2xl bg-[#f5f5f7] p-4 transition-colors hover:bg-[#e8f2fc]/60 no-underline"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-[#1d1d1f] group-hover:text-[#0071e3]">
                          {item.label}
                        </p>
                        <p className="mt-0.5 text-xs text-[#6e6e73] leading-relaxed">
                          {item.detail}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        {item.badgeText ? (
                          <StatusBadge tone={item.tone} label={item.badgeText} />
                        ) : (
                          <StatusBadge
                            tone={item.tone}
                            label={item.count > 0 ? `${item.count} chờ` : '0 chờ'}
                          />
                        )}
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Financial KPIs (Reports permission) */}
      {canReadReports && report && (
        <section aria-label="Chỉ số kinh doanh">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-[#1d1d1f]">Chỉ số kinh doanh</h2>
            <Link
              to="/dashboard/reports"
              className="inline-flex items-center gap-1 text-sm font-medium text-[#0066cc] hover:underline"
            >
              Xem báo cáo chi tiết
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-[#6e6e73]">Doanh số bán hàng</p>
                <span className="flex size-9 items-center justify-center rounded-full bg-[#e8f2fc] text-[#0071e3]">
                  <TrendingUp className="size-4" aria-hidden="true" />
                </span>
              </div>
              <p className="mt-3 text-2xl font-semibold tracking-tight text-[#1d1d1f]">
                {formatVnd(report.salesRevenue)}
              </p>
              <p className="mt-1 text-xs text-[#6e6e73]">{report.orderCount} đơn hàng trong kỳ</p>
            </div>

            <div className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <p className="text-sm font-medium text-[#6e6e73]">Lãi gộp ước tính</p>
              {canReadCost && report.grossProfit !== undefined ? (
                <>
                  <p className="mt-3 text-2xl font-semibold tracking-tight text-[#008009]">
                    {formatVnd(report.grossProfit)}
                  </p>
                  <p className="mt-1 text-xs text-[#6e6e73]">
                    Giá vốn: {formatVnd(report.totalCost ?? '0')}
                  </p>
                </>
              ) : (
                <>
                  <p className="mt-3 text-lg font-semibold text-[#6e6e73]">Ẩn theo phân quyền</p>
                  <p className="mt-1 text-xs text-[#86868b]">Yêu cầu quyền xem giá vốn (reports:cost)</p>
                </>
              )}
            </div>

            <div className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <p className="text-sm font-medium text-[#6e6e73]">Dòng tiền thực thu ròng</p>
              <p className="mt-3 text-2xl font-semibold tracking-tight text-[#1d1d1f]">
                {formatVnd(report.netCash)}
              </p>
              <p className="mt-1 text-xs text-[#6e6e73]">
                Thu: {formatVnd(report.capturedCash)} · Hoàn: {formatVnd(report.refundedCash)}
              </p>
            </div>

            <div className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <p className="text-sm font-medium text-[#6e6e73]">Thu cũ & Bảo hành</p>
              <p className="mt-3 text-2xl font-semibold tracking-tight text-[#1d1d1f]">
                {report.tradeInCount} máy thu · {report.warrantyCount} BH
              </p>
              <p className="mt-1 text-xs text-[#6e6e73]">
                Chi mua lại: {formatVnd(report.tradeInOutflow)}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Inventory Bucket KPIs */}
      {canReadInventory && (
        <section aria-label="Tổng quan tồn kho 4 trạng thái">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-[#1d1d1f]">Tồn kho theo 4 nhóm trạng thái</h2>
            <Link
              to="/dashboard/inventory"
              className="inline-flex items-center gap-1 text-sm font-medium text-[#0066cc] hover:underline"
            >
              Mở sổ tồn kho & IMEI
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#008009]">
                Khả dụng (stock)
              </p>
              <p className="mt-2 text-3xl font-semibold text-[#1d1d1f]">{inventorySummary.stock}</p>
              <p className="mt-1 text-xs text-[#6e6e73]">{inventory.length} mã SKU theo dõi</p>
            </div>
            <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#0066cc]">
                Đang giữ chỗ (reserved)
              </p>
              <p className="mt-2 text-3xl font-semibold text-[#1d1d1f]">
                {inventorySummary.reserved}
              </p>
              <p className="mt-1 text-xs text-[#6e6e73]">Chờ thanh toán / bàn giao</p>
            </div>
            <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#5c2d91]">
                Đang giao (shipped)
              </p>
              <p className="mt-2 text-3xl font-semibold text-[#1d1d1f]">
                {inventorySummary.shipped}
              </p>
              <p className="mt-1 text-xs text-[#6e6e73]">Đã xuất kho giao vận</p>
            </div>
            <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#b64400]">
                Cách ly (quarantined)
              </p>
              <p className="mt-2 text-3xl font-semibold text-[#1d1d1f]">
                {inventorySummary.quarantined}
              </p>
              <p className="mt-1 text-xs text-[#6e6e73]">Hàng trả / thu cũ chờ duyệt</p>
            </div>
          </div>
        </section>
      )}

      {/* Quick Action Shortcuts */}
      <section aria-label="Lối tắt theo vai trò">
        <h2 className="mb-3 text-lg font-semibold text-[#1d1d1f]">Lối tắt nghiệp vụ</h2>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shortcuts.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                className="group flex items-start gap-3.5 rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-[2px_6px_16px_rgba(0,0,0,0.1)] no-underline"
              >
                <span
                  className={`flex size-11 shrink-0 items-center justify-center rounded-2xl ${item.accent}`}
                >
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-[#1d1d1f] group-hover:text-[#0071e3]">
                    {item.title}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#6e6e73]">
                    {item.description}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Recent Orders & Inventory Alerts */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {canReadOrders && (
          <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] xl:col-span-2">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-[#1d1d1f]">Đơn hàng gần đây</h2>
                <p className="text-xs text-[#6e6e73]">5 chứng từ mới nhất tại chi nhánh CN01</p>
              </div>
              <Link
                to="/dashboard/orders"
                className="inline-flex items-center gap-1 text-sm font-medium text-[#0066cc] hover:underline"
              >
                Tất cả đơn hàng
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </div>

            {recentOrders.length === 0 ? (
              <EmptyState
                title="Chưa có đơn hàng nào"
                description="Khi nhân viên bán hàng tạo đơn tại POS hoặc khách đặt online, đơn mới sẽ xuất hiện tại đây."
                className="shadow-none py-10"
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#e8e8ed] text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
                      <th className="pb-3 pr-4">Mã đơn</th>
                      <th className="pb-3 pr-4">Khách hàng</th>
                      <th className="pb-3 pr-4">Tổng tiền</th>
                      <th className="pb-3 pr-4">Trạng thái</th>
                      <th className="pb-3 text-right">Thời gian</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e8e8ed]">
                    {recentOrders.map((order) => (
                      <tr key={order._id} className="hover:bg-[#f5f5f7]/60">
                        <td className="py-3.5 pr-4 font-semibold text-[#0066cc]">
                          <Link to={`/dashboard/orders/${order._id}`} className="hover:underline">
                            {order.code}
                          </Link>
                        </td>
                        <td className="py-3.5 pr-4">
                          <p className="font-medium text-[#1d1d1f]">{order.customerName}</p>
                          {order.customerPhone && (
                            <p className="text-xs text-[#6e6e73]">{order.customerPhone}</p>
                          )}
                        </td>
                        <td className="py-3.5 pr-4 font-semibold text-[#1d1d1f]">
                          {formatVnd(order.total)}
                        </td>
                        <td className="py-3.5 pr-4">
                          <StatusBadge status={order.status} domain="order" />
                        </td>
                        <td className="py-3.5 text-right text-xs text-[#6e6e73]">
                          {formatDateTimeVN(order.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {canReadInventory && (
          <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-[#1d1d1f]">Cảnh báo kho</h2>
                <p className="text-xs text-[#6e6e73]">SKU sắp hết (≤ 2) hoặc đang cách ly</p>
              </div>
              <Link
                to="/dashboard/inventory"
                className="text-xs font-semibold text-[#0066cc] hover:underline"
              >
                Chi tiết
              </Link>
            </div>

            {inventorySummary.lowStock.length === 0 &&
            inventorySummary.quarantinedItems.length === 0 ? (
              <div className="rounded-2xl bg-[#e8f6ea] p-4 text-sm text-[#008009]">
                Tất cả SKU đều có tồn kho ổn định và không có máy tồn đọng ở khu cách ly.
              </div>
            ) : (
              <div className="space-y-2.5">
                {inventorySummary.lowStock.slice(0, 5).map((item) => (
                  <div
                    key={item._id}
                    className="flex items-center justify-between gap-3 rounded-2xl bg-[#f5f5f7] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#1d1d1f]">{item.sku}</p>
                      <p className="truncate text-xs text-[#6e6e73]">
                        {item.productName ?? 'Sản phẩm theo SKU'}
                      </p>
                    </div>
                    <StatusBadge
                      label={item.stock === 0 ? 'Hết hàng' : `Còn ${item.stock}`}
                      tone={item.stock === 0 ? 'danger' : 'warning'}
                    />
                  </div>
                ))}

                {inventorySummary.quarantinedItems.slice(0, 3).map((item) => (
                  <div
                    key={`q-${item._id}`}
                    className="flex items-center justify-between gap-3 rounded-2xl bg-[#fff4eb] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#1d1d1f]">{item.sku}</p>
                      <p className="truncate text-xs text-[#b64400]">
                        {item.quarantined} máy đang ở khu cách ly
                      </p>
                    </div>
                    <StatusBadge status="quarantined" domain="device" />
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
