import jwt from 'jsonwebtoken';
const secret = process.env.JWT_SECRET || process.env.SESSION_SECRET;
if (!secret || Buffer.byteLength(secret) < 32) {
    throw new Error('Set JWT_SECRET (or SESSION_SECRET) to at least 32 random bytes in server/.env');
}
const JWT_SECRET_KEY = secret;
const ISSUER = 'mern-api';
export const cookieName = 'mern_session';
export const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/api',
};
export function issueToken(userId, sessionVersion = 1) {
    return jwt.sign({ sv: sessionVersion }, JWT_SECRET_KEY, {
        subject: userId,
        issuer: ISSUER,
        expiresIn: '8h',
        algorithm: 'HS256',
    });
}
export function verifyToken(token) {
    const decoded = jwt.verify(token, JWT_SECRET_KEY, {
        issuer: ISSUER,
        algorithms: ['HS256'],
    });
    if (typeof decoded !== 'object' || decoded === null) {
        throw new Error('Invalid token payload');
    }
    const raw = decoded;
    const sub = typeof raw.sub === 'string' ? raw.sub : typeof raw.id === 'string' ? raw.id : '';
    const sv = typeof raw.sv === 'number' && Number.isInteger(raw.sv) ? raw.sv : 1;
    return {
        sub,
        sv,
        iss: typeof raw.iss === 'string' ? raw.iss : undefined,
        iat: typeof raw.iat === 'number' ? raw.iat : undefined,
        exp: typeof raw.exp === 'number' ? raw.exp : undefined,
    };
}
