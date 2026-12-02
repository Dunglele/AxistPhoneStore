import type { RequestHandler } from 'express';
import { cookieName, verifyToken } from '../config/session.js';
import { getUserById } from '../services/user.service.js';

declare global {
  namespace Express {
    interface Request {
      user?: Record<string, any>;
    }
  }
}

export const requireToken: RequestHandler = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  let token = (typeof authHeader === 'string' && authHeader.startsWith('Bearer '))
    ? authHeader.slice(7).trim()
    : null;

  if (!token) {
    const cookie = (req.headers.cookie || '').split(';').map(value => value.trim()).find(value => value.startsWith(cookieName + '='));
    if (cookie) token = cookie.slice(cookieName.length + 1);
  }

  if (!token) {
    res.status(401).json({ message: 'Sign in to continue.' });
    return;
  }

  let subject: string;
  try {
    const payload = verifyToken(token);
    const rawSub = typeof payload === 'object' && payload !== null
      ? (payload.sub || (payload as Record<string, any>).id)
      : null;
    if (typeof rawSub !== 'string' || !/^[a-f0-9]{24}$/i.test(rawSub)) throw new Error();
    subject = rawSub;
  } catch {
    res.status(401).json({ message: 'Sign in to continue.' });
    return;
  }

  const user = await getUserById(subject);
  if (!user) {
    res.status(401).json({ message: 'Account no longer exists.' });
    return;
  }

  req.user = user;
  res.locals.user = user;
  next();
};
