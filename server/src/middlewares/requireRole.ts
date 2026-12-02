import type { RequestHandler } from 'express';
export function requireRole(roles: string | string[]): RequestHandler {
  const allowed = Array.isArray(roles) ? roles : [roles];
  return (req, res, next) => {
    const user = req.user || res.locals.user;
    if (!user) {
      res.status(401).json({ message: 'Sign in to continue.' });
      return;
    }
    if (!allowed.includes(user.role)) {
      if (allowed.includes('admin')) {
        res.status(403).json({ message: 'Administrator access required.' });
        return;
      }
      res.status(403).json({ message: `Access denied: requires one of the following roles: ${allowed.join(', ')}.` });
      return;
    }
    next();
  };
}
