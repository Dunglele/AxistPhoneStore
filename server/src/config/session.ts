import jwt from 'jsonwebtoken';

const secret = process.env.JWT_SECRET;
if (!secret || Buffer.byteLength(secret) < 32) {
  throw new Error('Set JWT_SECRET to at least 32 random bytes in server/.env');
}
const issuer = 'mern-api';
export const cookieName = 'mern_session';
export const cookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict' as const, path: '/api' };
export const issueToken = (id: string) => jwt.sign({}, secret, { subject: id, issuer, expiresIn: '1h', algorithm: 'HS256' });
export const verifyToken = (token: string) => jwt.verify(token, secret, { issuer, algorithms: ['HS256'] });
