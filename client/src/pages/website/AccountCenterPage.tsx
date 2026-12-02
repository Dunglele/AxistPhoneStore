import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import {
  CheckCircle2,
  Clock,
  Heart,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  MapPin,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Search,
  ShieldCheck,
  ShoppingBag,
  Star,
  Trash2,
  User as UserIcon,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, parseApiError, withIdempotency } from '../../api/client';
import type {
  AccountProfileDTO,
  CustomerAddressDTO,
  DeviceWarrantyLookupDTO,
  OrderDTO,
  ProductDTO,
  WarrantyDTO,
} from '../../contracts/types';
import { ROLE_LABELS } from '../../contracts/permissions';
import {
  formatDateTimeVN,
  formatDateVN,
  formatVnd,
  generateIdempotencyKey,
} from '../../contracts/format';
import { useAuth } from '../../features/auth/AuthContext';
import { useCart } from '../../features/cart/CartContext';
import { useSeo } from '../../features/seo/SeoContext';
import { StatusBadge } from '../../components/store/StatusBadge';
import { ProductCard } from '../../components/store/ProductCard';
import {
  ConfirmActionModal,
  EmptyState,
  ErrorState,
  PageSkeleton,
} from '../../components/store/FeedbackStates';
import { PaginationBar } from '../../components/store/PaginationBar';

export type AccountTab = 'overview' | 'orders' | 'saved' | 'warranties' | 'profile' | 'security';

interface LocationState {
  justCreatedOrderCode?: string;
  reservationExpiresAt?: string;
}

const VALID_TABS: readonly AccountTab[] = [
  'overview',
  'orders',
  'saved',
  'warranties',
  'profile',
  'security',
] as const;

