import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Smartphone } from 'lucide-react';
import { api, parseApiError } from '../../api/client';
import type { UserDTO } from '../../contracts/types';
import { hasPermission } from '../../contracts/permissions';
import { useAuth } from '../../features/auth/AuthContext';
import { useSeo } from '../../features/seo/SeoContext';

const DEMO_ACCOUNTS = [
  { role: 'Quản trị viên (Admin)', email: 'admin@axist.vn', password: 'Axist@2026' },
  { role: 'Quản lý (Manager)', email: 'manager@axist.vn', password: 'Axist@2026' },
  { role: 'Bán hàng (Sales)', email: 'sales@axist.vn', password: 'Axist@2026' },
  { role: 'Nhân viên kho (Warehouse)', email: 'warehouse@axist.vn', password: 'Axist@2026' },
  { role: 'Kỹ thuật viên (Technician)', email: 'tech@axist.vn', password: 'Axist@2026' },
  { role: 'Thu ngân (Cashier)', email: 'cashier@axist.vn', password: 'Axist@2026' },
  { role: 'Khách hàng (Customer)', email: 'customer@axist.vn', password: 'Axist@2026' },
];

export function Account({ mode }: { mode: 'login' | 'signup' }) {
  useSeo({
    title: mode === 'login' ? 'Đăng nhập — AxistPhoneStore' : 'Đăng ký tài khoản — AxistPhoneStore',
    description: 'Đăng nhập hoặc đăng ký tài khoản khách hàng AxistPhoneStore.',
    noindex: true,
    nofollow: true,
  });
  const navigate = useNavigate();
  const { setUserFromAuth } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;

    const nextFieldErrors: Record<string, string> = {};
    if (mode === 'signup' && name.trim().length < 2) {
      nextFieldErrors.name = 'Vui lòng nhập họ tên tối thiểu 2 ký tự.';
    }
    if (!email.trim() || !email.includes('@')) {
      nextFieldErrors.email = 'Vui lòng nhập địa chỉ email hợp lệ.';
    }
    if (password.length < 6) {
      nextFieldErrors.password = 'Mật khẩu phải có tối thiểu 6 ký tự.';
    }
    if (mode === 'signup' && password !== confirmPassword) {
      nextFieldErrors.confirmPassword = 'Mật khẩu xác nhận không khớp.';
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      setError('Vui lòng kiểm tra lại các trường thông tin được đánh dấu.');
      return;
    }

    setFieldErrors({});
    setError('');
    setPending(true);
    try {
      const payload =
        mode === 'signup'
          ? { name: name.trim(), email: email.trim(), password }
          : { email: email.trim(), password };
      const { data } = await api.post(`/auth/${mode}`, payload);
      const user: UserDTO | undefined = data?.user ?? data?.data;
      if (user) {
        setUserFromAuth(user);
      }
      if (user && hasPermission(user, 'dashboard:view')) {
        navigate('/dashboard', { replace: true });
      } else if (user) {
        navigate('/account', { replace: true });
      } else {
        navigate('/dashboard', { replace: true });
      }
    } catch (err) {
      const parsed = parseApiError(err);
      setError(parsed.message);
      if (parsed.fieldErrors) setFieldErrors(parsed.fieldErrors);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#f5f5f7] px-4 py-10 flex flex-col items-center justify-center">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0066cc] no-underline hover:underline"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Về Cửa Hàng
          </Link>
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1d1d1f]">
            <Smartphone className="size-4" aria-hidden="true" />
            AxistPhoneStore
          </span>
        </div>

        <div className="rounded-[28px] bg-white p-8 shadow-[2px_4px_12px_rgba(0,0,0,0.08)]">
          <h1 className="sk-shelf-header text-[28px] text-[#1d1d1f] m-0">
            {mode === 'login' ? 'Đăng nhập.' : 'Tạo tài khoản.'}
          </h1>
          <p className="mt-1.5 text-sm text-[#6e6e73]">
            {mode === 'login'
              ? 'Đăng nhập để theo dõi đơn hàng hoặc truy cập hệ thống quản trị cửa hàng.'
              : 'Đăng ký tài khoản khách hàng để đặt hàng trực tuyến và tra cứu bảo hành IMEI.'}
          </p>

          {error && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-2xl bg-[#fdecec] px-4 py-3 text-sm text-[#c40000]"
            >
              <AlertCircle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate aria-busy={pending}>
            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-semibold text-[#424245] mb-1.5">
                  Họ và tên
                </label>
                <input
                  id="auth-name"
                  name="name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  aria-invalid={Boolean(fieldErrors.name)}
                  aria-describedby={fieldErrors.name ? 'auth-name-err' : undefined}
                  placeholder="Nguyễn Văn A"
                  className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-[#fafafc] px-3.5 text-sm text-[#1d1d1f] focus:border-[#0071e3] focus:outline-none"
                />
                {fieldErrors.name && (
                  <p id="auth-name-err" className="mt-1 text-xs text-[#e30000]">
                    {fieldErrors.name}
                  </p>
                )}
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-semibold text-[#424245] mb-1.5">
                Email
              </label>
              <input
                id="auth-email"
                name="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? 'auth-email-err' : undefined}
                placeholder="ten@axist.vn"
                className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-[#fafafc] px-3.5 text-sm text-[#1d1d1f] focus:border-[#0071e3] focus:outline-none"
              />
              {fieldErrors.email && (
                <p id="auth-email-err" className="mt-1 text-xs text-[#e30000]">
                  {fieldErrors.email}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-semibold text-[#424245] mb-1.5">
                Mật khẩu
              </label>
              <input
                id="auth-password"
                name="password"
                type="password"
                required
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password ? 'auth-password-err' : undefined}
                placeholder="••••••••"
                className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-[#fafafc] px-3.5 text-sm text-[#1d1d1f] focus:border-[#0071e3] focus:outline-none"
              />
              {fieldErrors.password && (
                <p id="auth-password-err" className="mt-1 text-xs text-[#e30000]">
                  {fieldErrors.password}
                </p>
              )}
            </div>

            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-confirm" className="block text-xs font-semibold text-[#424245] mb-1.5">
                  Xác nhận mật khẩu
                </label>
                <input
                  id="auth-confirm"
                  name="confirm-password"
                  type="password"
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  aria-invalid={Boolean(fieldErrors.confirmPassword)}
                  aria-describedby={fieldErrors.confirmPassword ? 'auth-confirm-err' : undefined}
                  placeholder="••••••••"
                  className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-[#fafafc] px-3.5 text-sm text-[#1d1d1f] focus:border-[#0071e3] focus:outline-none"
                />
                {fieldErrors.confirmPassword && (
                  <p id="auth-confirm-err" className="mt-1 text-xs text-[#e30000]">
                    {fieldErrors.confirmPassword}
                  </p>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={pending}
              className="sk-btn sk-btn-primary sk-btn-elevated w-full mt-2"
            >
              {pending
                ? 'Đang xử lý…'
                : mode === 'login'
                  ? 'Đăng nhập'
                  : 'Đăng ký tài khoản'}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-[#6e6e73]">
            {mode === 'login' ? (
              <>
                Chưa có tài khoản?{' '}
                <Link to="/signup" className="font-medium text-[#0066cc] no-underline hover:underline">
                  Đăng ký ngay
                </Link>
              </>
            ) : (
              <>
                Đã có tài khoản?{' '}
                <Link to="/login" className="font-medium text-[#0066cc] no-underline hover:underline">
                  Đăng nhập
                </Link>
              </>
            )}
          </p>
        </div>

        {/* Demo Accounts Table for RBAC Testing */}
        {mode === 'login' && (
          <section
            aria-label="Tài khoản kiểm thử theo vai trò"
            className="mt-6 rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]"
          >
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#6e6e73] m-0">
              Tài khoản kiểm thử RBAC (Seed mặc định)
            </h2>
            <p className="mt-1 text-xs text-[#6e6e73]">
              Nhấn chọn một vai trò để điền nhanh thông tin đăng nhập (mật khẩu:{' '}
              <code className="rounded bg-[#f5f5f7] px-1.5 py-0.5 text-[#1d1d1f]">Axist@2026</code>).
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#e8e8ed] text-[#6e6e73]">
                    <th className="py-1.5 font-semibold">Vai trò</th>
                    <th className="py-1.5 font-semibold">Email</th>
                    <th className="py-1.5 text-right font-semibold">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f5f5f7]">
                  {DEMO_ACCOUNTS.map((acc) => (
                    <tr key={acc.email}>
                      <td className="py-1.5 font-medium text-[#1d1d1f]">{acc.role}</td>
                      <td className="py-1.5 font-mono text-[#424245]">{acc.email}</td>
                      <td className="py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setEmail(acc.email);
                            setPassword(acc.password);
                            setError('');
                            setFieldErrors({});
                          }}
                          className="rounded-full bg-[#e8f2fc] px-2.5 py-1 text-[11px] font-semibold text-[#0066cc] hover:bg-[#0071e3] hover:text-white transition-colors border-0 cursor-pointer"
                        >
                          Điền nhanh
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
