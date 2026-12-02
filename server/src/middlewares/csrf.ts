import type { Request, Response, NextFunction } from 'express';

// Cross-origin forms cannot supply this header. Only allow trusted origins in CORS.
export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
  res.set('Cache-Control', 'no-store');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('X-Requested-With') !== 'mern-client') {
    res.status(403).json({ message: 'Missing API request header.' });
    return;
  }
  next();
}

export default csrfProtection;
