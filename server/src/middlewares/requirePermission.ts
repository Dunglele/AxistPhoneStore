import type { RequestHandler } from 'express';
import { AppError, hasRolePermission } from '../contracts/types.js';
import type { Permission } from '../contracts/types.js';

export function requirePermission(permission: Permission | Permission[]): RequestHandler {
  const requiredList = Array.isArray(permission) ? permission : [permission];
  return (req, res, next) => {
    const user = req.user || (res.locals.user as Express.Request['user']);
    if (!user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập để tiếp tục.'));
      return;
    }

    const userRoles = Array.isArray(user.roles) && user.roles.length > 0 ? user.roles : [user.role];
    const allowed = requiredList.some((perm) =>
      hasRolePermission(userRoles, perm, Boolean(user.canViewCost)),
    );

    if (!allowed) {
      next(
        new AppError(
          403,
          'FORBIDDEN',
          'Bạn không có quyền thực hiện thao tác này.',
        ),
      );
      return;
    }

    next();
  };
}
