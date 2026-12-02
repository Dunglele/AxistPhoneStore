import type { RequestHandler } from 'express';
import { AppError } from '../contracts/types.js';
import type { UserRole } from '../contracts/types.js';

export function requireRole(roles: UserRole | UserRole[]): RequestHandler {
  const allowed = Array.isArray(roles) ? roles : [roles];
  return (req, res, next) => {
    const user = req.user || (res.locals.user as Express.Request['user']);
    if (!user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập để tiếp tục.'));
      return;
    }

    const userRoles = Array.isArray(user.roles) && user.roles.length > 0 ? user.roles : [user.role];
    const hasAllowed = userRoles.some((r) => allowed.includes(r));

    if (!hasAllowed) {
      next(
        new AppError(
          403,
          'FORBIDDEN',
          allowed.includes('admin')
            ? 'Yêu cầu quyền quản trị viên để thực hiện thao tác này.'
            : `Bạn không có quyền thực hiện thao tác này (cần vai trò: ${allowed.join(', ')}).`,
        ),
      );
      return;
    }
    next();
  };
}
