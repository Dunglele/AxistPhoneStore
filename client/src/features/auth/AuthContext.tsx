import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { api, parseApiError } from '../../api/client';
import type { UserDTO } from '../../contracts/types';
import { hasPermission } from '../../contracts/permissions';

interface AuthContextValue {
  user: UserDTO | null;
  loading: boolean;
  isAuthenticated: boolean;
  isStaff: boolean;
  savedProductIds: string[];
  refreshUser: () => Promise<UserDTO | null>;
  setUserFromAuth: (user: UserDTO | null) => void;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  isProductSaved: (productId: string) => boolean;
  toggleSavedProduct: (productId: string, productName?: string) => Promise<boolean>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserDTO | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async (): Promise<UserDTO | null> => {
    try {
      const { data } = await api.get('/auth/me');
      const nextUser: UserDTO | null = data?.user ?? null;
      setUser(nextUser);
      return nextUser;
    } catch (err) {
      if (axios.isAxiosError(err) && err.response?.status === 401) {
        setUser(null);
        return null;
      }
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const setUserFromAuth = useCallback((nextUser: UserDTO | null) => {
    setUser(nextUser);
    setLoading(false);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // Clear local session regardless of network hiccup
    }
    setUser(null);
    toast.success('Đã đăng xuất khỏi tài khoản.');
  }, []);

  const logoutAll = useCallback(async () => {
    await api.post('/auth/logout-all');
    setUser(null);
    toast.success('Đã đăng xuất khỏi tất cả thiết bị và thu hồi phiên cũ.');
  }, []);

  const savedProductIds = useMemo(() => user?.savedProductIds ?? [], [user]);

  const isProductSaved = useCallback(
    (productId: string) => savedProductIds.includes(productId),
    [savedProductIds],
  );

  const toggleSavedProduct = useCallback(
    async (productId: string, productName?: string): Promise<boolean> => {
      if (!user) {
        toast.info('Vui lòng đăng nhập để lưu sản phẩm yêu thích.');
        return false;
      }

      const currentlySaved = (user.savedProductIds ?? []).includes(productId);
      const optimisticIds = currentlySaved
        ? (user.savedProductIds ?? []).filter((id) => id !== productId)
        : [...(user.savedProductIds ?? []), productId];

      setUser((prev) => (prev ? { ...prev, savedProductIds: optimisticIds } : prev));

      try {
        const res = currentlySaved
          ? await api.delete(`/auth/saved-products/${encodeURIComponent(productId)}`)
          : await api.post(`/auth/saved-products/${encodeURIComponent(productId)}`);
        const serverIds: string[] = res.data?.data?.savedProductIds ?? optimisticIds;
        setUser((prev) => (prev ? { ...prev, savedProductIds: serverIds } : prev));
        if (currentlySaved) {
          toast.success(
            productName ? `Đã bỏ lưu "${productName}".` : 'Đã bỏ sản phẩm khỏi mục đã lưu.',
          );
        } else {
          toast.success(
            productName ? `Đã lưu "${productName}" vào Mục đã lưu.` : 'Đã lưu vào Mục đã lưu.',
          );
        }
        return !currentlySaved;
      } catch (err) {
        // Revert optimistic update
        setUser((prev) => (prev ? { ...prev, savedProductIds: user.savedProductIds ?? [] } : prev));
        toast.error(parseApiError(err).message);
        return currentlySaved;
      }
    },
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      isAuthenticated: Boolean(user),
      isStaff: Boolean(user && hasPermission(user, 'dashboard:view')),
      savedProductIds,
      refreshUser,
      setUserFromAuth,
      logout,
      logoutAll,
      isProductSaved,
      toggleSavedProduct,
    }),
    [
      user,
      loading,
      savedProductIds,
      refreshUser,
      setUserFromAuth,
      logout,
      logoutAll,
      isProductSaved,
      toggleSavedProduct,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
