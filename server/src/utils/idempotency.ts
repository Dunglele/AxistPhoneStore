import crypto from 'node:crypto';
import type mongoose from 'mongoose';
import { AppError } from '../contracts/types.js';
import { IdempotencyKey } from '../models/core.models.js';

function canonicalize(value: unknown): unknown {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    const v = (value as Record<string, unknown>)[key];
    if (v !== undefined) {
      sorted[key] = canonicalize(v);
    }
  }
  return sorted;
}

export function hashPayload(payload: unknown): string {
  const canonical = JSON.stringify(canonicalize(payload));
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export interface IdempotencyCheckInput {
  actorScope: string;
  operation: string;
  key: string;
  payloadHash: string;
}

export interface IdempotencyCheckResult {
  hit: boolean;
  statusCode?: number;
  response?: unknown;
}

export async function checkIdempotency(
  input: IdempotencyCheckInput,
  session?: mongoose.ClientSession,
): Promise<IdempotencyCheckResult> {
  const query = IdempotencyKey.findOne({
    actorScope: input.actorScope,
    operation: input.operation,
    key: input.key,
  });
  if (session) query.session(session);
  const existing = await query.lean();

  if (!existing) {
    return { hit: false };
  }

  if (existing.payloadHash !== input.payloadHash) {
    throw new AppError(
      409,
      'IDEMPOTENCY_CONFLICT',
      'Khóa Idempotency-Key đã được sử dụng cho một payload khác.',
      { idempotencyKey: 'Khóa trùng lặp nhưng nội dung yêu cầu khác trước đó.' },
    );
  }

  return {
    hit: true,
    statusCode: existing.statusCode,
    response: existing.response,
  };
}

export interface IdempotencySaveInput extends IdempotencyCheckInput {
  statusCode: number;
  response: unknown;
  ttlHours?: number;
}

export async function saveIdempotency(
  input: IdempotencySaveInput,
  session?: mongoose.ClientSession,
): Promise<void> {
  const ttlMs = (input.ttlHours ?? 24) * 3600_000;
  const expiresAt = new Date(Date.now() + ttlMs);

  try {
    await IdempotencyKey.create(
      [
        {
          actorScope: input.actorScope,
          operation: input.operation,
          key: input.key,
          payloadHash: input.payloadHash,
          statusCode: input.statusCode,
          response: input.response,
          expiresAt,
        },
      ],
      session ? { session } : undefined,
    );
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? (err as { code?: number }).code
        : undefined;
    if (code === 11000) {
      const check = await checkIdempotency(input, session);
      if (check.hit) return;
    }
    throw err;
  }
}
