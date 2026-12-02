import { useEffect, useState } from 'react';
import axios from 'axios';
import { Link, useNavigate } from 'react-router-dom';
import { DashboardLayout } from './DashboardLayout';
import { api, errorMessage } from '../api/client';
import type { UserDTO, UserRole } from '../contracts/types';
import { hasPermission, ROLE_LABELS } from '../contracts/permissions';
import { useAuth } from '../features/auth/AuthContext';
import { useSeo } from '../features/seo/SeoContext';
import {
  ErrorState,
  PageSkeleton,
  PermissionDeniedState,
} from '../components/store/FeedbackStates';

function normalizeUser(raw: Partial<UserDTO> & { _id?: string; name?: string; email?: string; role?: string }): UserDTO {
  const primaryRole = (raw.role || raw.roles?.[0] || 'customer') as UserRole;
  const roles: UserRole[] =
    Array.isArray(raw.roles) && raw.roles.length > 0 ? raw.roles : [primaryRole];
  return {
    _id: raw._id ?? '',
    name: raw.name ?? 'Người dùng',
    email: raw.email ?? '',
    role: primaryRole,
    roles,
    canViewCost: raw.canViewCost,
    customerId: raw.customerId,
    active: raw.active !== false,
    sessionVersion: raw.sessionVersion ?? 1,
    createdAt: raw.createdAt,
  };
}

export function AuthenticatedDashboard() {
  useSeo({
    title: 'Quản trị Hệ thống — AxistPhoneStore',
    description: 'Trang quản trị nội bộ AxistPhoneStore.',
    noindex: true,
    nofollow: true,
  });
  const navigate = useNavigate();
  const { setUserFromAuth } = useAuth();
  const [user, setUser] = useState<UserDTO | null>(null);
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api
      .get('/auth/me', { signal: controller.signal })
      .then(({ data }) => {
        const payload = data?.user ?? data?.data ?? data;
        if (!payload || !payload.email) {
          navigate('/login', { replace: true });
          return;
        }
        const normalized = normalizeUser(payload);
        setUser(normalized);
        setUserFromAuth(normalized);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (axios.isAxiosError(err) && err.response?.status === 401) {
          navigate('/login', { replace: true });
        } else {
          setError(errorMessage(err));
        }
      });
    return () => controller.abort();
  }, [navigate, attempt]);

  async function logout() {
    try {
      await api.post('/auth/logout');
      setUserFromAuth(null);
      navigate('/login', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (error) {
    return (
      <main className="min-h-screen bg-[#f5f5f7] p-6 md:p-12">
        <div className="mx-auto max-w-2xl">
          <ErrorState
            title="Không thể xác thực phiên làm việc"
            message={error}
            onRetry={() => {
              setError('');
              retry((prev) => prev + 1);
            }}
            secondaryAction={
              <Link to="/login" className="sk-btn sk-btn-secondary-neutral">
                Về trang đăng nhập
              </Link>
            }
          />
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="min-h-screen bg-[#f5f5f7] p-6" role="status" aria-label="Đang kiểm tra phiên đăng nhập">
        <PageSkeleton variant="table" />
      </main>
    );
  }

  if (!hasPermission(user, 'dashboard:view')) {
    return (
      <main className="min-h-screen bg-[#f5f5f7] p-6 md:p-12">
        <PermissionDeniedState
          title="Khu vực dành riêng cho nhân viên vận hành"
          description="Tài khoản khách hàng không có quyền truy cập bảng điều khiển nội bộ. Bạn có thể theo dõi đơn hàng hoặc tiếp tục mua sắm trên cửa hàng."
          roleLabel={ROLE_LABELS[user.role] ?? user.role}
          actions={
            <>
              <Link to="/account/orders" className="sk-btn sk-btn-primary">
                Xem đơn hàng của tôi
              </Link>
              <Link to="/" className="sk-btn sk-btn-secondary-neutral">
                Về Cửa Hàng
              </Link>
              <button type="button" onClick={logout} className="sk-btn sk-btn-secondary">
                Đăng xuất
              </button>
            </>
          }
        />
      </main>
    );
  }

  return <DashboardLayout user={user} onLogout={logout} />;
}