function countdownLabel(iso?: string): string {
  if (!iso) return '—';
  const diff = new Date(iso).getTime() - Date.now();
  if (Number.isNaN(diff)) return '—';
  if (diff <= 0) return 'Đã hết hạn giữ chỗ';
  const mins = Math.floor(diff / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  return `Còn ${mins} phút ${secs < 10 ? '0' : ''}${secs} giây`;
}

function getOrderStepIndex(status: string): number {
  if (status === 'cancelled' || status === 'returning') return -1;
  if (status === 'pending_payment') return 0;
  if (status === 'paid' || status === 'confirmed_cod') return 1;
  if (status === 'shipped' || status === 'delivered_pending_settlement') return 2;
  if (status === 'completed') return 3;
  return 0;
}

const ORDER_STEPS = ['Đặt đơn & Giữ máy', 'Xác nhận tiền / COD', 'Xuất kho & Giao hàng', 'Hoàn tất'];

export function AccountCenterPage({ defaultTab = 'overview' }: { defaultTab?: AccountTab }) {
  useSeo({
    title: 'Tài khoản & Đơn hàng — AxistPhoneStore',
    description: 'Quản lý đơn hàng, bảo hành IMEI và sản phẩm đã lưu tại AxistPhoneStore.',
    noindex: true,
    nofollow: true,
  });
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const navState = (location.state ?? {}) as LocationState;

  const { user: authUser, isStaff, setUserFromAuth, logout, logoutAll, savedProductIds } = useAuth();
  const { addItem } = useCart();

  const tabParam = searchParams.get('tab') as AccountTab | null;
  const activeTab: AccountTab =
    tabParam && VALID_TABS.includes(tabParam) ? tabParam : defaultTab;

  const setActiveTab = (tab: AccountTab) => {
    setSearchParams({ tab }, { replace: true });
  };

  // Core data
  const [profile, setProfile] = useState<AccountProfileDTO | null>(null);
  const [orders, setOrders] = useState<OrderDTO[]>([]);
  const [warranties, setWarranties] = useState<WarrantyDTO[]>([]);
  const [savedProducts, setSavedProducts] = useState<ProductDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [unauthenticated, setUnauthenticated] = useState(false);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);

  // Order filters & cancel modal
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');
  const [orderQuery, setOrderQuery] = useState('');
  const [ordersPage, setOrdersPage] = useState(1);
  const ordersPageSize = 5;
  const [cancelTarget, setCancelTarget] = useState<OrderDTO | null>(null);
  const [cancelling, setCancelling] = useState(false);

  // Profile & Address book form
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [addresses, setAddresses] = useState<CustomerAddressDTO[]>([]);
  const [savingProfile, setSavingProfile] = useState(false);
  const [addingAddress, setAddingAddress] = useState(false);
  const [newAddrLabel, setNewAddrLabel] = useState('Nhà riêng');
  const [newAddrRecipient, setNewAddrRecipient] = useState('');
  const [newAddrPhone, setNewAddrPhone] = useState('');
  const [newAddrDetail, setNewAddrDetail] = useState('');
  const [newAddrDefault, setNewAddrDefault] = useState(true);

  // Security / Password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwErrors, setPwErrors] = useState<Record<string, string>>({});
  const [changingPw, setChangingPw] = useState(false);
  const [logoutAllModalOpen, setLogoutAllModalOpen] = useState(false);
  const [loggingOutAll, setLoggingOutAll] = useState(false);

  // Self IMEI Warranty Lookup
  const [imeiInput, setImeiInput] = useState('');
  const [imeiResult, setImeiResult] = useState<DeviceWarrantyLookupDTO | null>(null);
  const [imeiError, setImeiError] = useState('');
  const [imeiSearching, setImeiSearching] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    setUnauthenticated(false);
    try {
      const [profRes, ordRes, warRes, savedRes] = await Promise.all([
        api.get('/auth/profile'),
        api.get('/orders/mine').catch(() => ({ data: { data: [] } })),
        api.get('/warranties/mine').catch(() => ({ data: { data: [] } })),
        api.get('/auth/saved-products').catch(() => ({ data: { data: [] } })),
      ]);

      const profData: AccountProfileDTO = profRes.data?.data ?? profRes.data;
      setProfile(profData);
      if (profData?.user) {
        setUserFromAuth(profData.user);
        setFullName(profData.customer?.fullName ?? profData.user.name ?? '');
        setPhone(profData.customer?.phoneNormalized ?? '');
        setAddresses(profData.customer?.addresses ?? []);
        setNewAddrRecipient(profData.customer?.fullName ?? profData.user.name ?? '');
        setNewAddrPhone(profData.customer?.phoneNormalized ?? '');
      }
      setOrders(Array.isArray(ordRes.data?.data) ? ordRes.data.data : []);
      setWarranties(Array.isArray(warRes.data?.data) ? warRes.data.data : []);
      setSavedProducts(Array.isArray(savedRes.data?.data) ? savedRes.data.data : []);
    } catch (err) {
      if (axios.isAxiosError(err) && err.response?.status === 401) {
        setUnauthenticated(true);
      } else {
        setError(parseApiError(err).message);
      }
    } finally {
      setLoading(false);
    }
  }, [setUserFromAuth]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Keep savedProducts list in sync if user unsaves a card inside the Saved tab
  useEffect(() => {
    setSavedProducts((prev) => prev.filter((p) => savedProductIds.includes(p._id)));
  }, [savedProductIds]);

  useEffect(() => {
    const hasPending = orders.some((o) => o.status === 'pending_payment' && o.reservationExpiresAt);
    if (!hasPending) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = orderQuery.trim().toLowerCase();
    return orders.filter((ord) => {
      if (orderStatusFilter !== 'all') {
        if (orderStatusFilter === 'active') {
          if (
            !['pending_payment', 'confirmed_cod', 'paid', 'shipped', 'delivered_pending_settlement'].includes(
              ord.status,
            )
          ) {
            return false;
          }
        } else if (ord.status !== orderStatusFilter) {
          return false;
        }
      }
      if (!q) return true;
      return (
        ord.code.toLowerCase().includes(q) ||
        ord.items.some(
          (i) => i.productName.toLowerCase().includes(q) || i.sku.toLowerCase().includes(q),
        )
      );
    });
  }, [orders, orderStatusFilter, orderQuery]);

  const handleCancelOrder = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await api.post(
        `/orders/${cancelTarget._id}/cancel`,
        { reason: 'Khách hàng tự hủy trước khi thanh toán/giao hàng' },
        withIdempotency(generateIdempotencyKey('cust_cancel')),
      );
      toast.success(`Đã hủy đơn hàng ${cancelTarget.code}.`);
      setCancelTarget(null);
      await loadAll();
    } catch (err) {
      toast.error(parseApiError(err).message);
      setCancelTarget(null);
    } finally {
      setCancelling(false);
    }
  };

  const handleReorder = (ord: OrderDTO) => {
    for (const item of ord.items) {
      addItem(
        {
          productId: item.productId,
          productName: item.productName,
          sku: item.sku,
          color: '',
          price: item.unitPrice,
          image: '',
          warrantyMonths: item.warrantyMonths,
          trackingMode: item.trackingMode,
        },
        item.quantity,
      );
    }
    toast.success(`Đã đưa ${ord.items.length} dòng sản phẩm từ đơn ${ord.code} vào giỏ hàng.`, {
      action: { label: 'Đi đến giỏ hàng', onClick: () => navigate('/cart') },
    });
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (savingProfile) return;
    setSavingProfile(true);
    try {
      const res = await api.patch('/auth/profile', {
        name: fullName.trim(),
        phone: phone.trim(),
        addresses,
      });
      const updated: AccountProfileDTO = res.data?.data;
      if (updated) {
        setProfile(updated);
        setUserFromAuth(updated.user);
        setAddresses(updated.customer?.addresses ?? addresses);
      }
      toast.success('Đã cập nhật hồ sơ và sổ địa chỉ.');
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAddAddress = async (e: FormEvent) => {
    e.preventDefault();
    if (!newAddrRecipient.trim() || !newAddrPhone.trim() || !newAddrDetail.trim()) {
      toast.error('Vui lòng nhập đủ tên người nhận, số điện thoại và địa chỉ.');
      return;
    }
    if (addresses.length >= 5) {
      toast.error('Sổ địa chỉ hỗ trợ tối đa 5 địa chỉ giao hàng.');
      return;
    }
    const nextList: CustomerAddressDTO[] = [
      ...addresses.map((a) => ({ ...a, isDefault: newAddrDefault ? false : a.isDefault })),
      {
        label: newAddrLabel.trim() || 'Địa chỉ',
        recipient: newAddrRecipient.trim(),
        phone: newAddrPhone.trim(),
        address: newAddrDetail.trim(),
        isDefault: newAddrDefault || addresses.length === 0,
      },
    ];
    setSavingProfile(true);
    try {
      const res = await api.patch('/auth/profile', {
        name: fullName.trim() || authUser?.name,
        phone: phone.trim(),
        addresses: nextList,
      });
      const updated: AccountProfileDTO = res.data?.data;
      if (updated) {
        setProfile(updated);
        setAddresses(updated.customer?.addresses ?? nextList);
      }
      setAddingAddress(false);
      setNewAddrDetail('');
      toast.success('Đã thêm địa chỉ giao hàng mới.');
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSetDefaultAddress = async (idx: number) => {
    const nextList = addresses.map((a, i) => ({ ...a, isDefault: i === idx }));
    setSavingProfile(true);
    try {
      const res = await api.patch('/auth/profile', { addresses: nextList });
      const updated: AccountProfileDTO = res.data?.data;
      if (updated) {
        setProfile(updated);
        setAddresses(updated.customer?.addresses ?? nextList);
      }
      toast.success('Đã đặt làm địa chỉ mặc định.');
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleDeleteAddress = async (idx: number) => {
    const nextList = addresses.filter((_, i) => i !== idx);
    setSavingProfile(true);
    try {
      const res = await api.patch('/auth/profile', { addresses: nextList });
      const updated: AccountProfileDTO = res.data?.data;
      if (updated) {
        setProfile(updated);
        setAddresses(updated.customer?.addresses ?? nextList);
      }
      toast.success('Đã xóa địa chỉ khỏi sổ.');
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!currentPassword) errs.currentPassword = 'Nhập mật khẩu hiện tại.';
    if (newPassword.length < 8) errs.newPassword = 'Mật khẩu mới cần tối thiểu 8 ký tự.';
    if (newPassword !== confirmPassword) errs.confirmPassword = 'Mật khẩu xác nhận không khớp.';
    if (Object.keys(errs).length > 0) {
      setPwErrors(errs);
      return;
    }

    setPwErrors({});
    setChangingPw(true);
    try {
      const res = await api.post('/auth/change-password', { currentPassword, newPassword });
      if (res.data?.user) {
        setUserFromAuth(res.data.user);
        setProfile((prev) => (prev ? { ...prev, user: res.data.user } : prev));
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Đổi mật khẩu thành công. Các phiên đăng nhập cũ đã bị thu hồi.');
    } catch (err) {
      const parsed = parseApiError(err);
      if (parsed.fieldErrors) setPwErrors(parsed.fieldErrors);
      toast.error(parsed.message);
    } finally {
      setChangingPw(false);
    }
  };

  const handleLogoutAll = async () => {
    setLoggingOutAll(true);
    try {
      await logoutAll();
      setLogoutAllModalOpen(false);
      navigate('/login', { replace: true });
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setLoggingOutAll(false);
    }
  };

  const handleImeiLookup = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = imeiInput.replace(/[\s-]/g, '');
    if (!/^\d{15}$/.test(cleaned)) {
      setImeiError('IMEI phải gồm đúng 15 chữ số.');
      setImeiResult(null);
      return;
    }
    setImeiSearching(true);
    setImeiError('');
    setImeiResult(null);
    try {
      const res = await api.get('/auth/imeis/lookup', { params: { imei: cleaned } });
      setImeiResult(res.data?.data ?? null);
    } catch (err) {
      setImeiError(parseApiError(err).message);
    } finally {
      setImeiSearching(false);
    }
  };

  if (loading) {
    return (
      <div className="sk-gutter-box py-10">
        <PageSkeleton variant="table" />
      </div>
    );
  }

  if (unauthenticated || !profile) {
    return (
      <div className="sk-gutter-box py-14">
        <div className="mx-auto max-w-lg rounded-[28px] bg-white p-8 text-center shadow-[2px_4px_12px_rgba(0,0,0,0.08)] space-y-4">
          <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-[#e8f2fc] text-[#0071e3]">
            <Lock className="size-7" aria-hidden="true" />
          </span>
          <h1 className="text-2xl font-semibold text-[#1d1d1f]">Đăng nhập để quản lý tài khoản</h1>
          <p className="text-sm text-[#6e6e73]">
            Theo dõi đơn hàng, mục yêu thích đã lưu, sổ địa chỉ giao hàng, tra cứu bảo hành IMEI và bảo mật tài khoản của riêng bạn.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Link to="/login" className="sk-btn sk-btn-primary">
              Đăng nhập ngay
            </Link>
            <Link to="/signup" className="sk-btn sk-btn-secondary">
              Tạo tài khoản
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="sk-gutter-box py-12">
        <ErrorState
          title="Không thể tải trung tâm tài khoản"
          message={error}
          onRetry={() => void loadAll()}
        />
      </div>
    );
  }

  const u = profile.user;
  const initials = u.name
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

  const NAV_TABS: Array<{ id: AccountTab; label: string; icon: typeof UserIcon; badge?: number }> = [
    { id: 'overview', label: 'Tổng quan', icon: UserIcon },
    { id: 'orders', label: 'Đơn hàng của tôi', icon: ShoppingBag, badge: orders.length },
    { id: 'saved', label: 'Mục đã lưu', icon: Heart, badge: savedProducts.length },
    { id: 'warranties', label: 'Bảo hành & IMEI', icon: ShieldCheck, badge: warranties.length },
    { id: 'profile', label: 'Hồ sơ & Sổ địa chỉ', icon: MapPin, badge: addresses.length },
    { id: 'security', label: 'Bảo mật & Phiên', icon: KeyRound },
  ];

  return (
    <div className="sk-gutter-box py-8 pb-20 space-y-6">
      {/* Top Member Banner */}
      <section className="rounded-[28px] bg-white p-6 sm:p-8 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <div className="flex size-16 shrink-0 items-center justify-center rounded-full bg-[#1d1d1f] text-xl font-semibold text-white">
            {initials}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight text-[#1d1d1f] m-0">
                Xin chào, {u.name}
              </h1>
              <StatusBadge tone={isStaff ? 'info' : 'neutral'} label={ROLE_LABELS[u.role] ?? u.role} />
            </div>
            <p className="mt-1 text-sm text-[#6e6e73]">
              {u.email}
              {u.createdAt ? ` · Thành viên từ ${formatDateVN(u.createdAt)}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isStaff && (
            <Link to="/dashboard" className="sk-btn sk-btn-primary">
              <LayoutDashboard className="size-4" aria-hidden="true" />
              Vào Dashboard Quản trị
            </Link>
          )}
          <button
            type="button"
            onClick={() => void loadAll()}
            className="sk-btn sk-btn-secondary-neutral"
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            Làm mới
          </button>
          <button
            type="button"
            onClick={async () => {
              await logout();
              navigate('/');
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#e30000]/30 bg-[#fdecec] px-4 text-sm font-medium text-[#c40000] hover:bg-[#fbd5d5] cursor-pointer"
          >
            <LogOut className="size-4" aria-hidden="true" />
            Đăng xuất
          </button>
        </div>
      </section>

      {/* Just Created Order Banner */}
      {navState.justCreatedOrderCode && (
        <div className="rounded-[24px] bg-[#e8f6ea] border border-[#008009]/25 p-5 flex items-start gap-3">
          <CheckCircle2 className="size-5 shrink-0 text-[#008009] mt-0.5" aria-hidden="true" />
          <div className="text-sm text-[#1d1d1f]">
            <p className="font-semibold">
              Đặt hàng thành công: <span className="font-mono">{navState.justCreatedOrderCode}</span>
            </p>
            {navState.reservationExpiresAt && (
              <p className="text-xs text-[#424245] mt-1">
                Thiết bị của bạn đã được giữ chỗ đến{' '}
                <strong>{formatDateTimeVN(navState.reservationExpiresAt)}</strong>.
              </p>
            )}
          </div>
        </div>
      )}

      {/* 2-Column Account Shell */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left Navigation Sidebar */}
        <aside className="lg:col-span-3 lg:sticky lg:top-16">
          <nav
            aria-label="Điều hướng tài khoản"
            className="rounded-[24px] bg-white p-2.5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] flex flex-row overflow-x-auto lg:flex-col gap-1"
          >
            {NAV_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex shrink-0 items-center justify-between gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium transition-colors border-0 cursor-pointer ${
                    isActive
                      ? 'bg-[#1d1d1f] text-white'
                      : 'bg-transparent text-[#424245] hover:bg-[#f5f5f7] hover:text-[#1d1d1f]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Icon className="size-4 shrink-0" aria-hidden="true" />
                    <span className="whitespace-nowrap">{tab.label}</span>
                  </span>
                  {typeof tab.badge === 'number' && tab.badge > 0 && (
                    <span
                      className={`inline-flex min-w-[20px] h-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold ${
                        isActive ? 'bg-white/20 text-white' : 'bg-[#f5f5f7] text-[#1d1d1f]'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Active Section */}
        <section className="lg:col-span-9 space-y-6">
          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <button
                  type="button"
                  onClick={() => setActiveTab('orders')}
                  className="rounded-[24px] bg-white p-5 text-left shadow-[2px_4px_12px_rgba(0,0,0,0.06)] hover:shadow-md transition-shadow border-0 cursor-pointer"
                >
                  <p className="text-xs font-medium text-[#6e6e73]">Tổng đơn hàng</p>
                  <p className="mt-2 text-2xl font-semibold text-[#1d1d1f]">
                    {profile.stats.totalOrders}
                  </p>
                  <p className="mt-1 text-xs text-[#0071e3]">
                    {profile.stats.activeOrders} đang xử lý
                  </p>
                </button>
                <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
                  <p className="text-xs font-medium text-[#6e6e73]">Tổng chi tiêu</p>
                  <p className="mt-2 text-xl sm:text-2xl font-semibold text-[#1d1d1f] truncate">
                    {formatVnd(profile.stats.totalSpent)}
                  </p>
                  <p className="mt-1 text-xs text-[#008009]">
                    {profile.stats.completedOrders} đơn hoàn tất
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('saved')}
                  className="rounded-[24px] bg-white p-5 text-left shadow-[2px_4px_12px_rgba(0,0,0,0.06)] hover:shadow-md transition-shadow border-0 cursor-pointer"
                >
                  <p className="text-xs font-medium text-[#6e6e73]">Mục đã lưu</p>
                  <p className="mt-2 text-2xl font-semibold text-[#1d1d1f]">
                    {savedProducts.length}
                  </p>
                  <p className="mt-1 text-xs text-[#6e6e73]">Xem danh sách →</p>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('warranties')}
                  className="rounded-[24px] bg-white p-5 text-left shadow-[2px_4px_12px_rgba(0,0,0,0.06)] hover:shadow-md transition-shadow border-0 cursor-pointer"
                >
                  <p className="text-xs font-medium text-[#6e6e73]">Phiếu bảo hành</p>
                  <p className="mt-2 text-2xl font-semibold text-[#1d1d1f]">
                    {warranties.length}
                  </p>
                  <p className="mt-1 text-xs text-[#0066cc]">Tra cứu IMEI →</p>
                </button>
              </div>

              {/* Recent Orders Preview */}
              <div className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-semibold text-[#1d1d1f] m-0">Đơn hàng gần đây</h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('orders')}
                    className="text-sm font-medium text-[#0066cc] hover:underline bg-transparent border-0 cursor-pointer"
                  >
                    Xem tất cả →
                  </button>
                </div>

                {orders.length === 0 ? (
                  <EmptyState
                    icon={<ShoppingBag className="size-6" aria-hidden="true" />}
                    title="Chưa có đơn hàng nào"
                    description="Khám phá danh mục smartphone, máy thu cũ kiểm định và phụ kiện chính hãng."
                    action={
                      <Link to="/products" className="sk-btn sk-btn-primary">
                        Mua sắm ngay
                      </Link>
                    }
                  />
                ) : (
                  <div className="divide-y divide-[#e8e8ed]">
                    {orders.slice(0, 3).map((ord) => (
                      <div
                        key={ord._id}
                        className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-sm font-semibold text-[#1d1d1f]">
                              {ord.code}
                            </span>
                            <StatusBadge status={ord.status} domain="order" />
                          </div>
                          <p className="mt-0.5 text-xs text-[#6e6e73]">
                            {ord.items.map((i) => `${i.productName} ×${i.quantity}`).join(', ')} ·{' '}
                            {formatDateTimeVN(ord.createdAt)}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-semibold text-[#1d1d1f]">
                            {formatVnd(ord.total)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Default Address & Quick Actions */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-[24px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-semibold text-[#1d1d1f] m-0">Địa chỉ mặc định</h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('profile')}
                      className="text-xs font-semibold text-[#0066cc] hover:underline bg-transparent border-0 cursor-pointer"
                    >
                      Quản lý sổ địa chỉ
                    </button>
                  </div>
                  {addresses.length === 0 ? (
                    <p className="text-sm text-[#6e6e73]">
                      Bạn chưa lưu địa chỉ giao hàng. Thêm địa chỉ để thanh toán nhanh hơn chỉ với 1 chạm.
                    </p>
                  ) : (
                    (() => {
                      const def = addresses.find((a) => a.isDefault) ?? addresses[0];
                      return (
                        <div className="rounded-2xl bg-[#f5f5f7] p-4 text-sm">
                          <p className="font-semibold text-[#1d1d1f]">
                            {def.label} · {def.recipient}
                          </p>
                          <p className="text-xs text-[#424245] mt-1">{def.phone}</p>
                          <p className="text-xs text-[#6e6e73] mt-0.5">{def.address}</p>
                        </div>
                      );
                    })()
                  )}
                </div>

                <div className="rounded-[24px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-3">
                  <h3 className="text-base font-semibold text-[#1d1d1f] m-0">
                    Tra cứu nhanh bảo hành IMEI
                  </h3>
                  <p className="text-xs text-[#6e6e73]">
                    Kiểm tra thời hạn bảo hành điện tử theo snapshot đơn hàng cho thiết bị bạn đã mua.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('warranties')}
                    className="sk-btn sk-btn-secondary w-full"
                  >
                    <ScanLine className="size-4" aria-hidden="true" />
                    Mở công cụ tra cứu IMEI
                  </button>
                </div>
              </div>
            </>
          )}

          {/* TAB 2: ORDERS */}
          {activeTab === 'orders' && (
            <div className="space-y-4">
              <div className="rounded-[24px] bg-white p-4 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { key: 'all', label: 'Tất cả' },
                    { key: 'active', label: 'Đang xử lý' },
                    { key: 'completed', label: 'Hoàn tất' },
                    { key: 'cancelled', label: 'Đã hủy' },
                  ].map((chip) => (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={() => {
                        setOrderStatusFilter(chip.key);
                        setOrdersPage(1);
                      }}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-semibold border-0 cursor-pointer transition-colors ${
                        orderStatusFilter === chip.key
                          ? 'bg-[#1d1d1f] text-white'
                          : 'bg-[#f5f5f7] text-[#424245] hover:bg-[#e8e8ed]'
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
                <div className="relative sm:w-64">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#86868b]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={orderQuery}
                    onChange={(e) => {
                      setOrderQuery(e.target.value);
                      setOrdersPage(1);
                    }}
                    placeholder="Tìm mã đơn, sản phẩm, SKU..."
                    className="h-10 w-full rounded-full border border-[#d2d2d7] bg-[#fafafc] pl-9 pr-3 text-xs text-[#1d1d1f]"
                  />
                </div>
              </div>

              {filteredOrders.length === 0 ? (
                <EmptyState
                  icon={<ShoppingBag className="size-6" aria-hidden="true" />}
                  title="Không có đơn hàng phù hợp"
                  description="Thử bỏ bộ lọc tìm kiếm hoặc đặt mua sản phẩm tại cửa hàng."
                  action={
                    <Link to="/products" className="sk-btn sk-btn-primary">
                      Khám phá cửa hàng
                    </Link>
                  }
                />
              ) : (
                <div className="space-y-4">
                  {filteredOrders
                    .slice(
                      (Math.min(ordersPage, Math.max(1, Math.ceil(filteredOrders.length / ordersPageSize))) - 1) *
                        ordersPageSize,
                      Math.min(ordersPage, Math.max(1, Math.ceil(filteredOrders.length / ordersPageSize))) *
                        ordersPageSize,
                    )
                    .map((ord) => {
                    const countdown = tick >= 0 ? countdownLabel(ord.reservationExpiresAt) : '—';
                    const stepIdx = getOrderStepIndex(ord.status);
                    return (
                      <article
                        key={ord._id}
                        className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#e8e8ed] pb-4">
                          <div>
                            <div className="flex flex-wrap items-center gap-2.5">
                              <span className="font-mono text-lg font-semibold text-[#1d1d1f]">
                                {ord.code}
                              </span>
                              <StatusBadge status={ord.status} domain="order" />
                            </div>
                            <p className="mt-1 text-xs text-[#6e6e73]">
                              Đặt lúc {formatDateTimeVN(ord.createdAt)} · Phương thức:{' '}
                              <strong className="text-[#1d1d1f]">
                                {ord.paymentMethod.toUpperCase()}
                              </strong>
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-lg font-semibold text-[#1d1d1f]">
                              {formatVnd(ord.total)}
                            </p>
                            <p className="text-xs text-[#008009]">
                              Đã thanh toán: {formatVnd(ord.financial?.capturedAmount ?? '0')}
                            </p>
                          </div>
                        </div>

                        {/* Visual Progress Stepper */}
                        {stepIdx >= 0 && (
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            {ORDER_STEPS.map((label, idx) => {
                              const done = idx <= stepIdx;
                              return (
                                <div
                                  key={label}
                                  className={`rounded-xl px-3 py-2 text-xs font-medium ${
                                    done
                                      ? 'bg-[#e8f2fc] text-[#0066cc]'
                                      : 'bg-[#f5f5f7] text-[#86868b]'
                                  }`}
                                >
                                  <span className="font-semibold">{idx + 1}.</span> {label}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {ord.status === 'pending_payment' && ord.reservationExpiresAt && (
                          <div className="rounded-2xl bg-[#fff4eb] px-4 py-3 text-xs text-[#b64400] flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Clock className="size-4 shrink-0" aria-hidden="true" />
                              <span>
                                <strong>Đang giữ máy cho đơn hàng:</strong> {countdown} (Hạn:{' '}
                                {formatDateTimeVN(ord.reservationExpiresAt)})
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setCancelTarget(ord)}
                              className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-[#e30000] border border-[#e30000]/30 cursor-pointer"
                            >
                              <XCircle className="size-3.5" aria-hidden="true" />
                              Hủy đơn này
                            </button>
                          </div>
                        )}

                        <ul className="divide-y divide-[#e8e8ed] text-sm m-0 p-0 list-none">
                          {ord.items.map((item, idx) => (
                            <li
                              key={`${item.sku}-${idx}`}
                              className="py-3 flex flex-wrap items-center justify-between gap-3"
                            >
                              <div>
                                <Link
                                  to={`/products/${item.productId}`}
                                  className="font-semibold text-[#1d1d1f] no-underline hover:text-[#0066cc]"
                                >
                                  {item.productName}
                                </Link>
                                <p className="text-xs text-[#6e6e73]">
                                  SKU: <span className="font-mono">{item.sku}</span> · SL:{' '}
                                  {item.quantity} · Bảo hành: {item.warrantyMonths} tháng
                                </p>
                              </div>
                              <div className="text-right">
                                <p className="font-semibold text-[#1d1d1f]">
                                  {formatVnd(item.finalPrice)}
                                </p>
                                {item.discount !== '0' && (
                                  <p className="text-xs text-[#b64400]">
                                    Giảm {formatVnd(item.discount)}
                                  </p>
                                )}
                              </div>
                            </li>
                          ))}
                        </ul>

                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e8e8ed] pt-3">
                          {ord.shippingAddress ? (
                            <p className="text-xs text-[#6e6e73] m-0">
                              Giao đến:{' '}
                              <strong className="text-[#1d1d1f]">
                                {ord.shippingAddress.recipient}
                              </strong>{' '}
                              ({ord.shippingAddress.phone}) — {ord.shippingAddress.address}
                            </p>
                          ) : (
                            <span className="text-xs text-[#6e6e73]">Mua trực tiếp tại quầy POS</span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleReorder(ord)}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#f5f5f7] px-3.5 py-1.5 text-xs font-semibold text-[#1d1d1f] hover:bg-[#e8e8ed] border-0 cursor-pointer"
                          >
                            <RotateCcw className="size-3.5" aria-hidden="true" />
                            Mua lại
                          </button>
                        </div>
                      </article>
                    );
                  })}
                  <div className="overflow-hidden rounded-[22px] bg-white shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
                    <PaginationBar
                      page={Math.min(ordersPage, Math.max(1, Math.ceil(filteredOrders.length / ordersPageSize)))}
                      pageSize={ordersPageSize}
                      total={filteredOrders.length}
                      unitLabel="đơn hàng"
                      className="border-t-0 bg-white"
                      onPageChange={setOrdersPage}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: SAVED / WISHLIST */}
          {activeTab === 'saved' && (
            <div className="space-y-4">
              <div className="rounded-[24px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
                <h2 className="text-xl font-semibold text-[#1d1d1f] m-0">
                  Mục đã lưu ({savedProducts.length})
                </h2>
                <p className="mt-1 text-sm text-[#6e6e73]">
                  Danh sách sản phẩm yêu thích được đồng bộ trực tiếp vào tài khoản của bạn trên MongoDB.
                </p>
              </div>

              {savedProducts.length === 0 ? (
                <EmptyState
                  icon={<Heart className="size-6" aria-hidden="true" />}
                  title="Bạn chưa lưu sản phẩm nào"
                  description="Nhấn biểu tượng trái tim trên bất kỳ thẻ sản phẩm hoặc trang chi tiết nào để lưu lại xem sau."
                  action={
                    <Link to="/products" className="sk-btn sk-btn-primary">
                      Khám phá sản phẩm
                    </Link>
                  }
                />
              ) : (
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
                  {savedProducts.map((prod) => (
                    <ProductCard key={prod._id} product={prod} layout="grid" />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: WARRANTIES & SELF IMEI LOOKUP */}
          {activeTab === 'warranties' && (
            <div className="space-y-6">
              {/* Self IMEI Lookup Tool */}
              <div className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4">
                <div>
                  <h2 className="text-lg font-semibold text-[#1d1d1f] m-0">
                    Tra cứu bảo hành thiết bị bằng IMEI
                  </h2>
                  <p className="mt-1 text-xs text-[#6e6e73]">
                    Nhập mã IMEI 15 chữ số của thiết bị bạn đã mua tại AxistPhoneStore để kiểm tra hạn bảo hành điện tử.
                  </p>
                </div>

                <form onSubmit={handleImeiLookup} className="flex flex-col gap-2.5 sm:flex-row">
                  <input
                    type="text"
                    value={imeiInput}
                    onChange={(e) => setImeiInput(e.target.value)}
                    placeholder="Nhập 15 chữ số IMEI (vd: 350000000000001)"
                    className="h-11 flex-1 rounded-xl border border-[#d2d2d7] bg-[#fafafc] px-4 font-mono text-sm text-[#1d1d1f]"
                  />
                  <button
                    type="submit"
                    disabled={imeiSearching}
                    className="sk-btn sk-btn-primary shrink-0"
                  >
                    <ScanLine className="size-4" aria-hidden="true" />
                    {imeiSearching ? 'Đang tra cứu…' : 'Kiểm tra IMEI'}
                  </button>
                </form>

                {imeiError && (
                  <p role="alert" className="rounded-xl bg-[#fdecec] px-4 py-2.5 text-xs font-medium text-[#c40000]">
                    {imeiError}
                  </p>
                )}

                {imeiResult && (
                  <div className="rounded-2xl border border-[#0071e3]/20 bg-[#f5f9ff] p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-base font-semibold text-[#1d1d1f]">
                          {imeiResult.productName}
                        </p>
                        <p className="text-xs text-[#6e6e73] font-mono">
                          IMEI: {imeiResult.imei} · SKU: {imeiResult.sku}
                        </p>
                      </div>
                      <StatusBadge
                        tone={imeiResult.inWarranty ? 'success' : 'warning'}
                        label={imeiResult.inWarranty ? 'Còn hạn bảo hành' : 'Hết hạn bảo hành'}
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs">
                      <div className="rounded-xl bg-white p-3">
                        <span className="text-[#6e6e73]">Mã đơn mua</span>
                        <p className="font-mono font-semibold text-[#1d1d1f] mt-0.5">
                          {imeiResult.orderCode ?? '—'}
                        </p>
                      </div>
                      <div className="rounded-xl bg-white p-3">
                        <span className="text-[#6e6e73]">Ngày kích hoạt</span>
                        <p className="font-semibold text-[#1d1d1f] mt-0.5">
                          {formatDateVN(imeiResult.soldAt)}
                        </p>
                      </div>
                      <div className="rounded-xl bg-white p-3">
                        <span className="text-[#6e6e73]">Hạn bảo hành</span>
                        <p className="font-semibold text-[#1d1d1f] mt-0.5">
                          {formatDateVN(imeiResult.warrantyExpiresAt)}
                          {imeiResult.warrantyMonths ? ` (${imeiResult.warrantyMonths} tháng)` : ''}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Warranty Tickets List */}
              {warranties.length === 0 ? (
                <EmptyState
                  icon={<ShieldCheck className="size-6" aria-hidden="true" />}
                  title="Chưa có phiếu bảo hành nào"
                  description="Các phiếu tiếp nhận bảo hành gắn với tài khoản của bạn sẽ hiển thị chi tiết tiến độ tại đây."
                />
              ) : (
                <div className="space-y-4">
                  {warranties.map((w) => (
                    <article
                      key={w._id}
                      className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-base font-semibold text-[#1d1d1f]">
                            {w.code}
                          </span>
                          <StatusBadge status={w.status} domain="warranty" />
                          <StatusBadge
                            tone={w.inWarranty ? 'success' : 'warning'}
                            label={w.inWarranty ? 'Trong hạn bảo hành' : 'Dịch vụ ngoài hạn'}
                          />
                        </div>
                        <span className="text-xs text-[#6e6e73]">
                          Tiếp nhận: {formatDateTimeVN(w.createdAt)}
                        </span>
                      </div>
                      <p className="text-sm font-medium text-[#1d1d1f]">
                        {w.productName || w.sku} — IMEI:{' '}
                        <span className="font-mono">{w.imei || '—'}</span>
                      </p>
                      <p className="text-xs text-[#424245]">
                        Tình trạng tiếp nhận: {w.issueDescription}
                      </p>
                      {w.diagnosis && (
                        <p className="text-xs text-[#0066cc]">Chẩn đoán kỹ thuật: {w.diagnosis}</p>
                      )}
                      <div className="flex flex-wrap gap-4 text-xs text-[#6e6e73] pt-1">
                        <span>Hạn BH: {formatDateVN(w.warrantyExpiresAt)}</span>
                        <span>Phí dự kiến: {formatVnd(w.estimatedFee ?? '0')}</span>
                        {w.approvedFee && <span>Phí đã duyệt: {formatVnd(w.approvedFee)}</span>}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 5: PROFILE & ADDRESS BOOK */}
          {activeTab === 'profile' && (
            <div className="space-y-6">
              <form
                onSubmit={handleSaveProfile}
                className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4"
              >
                <h2 className="text-lg font-semibold text-[#1d1d1f] m-0">Thông tin cá nhân</h2>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="prof-name"
                      className="mb-1.5 block text-xs font-semibold text-[#424245]"
                    >
                      Họ và tên
                    </label>
                    <input
                      id="prof-name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-[#fafafc] px-3.5 text-sm text-[#1d1d1f]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="prof-phone"
                      className="mb-1.5 block text-xs font-semibold text-[#424245]"
                    >
                      Số điện thoại liên hệ
                    </label>
                    <input
                      id="prof-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="0909123456"
                      className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-[#fafafc] px-3.5 text-sm text-[#1d1d1f]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1.5 block text-xs font-semibold text-[#424245]">
                      Email đăng nhập (không thể tự đổi)
                    </label>
                    <input
                      type="email"
                      value={u.email}
                      disabled
                      className="h-11 w-full rounded-xl border border-[#e8e8ed] bg-[#f5f5f7] px-3.5 text-sm text-[#6e6e73]"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="sk-btn sk-btn-primary"
                  >
                    {savingProfile ? 'Đang lưu…' : 'Lưu thông tin cá nhân'}
                  </button>
                </div>
              </form>

              {/* Address Book (up to 5 addresses) */}
              <div className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-semibold text-[#1d1d1f] m-0">
                      Sổ địa chỉ giao hàng ({addresses.length}/5)
                    </h2>
                    <p className="mt-0.5 text-xs text-[#6e6e73]">
                      Địa chỉ mặc định sẽ được điền sẵn tự động khi bạn đặt hàng trực tuyến.
                    </p>
                  </div>
                  {addresses.length < 5 && (
                    <button
                      type="button"
                      onClick={() => setAddingAddress((prev) => !prev)}
                      className="sk-btn sk-btn-secondary"
                    >
                      <Plus className="size-4" aria-hidden="true" />
                      {addingAddress ? 'Đóng biểu mẫu' : 'Thêm địa chỉ mới'}
                    </button>
                  )}
                </div>

                {addingAddress && (
                  <form
                    onSubmit={handleAddAddress}
                    className="rounded-2xl border border-[#0071e3]/25 bg-[#f5f9ff] p-4 space-y-3"
                  >
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <input
                        type="text"
                        value={newAddrLabel}
                        onChange={(e) => setNewAddrLabel(e.target.value)}
                        placeholder="Nhãn (Nhà riêng, Văn phòng)"
                        className="h-11 rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                      />
                      <input
                        type="text"
                        required
                        value={newAddrRecipient}
                        onChange={(e) => setNewAddrRecipient(e.target.value)}
                        placeholder="Tên người nhận *"
                        className="h-11 rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                      />
                      <input
                        type="tel"
                        required
                        value={newAddrPhone}
                        onChange={(e) => setNewAddrPhone(e.target.value)}
                        placeholder="Số điện thoại *"
                        className="h-11 rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                      />
                    </div>
                    <input
                      type="text"
                      required
                      value={newAddrDetail}
                      onChange={(e) => setNewAddrDetail(e.target.value)}
                      placeholder="Địa chỉ đầy đủ (Số nhà, đường, phường/xã, quận/huyện, tỉnh/TP) *"
                      className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1d1d1f] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newAddrDefault}
                          onChange={(e) => setNewAddrDefault(e.target.checked)}
                          className="size-4 accent-[#0071e3]"
                        />
                        Đặt làm địa chỉ giao hàng mặc định
                      </label>
                      <button
                        type="submit"
                        disabled={savingProfile}
                        className="sk-btn sk-btn-primary"
                      >
                        Lưu địa chỉ
                      </button>
                    </div>
                  </form>
                )}

                {addresses.length === 0 ? (
                  <p className="text-sm text-[#6e6e73]">Chưa có địa chỉ giao hàng nào được lưu.</p>
                ) : (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {addresses.map((addr, idx) => (
                      <div
                        key={`${addr.label}-${idx}`}
                        className={`rounded-2xl border p-4 space-y-2 ${
                          addr.isDefault
                            ? 'border-[#0071e3] bg-[#f5f9ff]/60'
                            : 'border-[#e8e8ed] bg-[#fafafc]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-[#1d1d1f]">
                              {addr.label}
                            </span>
                            {addr.isDefault && (
                              <span className="rounded-full bg-[#e8f2fc] px-2.5 py-0.5 text-[11px] font-semibold text-[#0066cc]">
                                Mặc định
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            {!addr.isDefault && (
                              <button
                                type="button"
                                disabled={savingProfile}
                                onClick={() => void handleSetDefaultAddress(idx)}
                                title="Đặt làm mặc định"
                                className="inline-flex size-8 items-center justify-center rounded-lg bg-white text-[#6e6e73] hover:text-[#0071e3] border border-[#e8e8ed] cursor-pointer"
                              >
                                <Star className="size-3.5" aria-hidden="true" />
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={savingProfile}
                              onClick={() => void handleDeleteAddress(idx)}
                              title="Xóa địa chỉ"
                              className="inline-flex size-8 items-center justify-center rounded-lg bg-white text-[#e30000] hover:bg-[#fdecec] border border-[#e8e8ed] cursor-pointer"
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                        <p className="text-xs font-medium text-[#1d1d1f]">
                          {addr.recipient} · {addr.phone}
                        </p>
                        <p className="text-xs text-[#6e6e73]">{addr.address}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 6: SECURITY & SESSION CONTROL */}
          {activeTab === 'security' && (
            <div className="space-y-6">
              <form
                onSubmit={handleChangePassword}
                className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4"
              >
                <div>
                  <h2 className="text-lg font-semibold text-[#1d1d1f] m-0">Đổi mật khẩu</h2>
                  <p className="mt-1 text-xs text-[#6e6e73]">
                    Sau khi đổi mật khẩu, hệ thống sẽ tăng <code className="font-mono">sessionVersion</code> để thu hồi tự động mọi phiên đăng nhập trên thiết bị khác.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="pw-current"
                      className="mb-1.5 block text-xs font-semibold text-[#424245]"
                    >
                      Mật khẩu hiện tại
                    </label>
                    <input
                      id="pw-current"
                      type="password"
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      className={`h-11 w-full rounded-xl border bg-[#fafafc] px-3.5 text-sm ${
                        pwErrors.currentPassword ? 'border-[#e30000]' : 'border-[#d2d2d7]'
                      }`}
                    />
                    {pwErrors.currentPassword && (
                      <p className="mt-1 text-xs text-[#e30000]">{pwErrors.currentPassword}</p>
                    )}
                  </div>
                  <div>
                    <label
                      htmlFor="pw-new"
                      className="mb-1.5 block text-xs font-semibold text-[#424245]"
                    >
                      Mật khẩu mới (tối thiểu 8 ký tự)
                    </label>
                    <input
                      id="pw-new"
                      type="password"
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className={`h-11 w-full rounded-xl border bg-[#fafafc] px-3.5 text-sm ${
                        pwErrors.newPassword ? 'border-[#e30000]' : 'border-[#d2d2d7]'
                      }`}
                    />
                    {pwErrors.newPassword && (
                      <p className="mt-1 text-xs text-[#e30000]">{pwErrors.newPassword}</p>
                    )}
                  </div>
                  <div>
                    <label
                      htmlFor="pw-confirm"
                      className="mb-1.5 block text-xs font-semibold text-[#424245]"
                    >
                      Xác nhận mật khẩu mới
                    </label>
                    <input
                      id="pw-confirm"
                      type="password"
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className={`h-11 w-full rounded-xl border bg-[#fafafc] px-3.5 text-sm ${
                        pwErrors.confirmPassword ? 'border-[#e30000]' : 'border-[#d2d2d7]'
                      }`}
                    />
                    {pwErrors.confirmPassword && (
                      <p className="mt-1 text-xs text-[#e30000]">{pwErrors.confirmPassword}</p>
                    )}
                  </div>
                </div>

                <div className="flex justify-end">
                  <button type="submit" disabled={changingPw} className="sk-btn sk-btn-primary">
                    {changingPw ? 'Đang cập nhật…' : 'Cập nhật mật khẩu'}
                  </button>
                </div>
              </form>

              <div className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-semibold text-[#1d1d1f] m-0">
                      Quản lý phiên & Phân quyền
                    </h2>
                    <p className="mt-1 text-xs text-[#6e6e73]">
                      Phiên bản bảo mật hiện tại:{' '}
                      <strong className="font-mono text-[#1d1d1f]">v{u.sessionVersion}</strong> · Vai trò:{' '}
                      <strong className="text-[#1d1d1f]">
                        {u.roles.map((r) => ROLE_LABELS[r] ?? r).join(', ')}
                      </strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLogoutAllModalOpen(true)}
                    className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#e30000]/30 bg-[#fdecec] px-4 text-xs font-semibold text-[#c40000] hover:bg-[#fbd5d5] cursor-pointer"
                  >
                    <Package className="size-3.5 hidden" aria-hidden="true" />
                    <LogOut className="size-3.5" aria-hidden="true" />
                    Đăng xuất khỏi tất cả thiết bị
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Cancel Order Confirm Modal */}
      <ConfirmActionModal
        open={Boolean(cancelTarget)}
        title="Xác nhận hủy đơn hàng"
        description={`Bạn có chắc muốn hủy đơn ${cancelTarget?.code}? Thiết bị đang giữ chỗ sẽ được trả về kho cửa hàng.`}
        affectedCount={cancelTarget?.items.reduce((s, i) => s + i.quantity, 0)}
        affectedUnit="sản phẩm"
        affectedAmountVnd={cancelTarget?.total}
        confirmLabel="Hủy đơn hàng"
        destructive
        pending={cancelling}
        onConfirm={() => void handleCancelOrder()}
        onClose={() => setCancelTarget(null)}
      />

      {/* Logout All Devices Confirm Modal */}
      <ConfirmActionModal
        open={logoutAllModalOpen}
        title="Đăng xuất khỏi tất cả thiết bị?"
        description="Hệ thống sẽ tăng sessionVersion để vô hiệu hóa ngay lập tức tất cả cookie/token đang hoạt động trên mọi trình duyệt."
        confirmLabel="Thu hồi tất cả phiên"
        destructive
        pending={loggingOutAll}
        onConfirm={() => void handleLogoutAll()}
        onClose={() => setLogoutAllModalOpen(false)}
      />
    </div>
  );
}

export default AccountCenterPage;
