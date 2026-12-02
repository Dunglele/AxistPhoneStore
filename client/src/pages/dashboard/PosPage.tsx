import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import axios from 'axios';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  CheckCircle2,
  Clock,
  CreditCard,
  Minus,
  PackageCheck,
  Plus,
  RefreshCw,
  ScanBarcode,
  Search,
  ShoppingCart,
  Smartphone,
  Tag,
  Trash2,
  User,
  UserPlus,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, parseApiError, withIdempotency } from '../../api/client';
import type {
  CustomerDTO,
  DeviceDTO,
  OrderDTO,
  PaymentMethod,
  ShiftClosingDTO,
  SkuProjectionDTO,
} from '../../contracts/types';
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

interface PosCartLine {
  key: string; // deviceId for serialized, sku for bulk
  sku: string;
  productId: string;
  productName: string;
  trackingMode: 'serialized' | 'bulk';
  deviceId?: string;
  imei?: string;
  unitPrice: string;
  quantity: number;
  maxStock?: number;
}

const MAX_SERIALIZED_PER_ORDER = 10;

function parseVndBigInt(val: string | number | undefined): bigint {
  if (val === undefined || val === null) return 0n;
  const digits = String(val).replace(/[^\d]/g, '');
  return digits ? BigInt(digits) : 0n;
}

