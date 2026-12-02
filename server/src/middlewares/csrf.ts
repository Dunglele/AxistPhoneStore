import type { Request, Response, NextFunction } from 'express';

const WEBHOOK_EXEMPT_PATHS = new Set(['/payments/webhook', '/shipping/events']);

// Cross-origin forms cannot supply this header. Only allow trusted origins in CORS.
// External signed webhooks authenticate via HMAC signature / shared secret instead of browser cookies.
export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
  res.set('Cache-Control', 'no-store');
  if (WEBHOOK_EXEMPT_PATHS.has(req.path) && !req.headers.cookie) {
    next();
    return;
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('X-Requested-With') !== 'mern-client') {
    res.status(403).json({
      code: 'CSRF_HEADER_MISSING',
      message: 'Thiếu header xác thực API (X-Requested-With).',
      requestId: req.requestId,
    });
    return;
  }
  next();
}

export default csrfProtection;
