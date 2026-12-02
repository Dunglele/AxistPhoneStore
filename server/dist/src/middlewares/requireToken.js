import { cookieName, verifyToken } from '../config/session.js';
import { getUserById } from '../services/user.service.js';
import { AppError } from '../contracts/types.js';
function extractToken(req) {
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
        const t = authHeader.slice(7).trim();
        if (t)
            return t;
    }
    const cookie = (req.headers.cookie || '')
        .split(';')
        .map((value) => value.trim())
        .find((value) => value.startsWith(`${cookieName}=`));
    if (cookie) {
        const val = cookie.slice(cookieName.length + 1).trim();
        if (val)
            return val;
    }
    return null;
}
export const requireToken = async (req, res, next) => {
    try {
        const token = extractToken(req);
        if (!token) {
            throw new AppError(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập để tiếp tục.');
        }
        let subject;
        let tokenSessionVersion;
        try {
            const payload = verifyToken(token);
            if (!payload.sub || !/^[a-f0-9]{24}$/i.test(payload.sub)) {
                throw new Error('Invalid subject');
            }
            subject = payload.sub;
            tokenSessionVersion = payload.sv;
        }
        catch {
            throw new AppError(401, 'INVALID_SESSION', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
        }
        const user = await getUserById(subject);
        if (!user) {
            throw new AppError(401, 'ACCOUNT_NOT_FOUND', 'Tài khoản không còn tồn tại.');
        }
        if (!user.active) {
            throw new AppError(401, 'ACCOUNT_INACTIVE', 'Tài khoản đã bị khóa. Phiên đăng nhập đã bị thu hồi.');
        }
        if (tokenSessionVersion !== user.sessionVersion) {
            throw new AppError(401, 'SESSION_REVOKED', 'Quyền hạn hoặc tài khoản đã thay đổi. Vui lòng đăng nhập lại.');
        }
        req.user = user;
        res.locals.user = user;
        next();
    }
    catch (err) {
        next(err);
    }
};
export const optionalToken = async (req, res, next) => {
    const token = extractToken(req);
    if (!token) {
        next();
        return;
    }
    try {
        const payload = verifyToken(token);
        if (payload.sub && /^[a-f0-9]{24}$/i.test(payload.sub)) {
            const user = await getUserById(payload.sub);
            if (user && user.active && payload.sv === user.sessionVersion) {
                req.user = user;
                res.locals.user = user;
            }
        }
    }
    catch {
        // Ignore invalid optional tokens on public endpoints
    }
    next();
};
