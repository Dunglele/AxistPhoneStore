import type { UserRole, UserDTO } from './types';

export type Permission =
  | 'dashboard:view'
  | 'categories:read'
  | 'categories:write'
  | 'products:write'
  | 'inventory:read'
  | 'inventory:write'
  | 'purchasing:create'
  | 'purchasing:approve'
  | 'receipts:post'
  | 'pos:sell'
  | 'orders:read'
  | 'orders:cancel'
  | 'payments:capture'
  | 'payments:refund'
  | 'customers:read'
  | 'customers:write'
  | 'warranties:manage'
  | 'tradeins:inspect'
  | 'tradeins:approve'
  | 'tradeins:purchase'
  | 'returns:create'
  | 'returns:approve'
  | 'shipments:manage'
  | 'stockcounts:create'
  | 'stockcounts:approve'
  | 'shifts:manage'
  | 'shifts:approve'
  | 'promotions:manage'
  | 'reports:read'
  | 'reports:cost'
  | 'users:manage';

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  admin: [
    'dashboard:view',
    'categories:read',
    'categories:write',
    'products:write',
    'inventory:read',
    'inventory:write',
    'purchasing:create',
    'purchasing:approve',
    'receipts:post',
    'pos:sell',
    'orders:read',
    'orders:cancel',
    'payments:capture',
    'payments:refund',
    'customers:read',
    'customers:write',
    'warranties:manage',
    'tradeins:inspect',
    'tradeins:approve',
    'tradeins:purchase',
    'returns:create',
    'returns:approve',
    'shipments:manage',
    'stockcounts:create',
    'stockcounts:approve',
    'shifts:manage',
    'shifts:approve',
    'promotions:manage',
    'reports:read',
    'reports:cost',
    'users:manage',
  ],
  manager: [
    'dashboard:view',
    'categories:read',
    'categories:write',
    'products:write',
    'inventory:read',
    'purchasing:create',
    'purchasing:approve',
    'orders:read',
    'orders:cancel',
    'payments:refund',
    'customers:read',
    'customers:write',
    'warranties:manage',
    'tradeins:approve',
    'tradeins:purchase',
    'returns:create',
    'returns:approve',
    'shipments:manage',
    'stockcounts:approve',
    'shifts:approve',
    'promotions:manage',
    'reports:read',
    'reports:cost',
  ],
  sales: [
    'dashboard:view',
    'categories:read',
    'inventory:read',
    'pos:sell',
    'orders:read',
    'orders:cancel',
    'customers:read',
    'customers:write',
    'returns:create',
    'tradeins:inspect',
  ],
  warehouse: [
    'dashboard:view',
    'categories:read',
    'inventory:read',
    'inventory:write',
    'purchasing:create',
    'receipts:post',
    'orders:read',
    'shipments:manage',
    'stockcounts:create',
  ],
  technician: [
    'dashboard:view',
    'categories:read',
    'inventory:read',
    'customers:read',
    'warranties:manage',
    'tradeins:inspect',
    'returns:create',
  ],
  cashier: [
    'dashboard:view',
    'orders:read',
    'customers:read',
    'payments:capture',
    'payments:refund',
    'shifts:manage',
    'tradeins:purchase',
    'reports:read',
  ],
  customer: [],
};

export function getUserRoles(user: Pick<UserDTO, 'role' | 'roles'> | null | undefined): UserRole[] {
  if (!user) return [];
  if (Array.isArray(user.roles) && user.roles.length > 0) return user.roles;
  if (user.role) return [user.role];
  return [];
}

export function hasPermission(
  user: Pick<UserDTO, 'role' | 'roles' | 'canViewCost'> | null | undefined,
  permission: Permission,
): boolean {
  if (!user) return false;
  if (permission === 'reports:cost' && user.canViewCost) return true;
  const roles = getUserRoles(user);
  return roles.some((role) => ROLE_PERMISSIONS[role]?.includes(permission));
}

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Quản trị viên',
  manager: 'Quản lý',
  sales: 'Bán hàng',
  warehouse: 'Nhân viên kho',
  technician: 'Kỹ thuật viên',
  cashier: 'Thu ngân',
  customer: 'Khách hàng',
};
