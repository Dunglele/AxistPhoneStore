import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  LogOut,
  Save,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, parseApiError } from '../../api/client';
import type { UserDTO } from '../../contracts/types';
import {
  getUserRoles,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  type Permission,
} from '../../contracts/permissions';
import { useAuth } from '../../features/auth/AuthContext';
import { ConfirmActionModal } from '../../components/store/FeedbackStates';

const PERMISSION_LABELS: Record<Permission, string> = {
  'dashboard:view': 'Truy cập bảng điều khiển',
  'categories:read': 'Xem danh mục động',
  'categories:write': 'Tạo/sửa danh mục động',
  'products:write': 'Quản lý sản phẩm & SKU',
  'inventory:read': 'Xem tồn kho & IMEI',
  'inventory:write': 'Điều chỉnh / quản trị kho',
  'purchasing:create': 'Lập đơn mua hàng (PO)',
  'purchasing:approve': 'Phê duyệt đơn mua hàng',
  'receipts:post': 'Ghi sổ phiếu nhập kho IMEI',
  'pos:sell': 'Bán hàng tại quầy POS',
  'orders:read': 'Tra cứu đơn hàng',
  'orders:cancel': 'Hủy đơn hàng chưa giao',
  'payments:capture': 'Thu tiền & đối soát COD',
  'payments:refund': 'Thực hiện hoàn tiền',
  'customers:read': 'Tra cứu khách hàng',
  'customers:write': 'Tạo/sửa hồ sơ khách hàng',
  'warranties:manage': 'Quản lý bảo hành & kiểm định',
  'tradeins:inspect': 'Kiểm định & báo giá thu cũ',
  'tradeins:approve': 'Phê duyệt thu cũ / tái bán',
  'tradeins:purchase': 'Chi tiền mua lại thu cũ',
  'returns:create': 'Tạo & kiểm định phiếu đổi trả',
  'returns:approve': 'Phê duyệt đổi trả hoàn tiền',
  'shipments:manage': 'Xuất kho & quản lý vận đơn',
  'stockcounts:create': 'Lập & nộp phiếu kiểm kê',
  'stockcounts:approve': 'Duyệt & chốt điều chỉnh kiểm kê',
  'shifts:manage': 'Mở ca & chốt ca thu ngân',
  'shifts:approve': 'Phê duyệt chốt ca & chênh lệch',
  'promotions:manage': 'Quản lý mã khuyến mãi & quota',
  'reports:read': 'Xem báo cáo doanh số & dòng tiền',
  'reports:cost': 'Xem giá vốn, lãi gộp & kiểm toán',
  'users:manage': 'Quản lý người dùng & RBAC',
};

