import type { Request, Response, NextFunction } from 'express';
import { registerUser, authenticateUser } from '../services/auth.service.js';
import { cookieName, cookieOptions } from '../config/session.js';
import { AppError } from '../contracts/types.js';
import { assertNoDangerousKeys } from '../utils/sanitize.js';

const COOKIE_MAX_AGE_MS = 8 * 3600_000;

export async function signup(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    assertNoDangerousKeys(req.body ?? {}, 2);
    const { name, email, password } = (req.body ?? {}) as Record<string, unknown>;
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.trim().length > 100 ||
      typeof email !== 'string' ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      typeof password !== 'string' ||
      password.length < 8 ||
      Buffer.byteLength(password) > 72
    ) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Vui lòng kiểm tra thông tin đăng ký. Mật khẩu mới phải từ 8 ký tự trở lên và tối đa 72 byte.',
      );
    }

    const result = await registerUser({
      name: name.trim(),
      email: email.trim(),
      password,
    });
    res.cookie(cookieName, result.token, { ...cookieOptions, maxAge: COOKIE_MAX_AGE_MS });
    res.status(201).json({
      success: true,
      message: 'Đăng ký tài khoản thành công.',
      user: result.user,
      token: result.token,
    });
  } catch (err) {
    next(err);
  }
}

export async function login(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    assertNoDangerousKeys(req.body ?? {}, 2);
    const { email, password } = (req.body ?? {}) as Record<string, unknown>;
    if (
      typeof email !== 'string' ||
      !email.trim() ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      typeof password !== 'string' ||
      !password ||
      Buffer.byteLength(password) > 72
    ) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Định dạng email hoặc mật khẩu không hợp lệ.');
    }

    const result = await authenticateUser({
      email: email.trim(),
      password,
    });
    res.cookie(cookieName, result.token, { ...cookieOptions, maxAge: COOKIE_MAX_AGE_MS });
    res.status(200).json({
      success: true,
      message: 'Đăng nhập thành công.',
      user: result.user,
      token: result.token,
    });
  } catch (err) {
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
