import crypto from 'node:crypto';
export const requestIdMiddleware = (req, res, next) => {
    const requestId = `req_${crypto.randomUUID()}`;
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    next();
};