export function PosPage() {
  const { user } = useOutletContext<DashboardOutletContext>();
  const navigate = useNavigate();

  const canSell = hasPermission(user, 'pos:sell');
  const canCapture = hasPermission(user, 'payments:capture');
  const canManageShift = hasPermission(user, 'shifts:manage');

  // Mobile tab
  const [mobileTab, setMobileTab] = useState<'catalog' | 'cart'>('catalog');
  // Left catalog sub-tab
  const [sourceTab, setSourceTab] = useState<'devices' | 'skus'>('devices');

  // Shift state
  const [currentShift, setCurrentShift] = useState<ShiftClosingDTO | null>(null);
  const [shiftLoading, setShiftLoading] = useState(true);
  const [openingCashInput, setOpeningCashInput] = useState('2000000');
  const [showOpenShift, setShowOpenShift] = useState(false);
  const [openingShift, setOpeningShift] = useState(false);

  // Inventory / Devices / SKUs
  const [devices, setDevices] = useState<DeviceDTO[]>([]);
  const [skus, setSkus] = useState<SkuProjectionDTO[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [catalogPage, setCatalogPage] = useState(1);
  const catalogPageSize = 12;
  const [imeiScanInput, setImeiScanInput] = useState('');
  const [scanAlert, setScanAlert] = useState<{ tone: 'error' | 'info'; message: string } | null>(null);
  const [scanningImei, setScanningImei] = useState(false);

  // Customers
  const [customers, setCustomers] = useState<CustomerDTO[]>([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerMode, setCustomerMode] = useState<'walkin' | 'existing'>('walkin');
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerDTO | null>(null);
  const [walkInName, setWalkInName] = useState('Khách lẻ tại quầy');
  const [walkInPhone, setWalkInPhone] = useState('');

  // POS Cart & Checkout Intent
  const [cart, setCart] = useState<PosCartLine[]>([]);
  const [promotionCode, setPromotionCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [notes, setNotes] = useState('');
  const [idemKey, setIdemKey] = useState<string>(() => generateIdempotencyKey('pos_order'));

  // Submission & Errors
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [conflictBanner, setConflictBanner] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [confirmOpen, setConfirmOpen] = useState(false);

  // Created order quick stepper
  const [createdOrder, setCreatedOrder] = useState<OrderDTO | null>(null);
  const [quickCaptureEvidence, setQuickCaptureEvidence] = useState('');
  const [quickCapturePending, setQuickCapturePending] = useState(false);
  const [quickHandoverPending, setQuickHandoverPending] = useState(false);
  const [quickCaptureKey, setQuickCaptureKey] = useState<string>(() =>
    generateIdempotencyKey('pos_pay'),
  );
  const [quickHandoverKey, setQuickHandoverKey] = useState<string>(() =>
    generateIdempotencyKey('pos_handover'),
  );

  const imeiInputRef = useRef<HTMLInputElement>(null);

  const resetCheckoutIntent = useCallback(() => {
    setIdemKey(generateIdempotencyKey('pos_order'));
    setConflictBanner('');
    setSubmitError('');
  }, []);

  const loadShiftAndCatalog = useCallback(async () => {
    if (!canSell) return;
    setShiftLoading(true);
    setCatalogLoading(true);
    setCatalogError('');
    try {
      const [shiftRes, devicesRes, skusRes, custRes] = await Promise.allSettled([
        api.get('/shifts/current'),
        api.get('/devices', { params: { status: 'available', limit: 100 } }),
        api.get('/skus', { params: { limit: 100 } }),
        api.get('/customers', { params: { limit: 50 } }),
      ]);

      if (shiftRes.status === 'fulfilled') {
        const rawShift = shiftRes.value.data?.data ?? shiftRes.value.data;
        setCurrentShift(rawShift && rawShift._id && rawShift.status === 'open' ? rawShift : null);
      } else {
        setCurrentShift(null);
      }

      if (devicesRes.status === 'fulfilled') {
        const list = Array.isArray(devicesRes.value.data)
          ? devicesRes.value.data
          : (devicesRes.value.data?.data ?? []);
        setDevices(list);
      } else if (skusRes.status === 'rejected') {
        setCatalogError(parseApiError(devicesRes.reason).message);
      }

      if (skusRes.status === 'fulfilled') {
        const list = Array.isArray(skusRes.value.data)
          ? skusRes.value.data
          : (skusRes.value.data?.data ?? []);
        setSkus(list);
      }

      if (custRes.status === 'fulfilled') {
        const list = Array.isArray(custRes.value.data)
          ? custRes.value.data
          : (custRes.value.data?.data ?? []);
        setCustomers(list);
      }
    } catch (err) {
      setCatalogError(parseApiError(err).message);
    } finally {
      setShiftLoading(false);
      setCatalogLoading(false);
    }
  }, [canSell]);

  useEffect(() => {
    void loadShiftAndCatalog();
  }, [loadShiftAndCatalog]);

  const skuMap = useMemo(() => {
    const map = new Map<string, SkuProjectionDTO>();
    for (const s of skus) {
      map.set(s.sku, s);
    }
    return map;
  }, [skus]);

  const serializedCountInCart = useMemo(
    () => cart.filter((l) => l.trackingMode === 'serialized').length,
    [cart],
  );

  const totalUnitsInCart = useMemo(
    () => cart.reduce((sum, l) => sum + l.quantity, 0),
    [cart],
  );

  const cartSubtotal = useMemo(() => {
    let total = 0n;
    for (const line of cart) {
      total += parseVndBigInt(line.unitPrice) * BigInt(line.quantity);
    }
    return total.toString();
  }, [cart]);

  const addSerializedDevice = useCallback(
    (device: DeviceDTO) => {
      if (device.status !== 'available') {
        const msg = `Thiết bị ${device.imei || device.serialNumber || device._id} đang ở trạng thái "${device.status}" — chỉ thiết bị khả dụng mới được thêm vào giỏ POS.`;
        setScanAlert({ tone: 'error', message: msg });
        toast.error(msg);
        return;
      }
      if (cart.some((l) => l.deviceId === device._id)) {
        toast.info(`Thiết bị ${device.imei || device.sku} đã có trong giỏ hàng POS.`);
        return;
      }
      if (serializedCountInCart >= MAX_SERIALIZED_PER_ORDER) {
        toast.error(`Mỗi đơn chỉ tối đa ${MAX_SERIALIZED_PER_ORDER} thiết bị vật lý.`);
        return;
      }
      const skuInfo = skuMap.get(device.sku);
      const unitPrice = skuInfo?.price ?? '0';
      const productName = device.productName || skuInfo?.productName || device.sku;
      setCart((prev) => [
        ...prev,
        {
          key: device._id,
          sku: device.sku,
          productId: device.productId,
          productName,
          trackingMode: 'serialized',
          deviceId: device._id,
          imei: device.imei || device.serialNumber,
          unitPrice,
          quantity: 1,
        },
      ]);
      resetCheckoutIntent();
      setScanAlert({
        tone: 'info',
        message: `Đã thêm máy ${device.imei || device.serialNumber || device.sku} vào giỏ.`,
      });
      toast.success(`Đã thêm ${productName} (${device.imei || device.sku})`);
    },
    [cart, serializedCountInCart, skuMap, resetCheckoutIntent],
  );

  const addBulkSku = useCallback(
    (skuItem: SkuProjectionDTO) => {
      if (skuItem.availableStock <= 0) {
        toast.error(`SKU ${skuItem.sku} hiện đã hết hàng khả dụng.`);
        return;
      }
      if (skuItem.trackingMode === 'serialized') {
        setSourceTab('devices');
        setSearchQuery(skuItem.sku);
        toast.info(`Hãy chọn cụ thể số IMEI cho SKU ${skuItem.sku} ở danh sách thiết bị.`);
        return;
      }
      setCart((prev) => {
        const existing = prev.find((l) => l.key === skuItem.sku);
        if (existing) {
          if (existing.quantity >= skuItem.availableStock) {
            toast.warning(`Đã đạt tối đa tồn khả dụng (${skuItem.availableStock}) cho ${skuItem.sku}.`);
            return prev;
          }
          return prev.map((l) =>
            l.key === skuItem.sku ? { ...l, quantity: l.quantity + 1 } : l,
          );
        }
        return [
          ...prev,
          {
            key: skuItem.sku,
            sku: skuItem.sku,
            productId: skuItem.productId,
            productName: skuItem.productName,
            trackingMode: 'bulk',
            unitPrice: skuItem.price,
            quantity: 1,
            maxStock: skuItem.availableStock,
          },
        ];
      });
      resetCheckoutIntent();
    },
    [resetCheckoutIntent],
  );

  const handleScanImeiSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = imeiScanInput.trim();
    if (!raw) return;
    setScanAlert(null);

    // Check locally first among available devices
    const localMatch = devices.find(
      (d) =>
        d.imei === raw ||
        d.secondaryImei === raw ||
        d.serialNumber?.toLowerCase() === raw.toLowerCase(),
    );
    if (localMatch) {
      addSerializedDevice(localMatch);
      setImeiScanInput('');
      return;
    }

    // Query API directly to inspect actual device status (even if not available)
    setScanningImei(true);
    try {
      const res = await api.get('/devices', { params: { q: raw, limit: 10 } });
      const foundList: DeviceDTO[] = Array.isArray(res.data)
        ? res.data
        : (res.data?.data ?? []);
      const exact =
        foundList.find(
          (d) =>
            d.imei === raw ||
            d.secondaryImei === raw ||
            d.serialNumber?.toLowerCase() === raw.toLowerCase(),
        ) ?? foundList[0];

      if (!exact) {
        setScanAlert({
          tone: 'error',
          message: `Không tìm thấy thiết bị với mã IMEI / Serial "${raw}".`,
        });
      } else if (exact.status !== 'available') {
        setScanAlert({
          tone: 'error',
          message: `Chặn bán: Thiết bị ${exact.imei || exact.serialNumber} hiện đang ở trạng thái "${exact.status}" (không khả dụng).`,
        });
        toast.error('Thiết bị không ở trạng thái khả dụng!');
      } else {
        addSerializedDevice(exact);
        setImeiScanInput('');
      }
    } catch (err) {
      setScanAlert({ tone: 'error', message: parseApiError(err).message });
    } finally {
      setScanningImei(false);
    }
  };

  const removeCartLine = (key: string) => {
    setCart((prev) => prev.filter((l) => l.key !== key));
    resetCheckoutIntent();
  };

  const updateBulkQuantity = (key: string, nextQty: number) => {
    if (nextQty <= 0) {
      removeCartLine(key);
      return;
    }
    setCart((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const cap = l.maxStock ?? 99;
        return { ...l, quantity: Math.min(cap, nextQty) };
      }),
    );
    resetCheckoutIntent();
  };

  const handleQuickOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = openingCashInput.replace(/[^\d]/g, '');
    if (!digits) {
      toast.error('Vui lòng nhập tiền quỹ đầu ca hợp lệ.');
      return;
    }
    setOpeningShift(true);
    try {
      const res = await api.post(
        '/shifts/open',
        { branchId: 'CN01', openingCash: digits },
        withIdempotency(generateIdempotencyKey('shift_open')),
      );
      const opened: ShiftClosingDTO = res.data?.data ?? res.data;
      setCurrentShift(opened);
      setShowOpenShift(false);
      toast.success(`Đã mở ca bán hàng ${opened.code}`);
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setOpeningShift(false);
    }
  };

  const validateBeforeCheckout = (): boolean => {
    const errors: Record<string, string> = {};
    if (cart.length === 0) {
      errors.cart = 'Vui lòng thêm ít nhất 1 thiết bị hoặc sản phẩm vào giỏ POS.';
    }
    if (customerMode === 'walkin' && !walkInName.trim()) {
      errors.customerName = 'Vui lòng nhập tên khách hàng.';
    }
    if (customerMode === 'existing' && !selectedCustomer) {
      errors.customerId = 'Vui lòng chọn một khách hàng trong danh sách.';
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      toast.error('Vui lòng kiểm tra lại thông tin đơn hàng POS.');
      return false;
    }
    return true;
  };

  const handleSubmitOrder = async () => {
    if (!validateBeforeCheckout()) {
      setConfirmOpen(false);
      return;
    }
    setSubmitting(true);
    setSubmitError('');
    setConflictBanner('');
    setFieldErrors({});

    // Group serialized devices by SKU while keeping explicit deviceIds
    const grouped = new Map<
      string,
      { sku: string; quantity: number; deviceIds?: string[]; imeis?: string[] }
    >();
    for (const line of cart) {
      if (line.trackingMode === 'serialized' && line.deviceId) {
        const existing = grouped.get(line.sku);
        if (existing) {
          existing.quantity += 1;
          existing.deviceIds = [...(existing.deviceIds ?? []), line.deviceId];
          if (line.imei) existing.imeis = [...(existing.imeis ?? []), line.imei];
        } else {
          grouped.set(line.sku, {
            sku: line.sku,
            quantity: 1,
            deviceIds: [line.deviceId],
            imeis: line.imei ? [line.imei] : [],
          });
        }
      } else {
        grouped.set(line.sku, { sku: line.sku, quantity: line.quantity });
      }
    }

    const payload = {
      channel: 'store' as const,
      branchId: 'CN01',
      customerId: customerMode === 'existing' ? selectedCustomer?._id : undefined,
      customerName:
        customerMode === 'existing'
          ? selectedCustomer?.fullName ?? 'Khách lẻ tại quầy'
          : walkInName.trim() || 'Khách lẻ tại quầy',
      customerPhone:
        customerMode === 'existing'
          ? selectedCustomer?.phoneNormalized
          : walkInPhone.trim() || undefined,
      paymentMethod,
      promotionCode: promotionCode.trim() ? promotionCode.trim().toUpperCase() : undefined,
      shiftId: currentShift?._id,
      notes: notes.trim() || undefined,
      items: Array.from(grouped.values()),
    };

    try {
      // IMPORTANT: Reuses `idemKey` across retries for the same checkout intent
      const res = await api.post('/orders', payload, withIdempotency(idemKey));
      const order: OrderDTO = res.data?.data ?? res.data;
      setConfirmOpen(false);
      setCreatedOrder(order);
      setQuickCaptureKey(generateIdempotencyKey('pos_pay'));
      setQuickHandoverKey(generateIdempotencyKey('pos_handover'));
      setQuickCaptureEvidence('');
      setCart([]);
      setPromotionCode('');
      setNotes('');
      setIdemKey(generateIdempotencyKey('pos_order'));
      toast.success(`Đã tạo đơn POS ${order.code} và giữ máy thành công!`);
      void loadShiftAndCatalog();
    } catch (err) {
      setConfirmOpen(false);
      const parsed = parseApiError(err);
      if (parsed.fieldErrors) setFieldErrors(parsed.fieldErrors);

      if (axios.isAxiosError(err) && err.response?.status === 409) {
        setConflictBanner(
          `${parsed.message} (Mã 409: Thiết bị vừa được giữ bởi đơn khác hoặc giá đã thay đổi. Vui lòng tải lại danh sách khả dụng.)`,
        );
      } else if (parsed.code === 'NETWORK_TIMEOUT') {
        setSubmitError(
          `${parsed.message} Khóa Idempotency (${idemKey.slice(-8)}) được giữ nguyên — bạn có thể bấm thử lại an toàn mà không bị tạo trùng đơn.`,
        );
      } else {
        setSubmitError(parsed.message);
      }
      toast.error(parsed.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickCapture = async () => {
    if (!createdOrder) return;
    if (createdOrder.paymentMethod === 'transfer' && !quickCaptureEvidence.trim()) {
      toast.error('Bắt buộc nhập mã giao dịch / tham chiếu sao kê ngân hàng đã đối soát.');
      return;
    }
    setQuickCapturePending(true);
    try {
      const remaining =
        parseVndBigInt(createdOrder.total) - parseVndBigInt(createdOrder.financial?.capturedAmount);
      await api.post(
        '/payments/capture',
        {
          orderId: createdOrder._id,
          amount: (remaining > 0n ? remaining : parseVndBigInt(createdOrder.total)).toString(),
          method: createdOrder.paymentMethod,
          evidenceRef:
            createdOrder.paymentMethod === 'transfer'
              ? quickCaptureEvidence.trim()
              : 'POS_CASH_COUNTER',
          shiftId: currentShift?._id,
        },
        withIdempotency(quickCaptureKey),
      );
      const refreshed = await api.get(`/orders/${createdOrder._id}`);
      setCreatedOrder(refreshed.data?.data ?? refreshed.data);
      toast.success(`Đã xác nhận thu tiền cho đơn ${createdOrder.code}!`);
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setQuickCapturePending(false);
    }
  };

  const handleQuickHandover = async () => {
    if (!createdOrder) return;
    setQuickHandoverPending(true);
    try {
      const res = await api.post(
        `/orders/${createdOrder._id}/handover`,
        {},
        withIdempotency(quickHandoverKey),
      );
      setCreatedOrder(res.data?.data ?? res.data);
      toast.success(`Đã bàn giao thiết bị & hoàn tất đơn ${createdOrder.code}!`);
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setQuickHandoverPending(false);
    }
  };

  const filteredDevices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return devices.filter((d) => {
      if (d.status !== 'available') return false;
      if (!q) return true;
      return (
        d.sku.toLowerCase().includes(q) ||
        (d.imei ?? '').toLowerCase().includes(q) ||
        (d.serialNumber ?? '').toLowerCase().includes(q) ||
        (d.productName ?? '').toLowerCase().includes(q)
      );
    });
  }, [devices, searchQuery]);

  const filteredSkus = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return skus.filter((s) => {
      if (!q) return true;
      return (
        s.sku.toLowerCase().includes(q) ||
        s.productName.toLowerCase().includes(q) ||
        s.brand.toLowerCase().includes(q) ||
        s.color.toLowerCase().includes(q)
      );
    });
  }, [skus, searchQuery]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers.slice(0, 20);
    return customers
      .filter(
        (c) =>
          c.fullName.toLowerCase().includes(q) ||
          (c.phoneNormalized ?? '').toLowerCase().includes(q) ||
          (c.emailNormalized ?? '').toLowerCase().includes(q),
      )
      .slice(0, 20);
  }, [customers, customerSearch]);

  if (!canSell) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Không có quyền bán hàng POS"
          description="Chỉ vai trò Bán hàng hoặc Quản trị viên mới được phép tạo đơn hàng tại quầy."
          roleLabel={ROLE_LABELS[user.role] ?? user.role}
        />
      </div>
    );
  }

  return (
    <div className="px-4 lg:px-6 space-y-5">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] font-semibold tracking-tight text-[#1d1d1f]">
            Bán hàng tại quầy (POS)
          </h1>
          <p className="text-sm text-[#6e6e73]">
            Quét IMEI khả dụng, chọn khách hàng và tạo đơn nguyên tử chống vượt tồn kho.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadShiftAndCatalog()}
            className="sk-btn sk-btn-secondary-neutral min-h-[44px]"
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            Làm mới tồn
          </button>
          <Link to="/dashboard/orders" className="sk-btn sk-btn-secondary min-h-[44px]">
            Danh sách đơn hàng
          </Link>
        </div>
      </div>

      {/* Shift Status Banner */}
      <div
        className={`rounded-[24px] p-4 sm:px-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] ${
          currentShift ? 'bg-white border border-[#008009]/20' : 'bg-[#fff4eb] border border-[#f56300]/30'
        }`}
      >
        {shiftLoading ? (
          <div className="flex items-center gap-2 text-sm text-[#6e6e73]">
            <Clock className="size-4 animate-spin" aria-hidden="true" />
            Đang kiểm tra trạng thái ca bán hàng...
          </div>
        ) : currentShift ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-full bg-[#e8f6ea] text-[#008009]">
                <Clock className="size-5" aria-hidden="true" />
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-[#1d1d1f]">
                    Ca đang mở: {currentShift.code}
                  </span>
                  <StatusBadge status="open" label="Đang hoạt động" />
                </div>
                <p className="text-xs text-[#6e6e73] mt-0.5">
                  Mở lúc {formatDateTimeVN(currentShift.openedAt)} · Quỹ đầu ca:{' '}
                  <strong className="text-[#1d1d1f]">{formatVnd(currentShift.openingCash)}</strong>
                </p>
              </div>
            </div>
            <Link to="/dashboard/shifts" className="sk-btn sk-btn-secondary-neutral">
              Quản lý ca & Chốt ca
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="size-5 shrink-0 text-[#b64400] mt-0.5" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-[#1d1d1f]">
                    Chưa có ca bán hàng đang mở tại chi nhánh CN01
                  </p>
                  <p className="text-xs text-[#424245] mt-0.5">
                    Cần mở ca thu ngân để ghi nhận doanh thu và đối soát tiền mặt/chuyển khoản cuối ca.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canManageShift && (
                  <button
                    type="button"
                    onClick={() => setShowOpenShift((v) => !v)}
                    className="sk-btn sk-btn-primary"
                  >
                    Mở ca nhanh
                  </button>
                )}
                <Link to="/dashboard/shifts" className="sk-btn sk-btn-secondary-neutral">
                  Đi tới trang Chốt ca
                </Link>
              </div>
            </div>

            {showOpenShift && canManageShift && (
              <form
                onSubmit={handleQuickOpenShift}
                className="flex flex-wrap items-end gap-3 rounded-2xl bg-white p-4 border border-[#d2d2d7]"
              >
                <div className="flex-1 min-w-[200px]">
                  <label htmlFor="pos-opening-cash" className="block text-xs font-medium text-[#424245] mb-1">
                    Tiền mặt quỹ đầu ca (VND)
                  </label>
                  <input
                    id="pos-opening-cash"
                    type="number"
                    min={0}
                    step={1000}
                    value={openingCashInput}
                    onChange={(e) => setOpeningCashInput(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white px-3.5 text-sm text-[#1d1d1f]"
                    required
                  />
                </div>
                <button type="submit" disabled={openingShift} className="sk-btn sk-btn-primary min-h-[44px]">
                  {openingShift ? 'Đang mở ca...' : 'Xác nhận mở ca'}
                </button>
              </form>
            )}
          </div>
        )}
      </div>

      {/* Created Order Quick Stepper (Post-Creation Workflow) */}
      {createdOrder && (
        <div className="rounded-[24px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.08)] border border-[#0071e3]/25 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-full bg-[#e8f6ea] text-[#008009]">
                <CheckCircle2 className="size-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-lg font-semibold text-[#1d1d1f]">
                  Đơn POS {createdOrder.code} — {formatVnd(createdOrder.total)}
                </h2>
                <p className="text-xs text-[#6e6e73]">
                  Khách: {createdOrder.customerName} · Giữ chỗ đến:{' '}
                  {formatDateTimeVN(createdOrder.reservationExpiresAt)}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={createdOrder.status} domain="order" />
              <button
                type="button"
                onClick={() => navigate(`/dashboard/orders/${createdOrder._id}`)}
                className="sk-btn sk-btn-secondary"
              >
                Mở chi tiết đơn
                <ArrowRight className="size-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setCreatedOrder(null)}
                className="sk-btn sk-btn-secondary-neutral"
              >
                Tạo đơn mới
              </button>
            </div>
          </div>

          {/* 3-Step Visual Separation: Created -> Paid -> Handed Over */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="rounded-2xl bg-[#f5f5f7] p-4">
              <p className="text-xs font-semibold uppercase text-[#008009]">Bước 1 · Đã tạo đơn & giữ máy</p>
              <p className="mt-1 text-sm font-medium text-[#1d1d1f]">
                {createdOrder.items.reduce((s, i) => s + i.quantity, 0)} sản phẩm đang giữ chỗ
              </p>
              <p className="text-xs text-[#6e6e73] mt-0.5">Mã: {createdOrder.code}</p>
            </div>

            <div className="rounded-2xl bg-[#f5f5f7] p-4 space-y-2">
              <p className="text-xs font-semibold uppercase text-[#0066cc]">Bước 2 · Xác nhận thu tiền</p>
              <p className="text-sm font-medium text-[#1d1d1f]">
                Đã thu: {formatVnd(createdOrder.financial?.capturedAmount)} /{' '}
                {formatVnd(createdOrder.total)}
              </p>
              {createdOrder.status === 'pending_payment' && canCapture ? (
                <div className="space-y-2">
                  {createdOrder.paymentMethod === 'transfer' && (
                    <div>
                      <input
                        type="text"
                        value={quickCaptureEvidence}
                        onChange={(e) => setQuickCaptureEvidence(e.target.value)}
                        placeholder="Mã giao dịch sao kê ngân hàng..."
                        aria-label="Mã đối soát chuyển khoản"
                        className="w-full min-h-[40px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs"
                      />
                      <p className="text-[11px] text-[#b64400] mt-1">
                        Không dùng ảnh chụp màn hình chưa đối soát.
                      </p>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={quickCapturePending}
                    onClick={handleQuickCapture}
                    className="sk-btn sk-btn-primary w-full"
                  >
                    <Banknote className="size-4" aria-hidden="true" />
                    {quickCapturePending ? 'Đang thu tiền...' : 'Xác nhận đã thu đủ tiền'}
                  </button>
                </div>
              ) : createdOrder.status === 'pending_payment' ? (
                <p className="text-xs text-[#b64400]">
                  Chờ Thu ngân (quyền payments:capture) xác nhận thu tiền.
                </p>
              ) : (
                <p className="text-xs font-medium text-[#008009]">Đã hoàn tất xác nhận thu tiền.</p>
              )}
            </div>

            <div className="rounded-2xl bg-[#f5f5f7] p-4 space-y-2">
              <p className="text-xs font-semibold uppercase text-[#424245]">Bước 3 · Bàn giao thiết bị</p>
              {createdOrder.status === 'completed' ? (
                <p className="text-xs font-medium text-[#008009]">
                  Đã bàn giao lúc {formatDateTimeVN(createdOrder.fulfilledAt)} (Device → sold).
                </p>
              ) : createdOrder.status === 'paid' ? (
                <button
                  type="button"
                  disabled={quickHandoverPending}
                  onClick={handleQuickHandover}
                  className="sk-btn sk-btn-primary w-full"
                >
                  <PackageCheck className="size-4" aria-hidden="true" />
                  {quickHandoverPending ? 'Đang bàn giao...' : 'Bàn giao thiết bị cho khách'}
                </button>
              ) : (
                <p className="text-xs text-[#6e6e73]">
                  Chỉ mở khóa bàn giao sau khi trạng thái đơn là Đã thanh toán.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mobile Tab Switcher */}
      <div className="flex rounded-full bg-[#e8e8ed] p-1 lg:hidden" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === 'catalog'}
          onClick={() => setMobileTab('catalog')}
          className={`flex-1 rounded-full py-2.5 text-sm font-semibold transition-all cursor-pointer border-0 ${
            mobileTab === 'catalog' ? 'bg-white text-[#1d1d1f] shadow-xs' : 'bg-transparent text-[#6e6e73]'
          }`}
        >
          Quét IMEI / Sản phẩm
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === 'cart'}
          onClick={() => setMobileTab('cart')}
          className={`flex-1 rounded-full py-2.5 text-sm font-semibold transition-all cursor-pointer border-0 ${
            mobileTab === 'cart' ? 'bg-white text-[#1d1d1f] shadow-xs' : 'bg-transparent text-[#6e6e73]'
          }`}
        >
          Giỏ POS ({totalUnitsInCart})
        </button>
      </div>

      {/* Main Split 2-Column Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* LEFT COLUMN: IMEI Scanner + Available Devices / SKUs */}
        <section
          aria-label="Tìm kiếm và quét IMEI"
          className={`lg:col-span-7 space-y-4 ${mobileTab === 'cart' ? 'hidden lg:block' : 'block'}`}
        >
          {/* IMEI Scanner Box */}
          <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-3">
            <form onSubmit={handleScanImeiSubmit} className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <ScanBarcode
                  className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[#6e6e73]"
                  aria-hidden="true"
                />
                <input
                  ref={imeiInputRef}
                  type="text"
                  value={imeiScanInput}
                  onChange={(e) => setImeiScanInput(e.target.value)}
                  placeholder="Quét hoặc nhập chính xác IMEI 15 số / Serial rồi nhấn Enter..."
                  aria-label="Quét IMEI thiết bị"
                  className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-[#fafafc] pl-10 pr-4 text-sm font-mono text-[#1d1d1f]"
                />
              </div>
              <button
                type="submit"
                disabled={scanningImei || !imeiScanInput.trim()}
                className="sk-btn sk-btn-primary min-h-[44px]"
              >
                {scanningImei ? 'Đang kiểm tra...' : 'Thêm theo IMEI'}
              </button>
            </form>

            {scanAlert && (
              <div
                role="alert"
                className={`rounded-xl px-3.5 py-2.5 text-xs font-medium ${
                  scanAlert.tone === 'error'
                    ? 'bg-[#fdecec] text-[#c40000]'
                    : 'bg-[#e8f2fc] text-[#0066cc]'
                }`}
              >
                {scanAlert.message}
              </div>
            )}
          </div>

          {/* Available Devices / SKU Browser */}
          <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="inline-flex rounded-full bg-[#f5f5f7] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setSourceTab('devices');
                    setCatalogPage(1);
                  }}
                  className={`rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer border-0 ${
                    sourceTab === 'devices'
                      ? 'bg-[#1d1d1f] text-white'
                      : 'bg-transparent text-[#6e6e73]'
                  }`}
                >
                  Thiết bị khả dụng ({filteredDevices.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSourceTab('skus');
                    setCatalogPage(1);
                  }}
                  className={`rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer border-0 ${
                    sourceTab === 'skus'
                      ? 'bg-[#1d1d1f] text-white'
                      : 'bg-transparent text-[#6e6e73]'
                  }`}
                >
                  Danh mục SKU ({filteredSkus.length})
                </button>
              </div>

              <div className="relative flex-1 sm:max-w-xs">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#6e6e73]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCatalogPage(1);
                  }}
                  placeholder="Lọc theo tên, SKU, IMEI..."
                  aria-label="Lọc danh sách sản phẩm"
                  className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] bg-white pl-9 pr-3 text-sm"
                />
              </div>
            </div>

            {catalogLoading ? (
              <PageSkeleton variant="table" />
            ) : catalogError ? (
              <ErrorState
                title="Không thể tải tồn kho POS"
                message={catalogError}
                onRetry={() => void loadShiftAndCatalog()}
              />
            ) : sourceTab === 'devices' ? (
              filteredDevices.length === 0 ? (
                <EmptyState
                  icon={<Smartphone className="size-6" aria-hidden="true" />}
                  title="Không có thiết bị khả dụng phù hợp"
                  description="Chỉ những máy ở trạng thái Khả dụng (available) mới được phép thêm vào giỏ POS."
                />
              ) : (
                <div className="space-y-2">
                <div className="max-h-[520px] overflow-y-auto divide-y divide-[#e8e8ed] pr-1">
                  {filteredDevices
                    .slice(
                      (Math.min(catalogPage, Math.max(1, Math.ceil(filteredDevices.length / catalogPageSize))) - 1) *
                        catalogPageSize,
                      Math.min(catalogPage, Math.max(1, Math.ceil(filteredDevices.length / catalogPageSize))) *
                        catalogPageSize,
                    )
                    .map((dev) => {
                    const inCart = cart.some((l) => l.deviceId === dev._id);
                    const skuInfo = skuMap.get(dev.sku);
                    return (
                      <div
                        key={dev._id}
                        className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-[#1d1d1f]">
                              {dev.productName || skuInfo?.productName || dev.sku}
                            </span>
                            <StatusBadge status={dev.status} domain="device" />
                            <span className="rounded-md bg-[#f5f5f7] px-2 py-0.5 text-[11px] font-medium text-[#424245]">
                              {dev.condition?.grade === 'new' ? 'Máy mới' : `Cũ (${dev.condition?.grade ?? 'used'})`}
                            </span>
                          </div>
                          <p className="mt-1 text-xs font-mono text-[#424245]">
                            IMEI/SN: <strong>{dev.imei || dev.serialNumber || '—'}</strong> · SKU:{' '}
                            {dev.sku} · Vị trí: {dev.locationId}
                          </p>
                        </div>
                        <div className="flex items-center justify-between gap-3 sm:justify-end">
                          <span className="text-sm font-semibold text-[#1d1d1f]">
                            {formatVnd(skuInfo?.price ?? '0')}
                          </span>
                          <button
                            type="button"
                            disabled={inCart}
                            onClick={() => addSerializedDevice(dev)}
                            className={`sk-btn min-h-[40px] ${
                              inCart ? 'sk-btn-secondary-neutral' : 'sk-btn-primary'
                            }`}
                          >
                            {inCart ? 'Đã trong giỏ' : 'Thêm máy'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <PaginationBar
                  page={Math.min(catalogPage, Math.max(1, Math.ceil(filteredDevices.length / catalogPageSize)))}
                  pageSize={catalogPageSize}
                  total={filteredDevices.length}
                  unitLabel="thiết bị khả dụng"
                  className="rounded-2xl border border-[#e8e8ed]"
                  onPageChange={setCatalogPage}
                />
                </div>
              )
            ) : filteredSkus.length === 0 ? (
              <EmptyState
                title="Không tìm thấy SKU phù hợp"
                description="Thử tìm kiếm với từ khóa hoặc mã SKU khác."
              />
            ) : (
              <div className="space-y-2">
              <div className="max-h-[520px] overflow-y-auto divide-y divide-[#e8e8ed] pr-1">
                {filteredSkus
                  .slice(
                    (Math.min(catalogPage, Math.max(1, Math.ceil(filteredSkus.length / catalogPageSize))) - 1) *
                      catalogPageSize,
                    Math.min(catalogPage, Math.max(1, Math.ceil(filteredSkus.length / catalogPageSize))) *
                      catalogPageSize,
                  )
                  .map((s) => (
                  <div
                    key={s.sku}
                    className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[#1d1d1f]">{s.productName}</span>
                        <span className="rounded-full bg-[#f5f5f7] px-2.5 py-0.5 text-[11px] font-medium text-[#424245]">
                          {s.color}
                          {s.storageGb ? ` · ${s.storageGb}GB` : ''}
                        </span>
                        <StatusBadge
                          tone={s.availableStock > 0 ? 'success' : 'danger'}
                          label={s.availableStock > 0 ? `Tồn: ${s.availableStock}` : 'Hết hàng'}
                        />
                      </div>
                      <p className="mt-1 text-xs font-mono text-[#6e6e73]">
                        SKU: {s.sku} ·{' '}
                        {s.trackingMode === 'serialized' ? 'Quản lý theo IMEI' : 'Phụ kiện số lượng'}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-3 sm:justify-end">
                      <span className="text-sm font-semibold text-[#1d1d1f]">{formatVnd(s.price)}</span>
                      <button
                        type="button"
                        disabled={s.availableStock <= 0}
                        onClick={() => addBulkSku(s)}
                        className="sk-btn sk-btn-secondary min-h-[40px]"
                      >
                        {s.trackingMode === 'serialized' ? 'Chọn IMEI' : 'Thêm vào giỏ'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <PaginationBar
                page={Math.min(catalogPage, Math.max(1, Math.ceil(filteredSkus.length / catalogPageSize)))}
                pageSize={catalogPageSize}
                total={filteredSkus.length}
                unitLabel="mã SKU"
                className="rounded-2xl border border-[#e8e8ed]"
                onPageChange={setCatalogPage}
              />
              </div>
            )}
          </div>
        </section>

        {/* RIGHT COLUMN: POS Cart, Customer, Promo, Payment, Idempotent Submit */}
        <section
          aria-label="Giỏ hàng và thanh toán POS"
          className={`lg:col-span-5 space-y-4 ${mobileTab === 'catalog' ? 'hidden lg:block' : 'block'}`}
        >
          <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingCart className="size-5 text-[#0071e3]" aria-hidden="true" />
                <h2 className="text-lg font-semibold text-[#1d1d1f]">
                  Giỏ đơn POS ({totalUnitsInCart})
                </h2>
              </div>
              <span
                className="rounded-full bg-[#f5f5f7] px-2.5 py-1 text-[11px] font-mono text-[#6e6e73]"
                title={`Idempotency-Key: ${idemKey}`}
              >
                Key: {idemKey.slice(-8)}
              </span>
            </div>

            {conflictBanner && (
              <div role="alert" className="rounded-2xl bg-[#fdecec] p-3.5 text-xs text-[#c40000] space-y-2">
                <p className="font-semibold">Xung đột tồn kho / đơn hàng (409)</p>
                <p>{conflictBanner}</p>
                <button
                  type="button"
                  onClick={() => {
                    setConflictBanner('');
                    void loadShiftAndCatalog();
                  }}
                  className="sk-btn sk-btn-secondary-neutral text-xs py-1.5"
                >
                  Tải lại tồn kho mới nhất
                </button>
              </div>
            )}

            {submitError && (
              <div role="alert" className="rounded-2xl bg-[#fdecec] p-3.5 text-xs text-[#c40000]">
                {submitError}
              </div>
            )}

            {/* Cart Lines */}
            {cart.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#d2d2d7] p-8 text-center">
                <p className="text-sm font-medium text-[#424245]">Giỏ hàng POS đang trống</p>
                <p className="mt-1 text-xs text-[#6e6e73]">
                  Quét IMEI hoặc chọn sản phẩm ở cột bên trái để bắt đầu lập đơn.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[#e8e8ed] max-h-[260px] overflow-y-auto pr-1">
                {cart.map((line) => (
                  <li key={line.key} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#1d1d1f] truncate">{line.productName}</p>
                      <p className="text-xs font-mono text-[#6e6e73]">
                        {line.sku}
                        {line.imei ? ` · IMEI: ${line.imei}` : ''}
                      </p>
                      <p className="mt-1 text-xs font-medium text-[#1d1d1f]">
                        {formatVnd(line.unitPrice)} × {line.quantity}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {line.trackingMode === 'bulk' && (
                        <div className="inline-flex items-center rounded-full border border-[#d2d2d7]">
                          <button
                            type="button"
                            aria-label={`Giảm số lượng ${line.sku}`}
                            onClick={() => updateBulkQuantity(line.key, line.quantity - 1)}
                            className="inline-flex size-8 items-center justify-center bg-transparent border-0 cursor-pointer"
                          >
                            <Minus className="size-3.5" aria-hidden="true" />
                          </button>
                          <span className="w-6 text-center text-xs font-semibold">{line.quantity}</span>
                          <button
                            type="button"
                            aria-label={`Tăng số lượng ${line.sku}`}
                            onClick={() => updateBulkQuantity(line.key, line.quantity + 1)}
                            className="inline-flex size-8 items-center justify-center bg-transparent border-0 cursor-pointer"
                          >
                            <Plus className="size-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      )}
                      <button
                        type="button"
                        aria-label={`Xóa ${line.productName}`}
                        onClick={() => removeCartLine(line.key)}
                        className="inline-flex size-9 items-center justify-center rounded-full text-[#6e6e73] hover:bg-[#fdecec] hover:text-[#e30000] bg-transparent border-0 cursor-pointer"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {fieldErrors.cart && <p className="text-xs font-medium text-[#e30000]">{fieldErrors.cart}</p>}

            {/* Customer Picker */}
            <div className="space-y-3 border-t border-[#e8e8ed] pt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
                  Khách hàng
                </span>
                <div className="inline-flex rounded-full bg-[#f5f5f7] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerMode('walkin');
                      resetCheckoutIntent();
                    }}
                    className={`rounded-full px-3 py-1 font-medium border-0 cursor-pointer ${
                      customerMode === 'walkin' ? 'bg-white text-[#1d1d1f] shadow-xs' : 'bg-transparent text-[#6e6e73]'
                    }`}
                  >
                    Khách lẻ
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerMode('existing');
                      resetCheckoutIntent();
                    }}
                    className={`rounded-full px-3 py-1 font-medium border-0 cursor-pointer ${
                      customerMode === 'existing' ? 'bg-white text-[#1d1d1f] shadow-xs' : 'bg-transparent text-[#6e6e73]'
                    }`}
                  >
                    Khách có hồ sơ
                  </button>
                </div>
              </div>

              {customerMode === 'walkin' ? (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="pos-walkin-name" className="block text-xs text-[#6e6e73] mb-1">
                      Tên khách hàng
                    </label>
                    <input
                      id="pos-walkin-name"
                      type="text"
                      value={walkInName}
                      onChange={(e) => {
                        setWalkInName(e.target.value);
                        resetCheckoutIntent();
                      }}
                      aria-invalid={Boolean(fieldErrors.customerName)}
                      className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                    />
                    {fieldErrors.customerName && (
                      <p className="mt-1 text-xs text-[#e30000]">{fieldErrors.customerName}</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="pos-walkin-phone" className="block text-xs text-[#6e6e73] mb-1">
                      Số điện thoại (tùy chọn)
                    </label>
                    <input
                      id="pos-walkin-phone"
                      type="tel"
                      value={walkInPhone}
                      onChange={(e) => {
                        setWalkInPhone(e.target.value);
                        resetCheckoutIntent();
                      }}
                      placeholder="090xxxxxxx"
                      className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <input
                    type="search"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Tìm khách theo tên hoặc SĐT..."
                    aria-label="Tìm khách hàng"
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                  />
                  {selectedCustomer ? (
                    <div className="flex items-center justify-between rounded-xl bg-[#e8f2fc] px-3 py-2.5 text-xs">
                      <div className="flex items-center gap-2">
                        <User className="size-4 text-[#0071e3]" aria-hidden="true" />
                        <div>
                          <p className="font-semibold text-[#1d1d1f]">{selectedCustomer.fullName}</p>
                          <p className="text-[#424245]">
                            {selectedCustomer.phoneNormalized || selectedCustomer.emailNormalized || '—'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCustomer(null);
                          resetCheckoutIntent();
                        }}
                        className="text-xs font-semibold text-[#0066cc] bg-transparent border-0 cursor-pointer"
                      >
                        Đổi khách
                      </button>
                    </div>
                  ) : (
                    <div className="max-h-36 overflow-y-auto rounded-xl border border-[#e8e8ed] divide-y divide-[#e8e8ed]">
                      {filteredCustomers.length === 0 ? (
                        <div className="p-3 text-center text-xs text-[#6e6e73]">
                          Không tìm thấy khách hàng.{' '}
                          <Link to="/dashboard/customers" className="text-[#0066cc] font-medium inline-flex items-center gap-1">
                            <UserPlus className="size-3" aria-hidden="true" />
                            Tạo hồ sơ
                          </Link>
                        </div>
                      ) : (
                        filteredCustomers.map((c) => (
                          <button
                            key={c._id}
                            type="button"
                            onClick={() => {
                              setSelectedCustomer(c);
                              resetCheckoutIntent();
                            }}
                            className="w-full flex items-center justify-between px-3 py-2 text-left text-xs hover:bg-[#f5f5f7] bg-white border-0 cursor-pointer"
                          >
                            <span className="font-medium text-[#1d1d1f]">{c.fullName}</span>
                            <span className="text-[#6e6e73]">{c.phoneNormalized || '—'}</span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                  {fieldErrors.customerId && (
                    <p className="text-xs text-[#e30000]">{fieldErrors.customerId}</p>
                  )}
                </div>
              )}
            </div>

            {/* Promo & Payment Method */}
            <div className="space-y-3 border-t border-[#e8e8ed] pt-4">
              <div>
                <label htmlFor="pos-promo" className="block text-xs font-medium text-[#424245] mb-1">
                  Mã khuyến mãi (tùy chọn)
                </label>
                <div className="relative">
                  <Tag
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#6e6e73]"
                    aria-hidden="true"
                  />
                  <input
                    id="pos-promo"
                    type="text"
                    value={promotionCode}
                    onChange={(e) => {
                      setPromotionCode(e.target.value.toUpperCase());
                      resetCheckoutIntent();
                    }}
                    placeholder="VD: AXIST500K"
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] pl-9 pr-3 text-sm uppercase font-mono"
                  />
                </div>
                {fieldErrors.promotionCode && (
                  <p className="mt-1 text-xs text-[#e30000]">{fieldErrors.promotionCode}</p>
                )}
              </div>

              <div>
                <span className="block text-xs font-medium text-[#424245] mb-1.5">
                  Phương thức thanh toán dự kiến
                </span>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentMethod('cash');
                      resetCheckoutIntent();
                    }}
                    className={`flex items-center justify-center gap-2 min-h-[44px] rounded-xl border text-sm font-medium cursor-pointer ${
                      paymentMethod === 'cash'
                        ? 'border-[#0071e3] bg-[#e8f2fc] text-[#0066cc]'
                        : 'border-[#d2d2d7] bg-white text-[#1d1d1f]'
                    }`}
                  >
                    <Banknote className="size-4" aria-hidden="true" />
                    Tiền mặt
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentMethod('transfer');
                      resetCheckoutIntent();
                    }}
                    className={`flex items-center justify-center gap-2 min-h-[44px] rounded-xl border text-sm font-medium cursor-pointer ${
                      paymentMethod === 'transfer'
                        ? 'border-[#0071e3] bg-[#e8f2fc] text-[#0066cc]'
                        : 'border-[#d2d2d7] bg-white text-[#1d1d1f]'
                    }`}
                  >
                    <CreditCard className="size-4" aria-hidden="true" />
                    Chuyển khoản
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="pos-notes" className="block text-xs font-medium text-[#424245] mb-1">
                  Ghi chú đơn hàng
                </label>
                <input
                  id="pos-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => {
                    setNotes(e.target.value);
                    resetCheckoutIntent();
                  }}
                  placeholder="Ghi chú hỗ trợ bàn giao..."
                  className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                />
              </div>
            </div>

            {/* Summary & CTA */}
            <div className="border-t border-[#e8e8ed] pt-4 space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-[#6e6e73]">Tạm tính (giá cuối do máy chủ tính)</span>
                <span className="text-xl font-semibold text-[#1d1d1f]">{formatVnd(cartSubtotal)}</span>
              </div>
              <button
                type="button"
                disabled={submitting || cart.length === 0}
                onClick={() => {
                  if (validateBeforeCheckout()) setConfirmOpen(true);
                }}
                className="sk-btn sk-btn-primary sk-btn-elevated w-full min-h-[48px]"
              >
                {submitting ? 'Đang tạo đơn & giữ máy...' : 'Tạo đơn POS & Giữ thiết bị'}
              </button>
              <p className="text-[11px] text-[#6e6e73] text-center">
                Tạo đơn sẽ chuyển thiết bị sang <strong>Đang giữ chỗ (reserved)</strong>. Thu tiền và bàn giao là các bước tách biệt.
              </p>
            </div>
          </div>
        </section>
      </div>

      <ConfirmActionModal
        open={confirmOpen}
        title="Xác nhận tạo đơn bán hàng POS"
        description="Hệ thống sẽ giữ chỗ nguyên tử các thiết bị đã chọn trong MongoDB và tính giá cuối cùng kèm khuyến mãi (nếu có) tại máy chủ."
        affectedCount={totalUnitsInCart}
        affectedUnit="sản phẩm"
        affectedAmountVnd={cartSubtotal}
        confirmLabel="Tạo đơn ngay"
        pending={submitting}
        onConfirm={() => void handleSubmitOrder()}
        onClose={() => setConfirmOpen(false)}
      />
    </div>
  );
}

export default PosPage;
