import mongoose from 'mongoose';
import { rateLimit } from 'express-rate-limit';
const windowMs = 15 * 60_000;
const mode = process.env.LOGIN_LIMIT_STORE || 'memory';
if (!['memory', 'mongo'].includes(mode))
    throw new Error('LOGIN_LIMIT_STORE must be memory or mongo');
function counters() {
    const db = mongoose.connection.db;
    if (!db)
        throw new Error('Login limiter requires a database connection');
    return db.collection('auth_rate_limits');
}
export async function prepareLoginLimit() {
    if (mode === 'mongo')
        await counters().createIndex({ resetTime: 1 }, { expireAfterSeconds: 0 });
}
const store = {
    async increment(key) {
        const expired = { $lte: [{ $ifNull: ['$resetTime', new Date(0)] }, '$$NOW'] };
        const result = await counters().findOneAndUpdate({ _id: key }, [{ $set: {
                    hits: { $cond: [expired, 1, { $add: ['$hits', 1] }] },
                    resetTime: { $cond: [expired, { $add: ['$$NOW', windowMs] }, '$resetTime'] }
                } }], { upsert: true, returnDocument: 'after' });
        if (!result)
            throw new Error('Could not record login attempt');
        return { totalHits: result.hits, resetTime: result.resetTime };
    },
    async decrement(key) {
        await counters().updateOne({ _id: key, hits: { $gt: 0 } }, { $inc: { hits: -1 } });
    },
    async resetKey(key) {
        await counters().deleteOne({ _id: key });
    }
};
export const loginLimit = rateLimit({
    windowMs, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false,
    store: mode === 'mongo' ? store : undefined,
    message: { message: 'Too many attempts. Try again later.' }
});
export const authRateLimit = loginLimit;
