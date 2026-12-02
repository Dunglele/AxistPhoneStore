import crypto from 'node:crypto';
import { AppError } from '../contracts/types.js';
import { IdempotencyKey } from '../models/core.models.js';
function canonicalize(value) {
    if (value === null || value === undefined || typeof value !== 'object') {
        return value;
    }
    if (value instanceof Date) {
        return value.toISOString();
    }
    if (Array.isArray(value)) {
        return value.map(canonicalize);
    }
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
        const v = value[key];
        if (v !== undefined) {
            sorted[key] = canonicalize(v);
        }
    }
    return sorted;
}
export function hashPayload(payload) {
    const canonical = JSON.stringify(canonicalize(payload));
    return crypto.createHash('sha256').update(canonical).digest('hex');
}
export async function checkIdempotency(input, session) {
    const query = IdempotencyKey.findOne({
        actorScope: input.actorScope,
        operation: input.operation,
        key: input.key,
    });
    if (session)
        query.session(session);
    const existing = await query.lean();
    if (!existing) {
        return { hit: false };
    }
    if (existing.payloadHash !== input.payloadHash) {
        throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Khóa Idempotency-Key đã được sử dụng cho một payload khác.', { idempotencyKey: 'Khóa trùng lặp nhưng nội dung yêu cầu khác trước đó.' });
    }
    return {
        hit: true,
        statusCode: existing.statusCode,
        response: existing.response,
    };
}
export async function saveIdempotency(input, session) {
    const ttlMs = (input.ttlHours ?? 24) * 3600_000;
    const expiresAt = new Date(Date.now() + ttlMs);
    try {
        await IdempotencyKey.create([
            {
                actorScope: input.actorScope,
                operation: input.operation,
                key: input.key,
                payloadHash: input.payloadHash,
                statusCode: input.statusCode,
                response: input.response,
                expiresAt,
            },
        ], session ? { session } : undefined);
    }
    catch (err) {
        const code = typeof err === 'object' && err !== null && 'code' in err
            ? err.code
            : undefined;
        if (code === 11000) {
            const check = await checkIdempotency(input, session);
            if (check.hit)
                return;
        }
        throw err;
    }
}
