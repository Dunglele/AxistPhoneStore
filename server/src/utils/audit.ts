import type mongoose from 'mongoose';
import { AuditLog } from '../models/core.models.js';

const SENSITIVE_KEY_RE =
  /(password|passwordhash|token|secret|authorization|cookie|jwt|apikey|privatekey)/i;

export function stripSensitiveFields(input: unknown): unknown {
  if (input === null || input === undefined) return input;
  if (Array.isArray(input)) {
    return input.map((item) => stripSensitiveFields(item));
  }
  if (input instanceof Date) return input.toISOString();
  if (typeof input !== 'object') return input;

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (SENSITIVE_KEY_RE.test(key)) {
      continue;
    }
    out[key] = stripSensitiveFields(value);
  }
  return out;
}

export interface AuditLogInput {
  actorId?: string;
  action: string;
  targetType: string;
  targetId: string;
  requestId?: string;
  changedFields?: Record<string, unknown>;
}

export async function writeAuditLog(
  input: AuditLogInput,
  session?: mongoose.ClientSession,
): Promise<void> {
  const sanitized = input.changedFields
    ? (stripSensitiveFields(input.changedFields) as Record<string, unknown>)
    : undefined;

  await AuditLog.create(
    [
      {
        actorId: input.actorId,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId,
        requestId: input.requestId,
        changedFields: sanitized,
        occurredAt: new Date(),
      },
    ],
    session ? { session } : undefined,
  );
}
