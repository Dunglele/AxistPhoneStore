import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { toast } from 'sonner';
import {
  Edit3,
  Lock,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  Users as UsersIcon,
  X,
} from 'lucide-react';
import { api, parseApiError } from '../../api/client';
import { ALL_ROLES, type UserDTO, type UserRole } from '../../contracts/types';
import {
  getUserRoles,
  hasPermission,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
} from '../../contracts/permissions';
import { formatDateTimeVN } from '../../contracts/format';
import { StatusBadge } from '../../components/store/StatusBadge';
import {
  ConfirmActionModal,
  EmptyState,
  ErrorState,
  PageSkeleton,
  PermissionDeniedState,
} from '../../components/store/FeedbackStates';
import { PaginationBar } from '../../components/store/PaginationBar';

export function UsersPage() {
  const { user: currentUser } = useOutletContext<{ user: UserDTO }>();
  const canManageUsers = hasPermission(currentUser, 'users:manage');

  const [users, setUsers] = useState<UserDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [activeFilter, setActiveFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<UserDTO | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [selectedRoles, setSelectedRoles] = useState<UserRole[]>(['sales']);
  const [canViewCost, setCanViewCost] = useState(false);
  const [active, setActive] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Quick lock/unlock confirmation
  const [lockTarget, setLockTarget] = useState<UserDTO | null>(null);
  const [locking, setLocking] = useState(false);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/users', { params: { limit: 100 } });
      setUsers(Array.isArray(data?.data) ? (data.data as UserDTO[]) : []);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (canManageUsers) {
      void fetchUsers();
    } else {
      setLoading(false);
    }
  }, [canManageUsers, fetchUsers]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) setModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen, saving]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      const roles = getUserRoles(u);
      if (roleFilter !== 'all' && !roles.includes(roleFilter)) return false;
      if (activeFilter === 'active' && !u.active) return false;
      if (activeFilter === 'inactive' && u.active) return false;
      if (!q) return true;
      return u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
    });
  }, [users, search, roleFilter, activeFilter]);

  const effectivePermissionsCount = useMemo(() => {
    const set = new Set<string>();
    for (const r of selectedRoles) {
      for (const p of ROLE_PERMISSIONS[r] ?? []) {
        set.add(p);
      }
    }
    if (canViewCost) set.add('reports:cost');
    return set.size;
  }, [selectedRoles, canViewCost]);

  function openCreate() {
    setEditing(null);
    setName('');
    setEmail('');
    setPassword('');
    setSelectedRoles(['sales']);
    setCanViewCost(false);
    setActive(true);
    setFieldErrors({});
    setBannerError(null);
    setModalOpen(true);
  }

  function openEdit(u: UserDTO) {
    setEditing(u);
    setName(u.name);
    setEmail(u.email);
    setPassword('');
    setSelectedRoles(getUserRoles(u));
    setCanViewCost(Boolean(u.canViewCost));
    setActive(u.active);
    setFieldErrors({});
    setBannerError(null);
    setModalOpen(true);
  }

  function toggleRole(role: UserRole) {
    const isSelf = editing?._id === currentUser._id;
    if (isSelf && role === 'admin' && selectedRoles.includes('admin')) {
      toast.error('Không thể tự gỡ vai trò Quản trị viên khỏi tài khoản đang đăng nhập.');
      return;
    }
    setSelectedRoles((prev) => {
      if (prev.includes(role)) {
        const next = prev.filter((r) => r !== role);
        return next.length > 0 ? next : prev;
      }
      return [...prev, role];
    });
  }

  async function handleSave() {
    setBannerError(null);
    const errs: Record<string, string> = {};
    if (!name.trim()) errs.name = 'Họ tên là bắt buộc.';
    if (!editing) {
      if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        errs.email = 'Email không hợp lệ.';
      }
      if (password.length < 8) {
        errs.password = 'Mật khẩu phải có ít nhất 8 ký tự.';
      }
    } else if (password.length > 0 && password.length < 8) {
      errs.password = 'Mật khẩu đặt lại phải có ít nhất 8 ký tự.';
    }
    if (selectedRoles.length === 0) {
      errs.roles = 'Cần chọn ít nhất 1 vai trò.';
    }

    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await api.patch(`/users/${editing._id}`, {
          name: name.trim(),
          role: selectedRoles[0],
          roles: selectedRoles,
          canViewCost,
          active,
          ...(password.length > 0 ? { password } : {}),
        });
        toast.success(
          `Đã cập nhật phân quyền cho ${name.trim()}. Phiên đăng nhập cũ đã được thu hồi (sessionVersion++).`,
        );
      } else {
        await api.post('/users', {
          name: name.trim(),
          email: email.trim().toLowerCase(),
          password,
          role: selectedRoles[0],
          roles: selectedRoles,
          canViewCost,
          active,
        });
        toast.success(`Đã tạo tài khoản nhân sự "${name.trim()}".`);
      }
      setModalOpen(false);
      await fetchUsers();
    } catch (err) {
      const parsed = parseApiError(err);
      setFieldErrors(parsed.fieldErrors ?? {});
      setBannerError(parsed.message);
      toast.error(parsed.message);
    } finally {
      setSaving(false);
    }
  }

  async function confirmToggleLock() {
    if (!lockTarget) return;
    setLocking(true);
    try {
      const nextActive = !lockTarget.active;
      await api.patch(`/users/${lockTarget._id}`, { active: nextActive });
      toast.success(
        nextActive
          ? `Đã mở khóa tài khoản ${lockTarget.email}.`
          : `Đã khóa tài khoản ${lockTarget.email} và thu hồi ngay các phiên đang mở.`,
      );
      setLockTarget(null);
      await fetchUsers();
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setLocking(false);
    }
  }

  if (!canManageUsers) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Chỉ Quản trị viên mới được truy cập Người dùng & RBAC"
          description="Khu vực quản lý tài khoản nhân viên, phân quyền vai trò và thu hồi phiên yêu cầu quyền users:manage."
          roleLabel={ROLE_LABELS[currentUser.role] ?? currentUser.role}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 px-4 lg:px-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#0071e3]">
            UI20 · Identity, RBAC & Session Revocation
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#1d1d1f] sm:text-[28px]">
            Người dùng & Phân quyền RBAC
          </h1>
          <p className="mt-1 text-[15px] text-[#6e6e73]">
            Quản lý tài khoản nhân sự, gán nhiều vai trò (multi-role), cấp quyền xem giá vốn độc lập và khóa tài khoản tức thì.
          </p>
        </div>

        <button type="button" onClick={openCreate} className="sk-btn sk-btn-primary shrink-0">
          <Plus className="size-4" aria-hidden="true" />
          Tạo tài khoản nhân sự
        </button>
      </div>

      {/* Session Revocation Security Callout */}
      <div className="flex items-start gap-3 rounded-[24px] border border-[#0071e3]/20 bg-[#e8f2fc] px-5 py-4 text-sm text-[#004e98]">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-[#0071e3]" aria-hidden="true" />
        <p>
          <strong>Cơ chế thu hồi phiên tức thì:</strong> Mọi thao tác thay đổi{' '}
          <code className="font-mono">roles[]</code>, bật/tắt quyền xem giá vốn (
          <code className="font-mono">canViewCost</code>), đặt lại mật khẩu hoặc khóa tài khoản sẽ
          tự động tăng <code className="font-mono">sessionVersion++</code> tại MongoDB và vô hiệu
          hóa mọi JWT/cookie đang hoạt động ngay ở request kế tiếp.
        </p>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-[24px] bg-white p-4 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] md:grid-cols-12">
        <div className="relative md:col-span-6">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[#86868b]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo họ tên hoặc địa chỉ email..."
            className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-white pl-10 pr-4 text-[15px] text-[#1d1d1f]"
          />
        </div>

        <select
          aria-label="Lọc theo vai trò"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as 'all' | UserRole)}
          className="h-11 rounded-xl border border-[#d2d2d7] bg-white px-3.5 text-[15px] text-[#1d1d1f] md:col-span-3"
        >
          <option value="all">Tất cả vai trò</option>
          {ALL_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>

        <select
          aria-label="Lọc trạng thái tài khoản"
          value={activeFilter}
          onChange={(e) => setActiveFilter(e.target.value as 'all' | 'active' | 'inactive')}
          className="h-11 rounded-xl border border-[#d2d2d7] bg-white px-3.5 text-[15px] text-[#1d1d1f] md:col-span-3"
        >
          <option value="all">Tất cả trạng thái</option>
          <option value="active">Đang hoạt động</option>
          <option value="inactive">Đã khóa</option>
        </select>
      </div>

      {/* Users Table */}
      {loading ? (
        <PageSkeleton variant="table" />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void fetchUsers()} />
      ) : filteredUsers.length === 0 ? (
        <EmptyState
          icon={<UsersIcon className="size-7" aria-hidden="true" />}
          title="Không tìm thấy tài khoản phù hợp"
          description="Thử xóa bộ lọc tìm kiếm hoặc tạo tài khoản nhân sự mới."
        />
      ) : (
        <div className="overflow-hidden rounded-[28px] bg-white shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#e8e8ed] bg-[#fafafc] text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
                  <th className="px-5 py-3.5">Nhân sự / Tài khoản</th>
                  <th className="px-4 py-3.5">Vai trò (RBAC)</th>
                  <th className="px-4 py-3.5">Quyền giá vốn</th>
                  <th className="px-4 py-3.5">Phiên</th>
                  <th className="px-4 py-3.5">Trạng thái</th>
                  <th className="px-4 py-3.5">Ngày tạo</th>
                  <th className="px-5 py-3.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e8e8ed]">
                {filteredUsers
                  .slice((Math.min(page, Math.max(1, Math.ceil(filteredUsers.length / pageSize))) - 1) * pageSize, Math.min(page, Math.max(1, Math.ceil(filteredUsers.length / pageSize))) * pageSize)
                  .map((u) => {
                  const roles = getUserRoles(u);
                  const isSelf = u._id === currentUser._id;
                  return (
                    <tr key={u._id} className="hover:bg-[#f5f5f7]/60">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#1d1d1f] text-xs font-semibold text-white">
                            {u.name
                              .split(' ')
                              .filter(Boolean)
                              .slice(-2)
                              .map((p) => p[0]?.toUpperCase() ?? '')
                              .join('') || 'NV'}
                          </span>
                          <div>
                            <p className="font-semibold text-[#1d1d1f]">
                              {u.name}
                              {isSelf && (
                                <span className="ml-2 rounded-full bg-[#e8f2fc] px-2 py-0.5 text-[10px] font-semibold text-[#0066cc]">
                                  Bạn
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-[#6e6e73]">{u.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap gap-1.5">
                          {roles.map((r) => (
                            <span
                              key={r}
                              className="rounded-full bg-[#f5f5f7] px-2.5 py-0.5 text-xs font-semibold text-[#1d1d1f]"
                            >
                              {ROLE_LABELS[r] ?? r}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge
                          label={u.canViewCost ? 'Xem giá vốn' : 'Ẩn giá vốn'}
                          tone={u.canViewCost ? 'success' : 'neutral'}
                        />
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-[#6e6e73]">
                        v{u.sessionVersion ?? 1}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge
                          status={u.active ? 'active' : 'inactive'}
                          label={u.active ? 'Hoạt động' : 'Đã khóa'}
                        />
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#6e6e73]">
                        {formatDateTimeVN(u.createdAt)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(u)}
                            className="sk-btn sk-btn-secondary px-3 py-1.5 text-xs"
                          >
                            <Edit3 className="size-3.5" aria-hidden="true" />
                            Phân quyền
                          </button>
                          <button
                            type="button"
                            disabled={isSelf}
                            onClick={() => setLockTarget(u)}
                            title={
                              isSelf
                                ? 'Không thể tự khóa tài khoản đang đăng nhập'
                                : u.active
                                  ? 'Khóa tài khoản'
                                  : 'Mở khóa tài khoản'
                            }
                            aria-label={u.active ? `Khóa ${u.email}` : `Mở khóa ${u.email}`}
                            className={`inline-flex size-9 items-center justify-center rounded-full border transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                              u.active
                                ? 'border-[#e30000]/30 text-[#e30000] hover:bg-[#fdecec]'
                                : 'border-[#008009]/30 text-[#008009] hover:bg-[#e8f6ea]'
                            }`}
                          >
                            {u.active ? (
                              <Lock className="size-4" aria-hidden="true" />
                            ) : (
                              <Unlock className="size-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={Math.min(page, Math.max(1, Math.ceil(filteredUsers.length / pageSize)))}
            pageSize={pageSize}
            total={filteredUsers.length}
            unitLabel="tài khoản"
            pageSizeOptions={[10, 15, 30]}
            onPageChange={setPage}
            onPageSizeChange={(next) => {
              setPageSize(next);
              setPage(1);
            }}
          />
        </div>
      )}

      {/* Create / Edit User RBAC Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="user-rbac-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setModalOpen(false);
          }}
        >
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-[28px] bg-white shadow-[2px_12px_36px_rgba(0,0,0,0.22)]">
            <div className="flex items-center justify-between border-b border-[#e8e8ed] px-6 py-4">
              <div>
                <h2 id="user-rbac-title" className="text-lg font-semibold text-[#1d1d1f]">
                  {editing ? `Phân quyền tài khoản: ${editing.email}` : 'Tạo tài khoản nhân sự mới'}
                </h2>
                <p className="text-xs text-[#6e6e73]">
                  Có thể kết hợp nhiều vai trò (ví dụ: Bán hàng + Thu ngân).
                </p>
              </div>
              <button
                type="button"
                onClick={() => !saving && setModalOpen(false)}
                aria-label="Đóng"
                className="sk-iconcontrol cursor-pointer"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-6">
              {bannerError && (
                <div
                  role="alert"
                  className="rounded-2xl bg-[#fdecec] px-4 py-3 text-sm font-medium text-[#c40000]"
                >
                  {bannerError}
                </div>
              )}

              {editing && (
                <div className="flex items-start gap-2.5 rounded-2xl bg-[#fff4eb] px-4 py-3 text-xs text-[#b64400]">
                  <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>
                    Khi thay đổi vai trò, quyền xem giá vốn, trạng thái khóa hoặc đặt lại mật khẩu,
                    hệ thống sẽ tăng <code className="font-mono font-semibold">sessionVersion</code>{' '}
                    (hiện tại v{editing.sessionVersion}) để thu hồi ngay toàn bộ phiên đăng nhập
                    của người dùng này.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="usr-name" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                    Họ và tên <span className="text-[#e30000]">*</span>
                  </label>
                  <input
                    id="usr-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Nguyễn Minh Khôi"
                    className={`h-11 w-full rounded-xl border px-3.5 text-sm text-[#1d1d1f] ${
                      fieldErrors.name ? 'border-[#e30000]' : 'border-[#d2d2d7]'
                    }`}
                  />
                  {fieldErrors.name && (
                    <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
                      {fieldErrors.name}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="usr-email" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                    Email đăng nhập {editing ? '(không thể đổi)' : <span className="text-[#e30000]">*</span>}
                  </label>
                  <input
                    id="usr-email"
                    type="email"
                    value={email}
                    disabled={Boolean(editing)}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="staff@axistphonestore.vn"
                    className={`h-11 w-full rounded-xl border px-3.5 text-sm text-[#1d1d1f] disabled:bg-[#f5f5f7] ${
                      fieldErrors.email ? 'border-[#e30000]' : 'border-[#d2d2d7]'
                    }`}
                  />
                  {fieldErrors.email && (
                    <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
                      {fieldErrors.email}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="usr-pass" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                  {editing
                    ? 'Đặt lại mật khẩu mới (để trống nếu không đổi)'
                    : 'Mật khẩu khởi tạo (tối thiểu 8 ký tự)'}
                  {!editing && <span className="text-[#e30000]"> *</span>}
                </label>
                <input
                  id="usr-pass"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className={`h-11 w-full rounded-xl border px-3.5 text-sm text-[#1d1d1f] ${
                    fieldErrors.password ? 'border-[#e30000]' : 'border-[#d2d2d7]'
                  }`}
                />
                {fieldErrors.password && (
                  <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
                    {fieldErrors.password}
                  </p>
                )}
              </div>

              {/* Multi-Role Matrix */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#424245]">
                    Vai trò được cấp (<code className="font-mono">roles[]</code>)
                  </span>
                  <span className="text-xs font-semibold text-[#0066cc]">
                    Tổng quyền hiệu lực: {effectivePermissionsCount}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {ALL_ROLES.map((r) => {
                    const checked = selectedRoles.includes(r);
                    return (
                      <label
                        key={r}
                        className={`flex cursor-pointer items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                          checked
                            ? 'border-[#0071e3] bg-[#e8f2fc] text-[#0066cc]'
                            : 'border-[#d2d2d7] bg-white text-[#1d1d1f] hover:bg-[#f5f5f7]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRole(r)}
                          className="size-4 accent-[#0071e3]"
                        />
                        <span>{ROLE_LABELS[r]}</span>
                      </label>
                    );
                  })}
                </div>
                {fieldErrors.roles && (
                  <p role="alert" className="text-xs font-medium text-[#e30000]">
                    {fieldErrors.roles}
                  </p>
                )}
              </div>

              {/* Extra flags */}
              <div className="space-y-2.5 rounded-2xl bg-[#f5f5f7] p-4">
                <label className="flex cursor-pointer items-start gap-2.5 text-sm font-medium text-[#1d1d1f]">
                  <input
                    type="checkbox"
                    checked={canViewCost}
                    onChange={(e) => setCanViewCost(e.target.checked)}
                    className="mt-0.5 size-4 accent-[#0071e3]"
                  />
                  <div>
                    <p>Cấp quyền xem Giá vốn & Lãi gộp (canViewCost / reports:cost)</p>
                    <p className="text-xs font-normal text-[#6e6e73]">
                      Kiểm soát hiển thị trường currentCost trên thiết bị và lãi gộp trên báo cáo.
                    </p>
                  </div>
                </label>

                <label className="flex cursor-pointer items-start gap-2.5 text-sm font-medium text-[#1d1d1f]">
                  <input
                    type="checkbox"
                    checked={active}
                    disabled={editing?._id === currentUser._id}
                    onChange={(e) => setActive(e.target.checked)}
                    className="mt-0.5 size-4 accent-[#0071e3]"
                  />
                  <div>
                    <p>Tài khoản đang hoạt động (active)</p>
                    <p className="text-xs font-normal text-[#6e6e73]">
                      Bỏ chọn để khóa đăng nhập và thu hồi toàn bộ phiên đang mở.
                    </p>
                  </div>
                </label>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-[#e8e8ed] px-6 py-4">
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="sk-btn sk-btn-secondary-neutral"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="sk-btn sk-btn-primary"
              >
                {saving ? 'Đang lưu…' : editing ? 'Lưu phân quyền' : 'Tạo tài khoản'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lock/Unlock Confirm Modal */}
      <ConfirmActionModal
        open={Boolean(lockTarget)}
        title={
          lockTarget?.active
            ? `Khóa tài khoản ${lockTarget.email}?`
            : `Mở khóa tài khoản ${lockTarget?.email ?? ''}?`
        }
        description={
          lockTarget?.active
            ? 'Tài khoản sẽ bị chặn truy cập ngay lập tức và sessionVersion sẽ tự động tăng để thu hồi toàn bộ phiên đang hoạt động.'
            : 'Mở khóa tài khoản để nhân sự có thể đăng nhập lại hệ thống.'
        }
        confirmLabel={lockTarget?.active ? 'Khóa & thu hồi phiên' : 'Mở khóa tài khoản'}
        destructive={Boolean(lockTarget?.active)}
        pending={locking}
        onConfirm={() => void confirmToggleLock()}
        onClose={() => setLockTarget(null)}
      />
    </div>
  );
}