export function Settings() {
  const navigate = useNavigate();
  const { user: outletUser } = useOutletContext<{ user: UserDTO }>();
  const { user: authUser, setUserFromAuth, logoutAll } = useAuth();
  const user = authUser ?? outletUser;

  // Profile form
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .get('/auth/profile')
      .then(({ data }) => {
        if (!active) return;
        const phoneVal = data?.data?.customer?.phoneNormalized;
        if (typeof phoneVal === 'string') setPhone(phoneVal);
      })
      .catch(() => {
        // Optional customer phone link
      });
    return () => {
      active = false;
    };
  }, []);

  // Password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');

  // Logout all modal
  const [logoutAllOpen, setLogoutAllOpen] = useState(false);
  const [revoking, setRevoking] = useState(false);

  const userRoles = useMemo(() => getUserRoles(user), [user]);

  const grantedPermissions = useMemo(() => {
    const permSet = new Set<Permission>();
    for (const r of userRoles) {
      for (const p of ROLE_PERMISSIONS[r] ?? []) {
        permSet.add(p);
      }
    }
    if (user.canViewCost) {
      permSet.add('reports:cost');
    }
    return Array.from(permSet);
  }, [userRoles, user.canViewCost]);

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      toast.error('Họ và tên phải có ít nhất 2 ký tự.');
      return;
    }

    setSavingProfile(true);
    try {
      const { data } = await api.patch('/auth/profile', {
        name: trimmedName,
        phone: phone.trim() || undefined,
      });
      if (data?.user) {
        setUserFromAuth(data.user as UserDTO);
      }
      toast.success('Đã cập nhật thông tin tài khoản nhân viên.');
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setPasswordError('');

    if (!currentPassword) {
      setPasswordError('Vui lòng nhập mật khẩu hiện tại.');
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError('Mật khẩu mới phải có tối thiểu 8 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Xác nhận mật khẩu mới chưa khớp.');
      return;
    }

    setSavingPassword(true);
    try {
      const { data } = await api.post('/auth/change-password', {
        currentPassword,
        newPassword,
      });
      if (data?.user) {
        setUserFromAuth(data.user as UserDTO);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Đổi mật khẩu thành công. Phiên cũ trên các thiết bị khác đã được thu hồi.');
    } catch (err) {
      const msg = parseApiError(err).message;
      setPasswordError(msg);
      toast.error(msg);
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleConfirmLogoutAll() {
    setRevoking(true);
    try {
      await logoutAll();
      setLogoutAllOpen(false);
      navigate('/login');
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setRevoking(false);
    }
  }

  return (
    <div className="px-4 lg:px-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#0071e3]">
            Tài khoản nội bộ · Bảo mật & Phân quyền
          </p>
          <h1 className="mt-1 text-[28px] font-semibold tracking-tight text-[#1d1d1f]">
            Cài đặt tài khoản nhân viên
          </h1>
          <p className="text-sm text-[#6e6e73]">
            Cập nhật thông tin cá nhân, kiểm tra ma trận quyền hạn RBAC được cấp và quản lý phiên đăng nhập.
          </p>
        </div>

        <Link to="/account" className="sk-btn sk-btn-secondary-neutral self-start sm:self-auto no-underline">
          <ExternalLink className="size-4" aria-hidden="true" />
          Mở Trung tâm thành viên (Storefront)
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left Column: Profile + Password */}
        <div className="space-y-6 xl:col-span-7">
          {/* Profile Card */}
          <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
            <div className="flex items-center gap-3 mb-5">
              <span className="flex size-10 items-center justify-center rounded-2xl bg-[#e8f2fc] text-[#0071e3]">
                <UserIcon className="size-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-lg font-semibold text-[#1d1d1f]">Thông tin hồ sơ</h2>
                <p className="text-xs text-[#6e6e73]">
                  Hiển thị trên chứng từ POS, phiếu kiểm kê, phiếu nhập kho và nhật ký kiểm toán.
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="staff-name" className="block text-xs font-semibold text-[#424245] mb-1.5">
                    Họ và tên *
                  </label>
                  <input
                    id="staff-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3.5 text-sm text-[#1d1d1f]"
                  />
                </div>
                <div>
                  <label htmlFor="staff-phone" className="block text-xs font-semibold text-[#424245] mb-1.5">
                    Số điện thoại liên hệ
                  </label>
                  <input
                    id="staff-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="09xx xxx xxx"
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3.5 text-sm text-[#1d1d1f]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="staff-email" className="block text-xs font-semibold text-[#424245] mb-1.5">
                    Email đăng nhập
                  </label>
                  <input
                    id="staff-email"
                    type="email"
                    value={user.email}
                    disabled
                    className="w-full min-h-[44px] rounded-xl border border-[#e8e8ed] bg-[#f5f5f7] px-3.5 text-sm text-[#6e6e73]"
                  />
                </div>
                <div>
                  <span className="block text-xs font-semibold text-[#424245] mb-1.5">
                    Vai trò đang đảm nhiệm
                  </span>
                  <div className="flex min-h-[44px] flex-wrap items-center gap-1.5 rounded-xl border border-[#e8e8ed] bg-[#f5f5f7] px-3">
                    {userRoles.map((r) => (
                      <span
                        key={r}
                        className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-[#1d1d1f] shadow-2xs"
                      >
                        {ROLE_LABELS[r] ?? r}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="pt-1">
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="sk-btn sk-btn-primary min-h-[44px]"
                >
                  <Save className="size-4" aria-hidden="true" />
                  {savingProfile ? 'Đang lưu...' : 'Lưu thông tin hồ sơ'}
                </button>
              </div>
            </form>
          </section>

          {/* Change Password Card */}
          <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
            <div className="flex items-center gap-3 mb-5">
              <span className="flex size-10 items-center justify-center rounded-2xl bg-[#fff4eb] text-[#b64400]">
                <KeyRound className="size-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-lg font-semibold text-[#1d1d1f]">Đổi mật khẩu</h2>
                <p className="text-xs text-[#6e6e73]">
                  Mật khẩu mới tối thiểu 8 ký tự. Sau khi đổi, hệ thống tự động tăng <code>sessionVersion</code>.
                </p>
              </div>
            </div>

            <form onSubmit={handleChangePassword} className="space-y-4">
              <div>
                <label htmlFor="staff-cur-pw" className="block text-xs font-semibold text-[#424245] mb-1.5">
                  Mật khẩu hiện tại *
                </label>
                <input
                  id="staff-cur-pw"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="staff-new-pw" className="block text-xs font-semibold text-[#424245] mb-1.5">
                    Mật khẩu mới *
                  </label>
                  <input
                    id="staff-new-pw"
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Ít nhất 8 ký tự"
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3.5 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="staff-cfm-pw" className="block text-xs font-semibold text-[#424245] mb-1.5">
                    Xác nhận mật khẩu mới *
                  </label>
                  <input
                    id="staff-cfm-pw"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3.5 text-sm"
                  />
                </div>
              </div>

              {passwordError && (
                <p className="text-xs font-medium text-[#e30000]" role="alert">
                  {passwordError}
                </p>
              )}

              <button
                type="submit"
                disabled={savingPassword}
                className="sk-btn sk-btn-secondary min-h-[44px]"
              >
                {savingPassword ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'}
              </button>
            </form>
          </section>
        </div>

        {/* Right Column: Permissions Matrix & Session Security */}
        <div className="space-y-6 xl:col-span-5">
          {/* RBAC Permissions Card */}
          <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
            <div className="flex items-center gap-3 mb-4">
              <span className="flex size-10 items-center justify-center rounded-2xl bg-[#e8f6ea] text-[#008009]">
                <ShieldCheck className="size-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-lg font-semibold text-[#1d1d1f]">
                  Ma trận quyền hạn ({grantedPermissions.length})
                </h2>
                <p className="text-xs text-[#6e6e73]">
                  Các chức năng được phép thực thi theo vai trò RBAC hiện tại.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-1">
              {grantedPermissions.map((perm) => (
                <div
                  key={perm}
                  className="flex items-center justify-between gap-2 rounded-2xl bg-[#f5f5f7] px-3.5 py-2.5 text-xs"
                >
                  <span className="inline-flex items-center gap-2 font-medium text-[#1d1d1f]">
                    <CheckCircle2 className="size-3.5 shrink-0 text-[#008009]" aria-hidden="true" />
                    {PERMISSION_LABELS[perm] ?? perm}
                  </span>
                  <code className="text-[11px] text-[#6e6e73]">{perm}</code>
                </div>
              ))}
            </div>
          </section>

          {/* Session Security Card */}
          <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4">
            <div>
              <h2 className="text-lg font-semibold text-[#1d1d1f]">Quản lý phiên đăng nhập</h2>
              <p className="mt-1 text-xs text-[#6e6e73] leading-relaxed">
                Nếu bạn đăng nhập trên máy tính quầy POS hoặc thiết bị dùng chung, hãy thu hồi toàn bộ phiên đang mở để bảo vệ tài khoản.
              </p>
            </div>

            <div className="flex items-center justify-between rounded-2xl bg-[#f5f5f7] px-4 py-3 text-xs">
              <span className="text-[#6e6e73]">Phiên bản phiên (sessionVersion)</span>
              <span className="font-mono font-semibold text-[#1d1d1f]">
                v{user.sessionVersion ?? 1}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setLogoutAllOpen(true)}
              className="sk-btn w-full min-h-[44px] justify-center rounded-full border border-[#e30000]/30 bg-[#fdecec] text-sm font-semibold text-[#c40000] hover:bg-[#fbd7d7]"
            >
              <LogOut className="size-4" aria-hidden="true" />
              Đăng xuất khỏi tất cả thiết bị
            </button>
          </section>
        </div>
      </div>

      <ConfirmActionModal
        open={logoutAllOpen}
        title="Đăng xuất khỏi tất cả thiết bị?"
        description="Hành động này sẽ tăng sessionVersion và lập tức vô hiệu hóa toàn bộ token đăng nhập hiện tại trên mọi trình duyệt."
        confirmLabel="Xác nhận thu hồi tất cả phiên"
        destructive
        pending={revoking}
        onClose={() => setLogoutAllOpen(false)}
        onConfirm={() => void handleConfirmLogoutAll()}
      />
    </div>
  );
}
