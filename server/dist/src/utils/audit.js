import { AuditLog } from '../models/core.models.js';
const SENSITIVE_KEY_RE = /(password|passwordhash|token|secret|authorization|cookie|jwt|apikey|privatekey)/i;
export function stripSensitiveFields(input) {
    if (input === null || input === undefined)
        return input;
    if (Array.isArray(input)) {
        return input.map((item) => stripSensitiveFields(item));
    }
    if (input instanceof Date)
        return input.toISOString();
    if (typeof input !== 'object')
        return input;
    const out = {};
    for (const [key, value] of Object.entries(input)) {
        if (SENSITIVE_KEY_RE.test(key)) {
            continue;
        }
        out[key] = stripSensitiveFields(value);
    }
    return out;
}
export async function writeAuditLog(input, session) {
    const sanitized = input.changedFields
        ? stripSensitiveFields(input.changedFields)
        : undefined;
    await AuditLog.create([
        {
            actorId: input.actorId,
            action: input.action,
            targetType: input.targetType,
            targetId: input.targetId,
            requestId: input.requestId,
            changedFields: sanitized,
            occurredAt: new Date(),
        },
    ], session ? { session } : undefined);
}
