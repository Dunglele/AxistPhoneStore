export const ALL_ROLES = [
    'admin',
    'manager',
    'sales',
    'warehouse',
    'technician',
    'cashier',
    'customer',
];
export const ROLE_PERMISSIONS = {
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
export const BUSINESS_LIMITS = {
    MAX_ATTRIBUTES_PER_CATEGORY: 50,
    MAX_VARIANTS_PER_PRODUCT: 100,
    MAX_SERIALIZED_DEVICES_PER_ORDER: 10,
    MAX_DEVICES_PER_GOODS_RECEIPT: 200,
    MAX_ADDRESSES_PER_CUSTOMER: 5,
    MAX_SPEC_DEPTH: 3,
};
export const DEFAULT_BRANCH_ID = 'CN01';
export const DEFAULT_LOCATIONS = {
    SALES: 'LOC_SALES',
    STORAGE: 'LOC_STORAGE',
    QUARANTINE: 'LOC_QUARANTINE',
};
export function hasRolePermission(roles, permission, canViewCost = false) {
    if (permission === 'reports:cost' && canViewCost)
        return true;
    return roles.some((r) => ROLE_PERMISSIONS[r]?.includes(permission));
}
export class AppError extends Error {
    statusCode;
    code;
    fieldErrors;
    constructor(statusCode, code, message, fieldErrors) {
        super(message);
        this.statusCode = statusCode;
        this.code = code;
        this.fieldErrors = fieldErrors;
    }
}
