import type { Request, Response, NextFunction } from 'express';
import { registerUser, authenticateUser } from '../services/auth.service.js';
import { cookieName, cookieOptions } from '../config/session.js';

export async function signup(req: Request, res: Response, next: NextFunction): Promise<void> {
  const { name, email, password } = req.body ?? {};
  if (
    typeof name !== 'string' || !name.trim() || name.trim().length > 100 ||
    typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
    typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password) > 72
  ) {
    res.status(400).json({ message: 'Check your account details. New passwords require at least 8 characters and at most 72 bytes.' });
    return;
  }

  try {
    const result = await registerUser({ name: name.trim(), email: email.trim(), password });
    res.cookie(cookieName, result.token, { ...cookieOptions, maxAge: 3600000 });
    res.status(201).json({
      success: true,
      message: 'User registered successfully',
      user: result.user,
      token: result.token
    });
  } catch (err: unknown) {
    if (err && typeof err === 'object') {
      const errorObj = err as { statusCode?: number; code?: number; message?: string };
      if (errorObj.statusCode === 409 || errorObj.code === 11000) {
        res.status(409).json({ message: errorObj.message || 'An account already uses that email.' });
        return;
      }
    }
    next(err);
  }
}

export async function login(req: Request, res: Response, next: NextFunction): Promise<void> {
  const { email, password } = req.body ?? {};
  if (
    typeof email !== 'string' || !email.trim() || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
    typeof password !== 'string' || !password || Buffer.byteLength(password) > 72
  ) {
    res.status(400).json({ message: 'Invalid email or password format.' });
    return;
  }

  try {
    const result = await authenticateUser({ email: email.trim(), password });
    res.cookie(cookieName, result.token, { ...cookieOptions, maxAge: 3600000 });
    res.status(200).json({
      success: true,
      message: 'User logged in successfully',
      user: result.user,
      token: result.token
    });
  } catch (err: unknown) {
    if (err && typeof err === 'object') {
      const errorObj = err as { statusCode?: number; message?: string };
      if (errorObj.statusCode === 401) {
        res.status(401).json({ message: errorObj.message || 'Invalid email or password.' });
        return;
      }
    }
    next(err);
  }
}

export function getMe(req: Request, res: Response): void {
  const user = req.user || res.locals.user;
  res.status(200).json({ success: true, user });
}

export function logout(_req: Request, res: Response): void {
  res.clearCookie(cookieName, cookieOptions);
  res.sendStatus(204);
}

export const authenticate = (isSignup: boolean) => (isSignup ? signup : login);
