import mongoose from 'mongoose';
import { AppError } from '../contracts/types.js';
import { Promotion } from '../models/operations.models.js';
import type { UserDTO } from './user.service.js';
import { writeAuditLog } from '../utils/audit.js';
import { fromDecimal128, parseVndBigInt, toDecimal128 } from '../utils/money.js';
import { assertNoDangerousKeys, escapeRegex, normalizeSku } from '../utils/sanitize.js';

const PROMO_CODE_RE = /^[A-Z0-9][A-Z0-9_-]{1,39}$/;

export interface CreatePromotionInput {
  code: string;
  name: string;
  type: 'fixed' | 'percent';
  value: string | number;
  maxDiscount?: string | number;
  minOrderTotal?: string | number;
  applicableSkus?: string[];
  startAt: string;
  endAt: string;
  quota: number;
  active?: boolean;
}

export interface UpdatePromotionInput {
  name?: string;
  active?: boolean;
  quota?: number;
  startAt?: string;
  endAt?: string;
  maxDiscount?: string | number | null;
  minOrderTotal?: string | number | null;
  applicableSkus?: string[] | null;
}

function isValidObjectId(id: unknown): id is string {
  return typeof id === 'string' && mongoose.Types.ObjectId.isValid(id);
}

function toPromotionDTO(doc: Record<string, unknown>) {
  return {
    _id: String(doc._id),
    code: doc.code as string,
    name: doc.name as string,
    type: doc.type as 'fixed' | 'percent',
    value: fromDecimal128(doc.value),
    maxDiscount:
      doc.maxDiscount !== undefined ? fromDecimal128(doc.maxDiscount) : undefined,
    minOrderTotal:
      doc.minOrderTotal !== undefined ? fromDecimal128(doc.minOrderTotal) : undefined,
    applicableSkus: Array.isArray(doc.applicableSkus) ? doc.applicableSkus : undefined,
    startAt:
      doc.startAt instanceof Date
        ? doc.startAt.toISOString()
        : new Date().toISOString(),
    endAt:
      doc.endAt instanceof Date ? doc.endAt.toISOString() : new Date().toISOString(),
    quota: Number(doc.quota ?? 0),
    reservedCount: Number(doc.reservedCount ?? 0),
    usedCount: Number(doc.usedCount ?? 0),
    active: Boolean(doc.active),
    approvedBy: doc.approvedBy ? String(doc.approvedBy) : undefined,
    createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : undefined,
    updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : undefined,
  };
}

export async function listPromotions(query: {
  page?: unknown;
  limit?: unknown;
  active?: unknown;
  code?: unknown;
  q?: unknown;
}) {
  const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(String(query.limit ?? '20'), 10) || 20),
  );
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {};
  if (query.active === 'true' || query.active === true) {
    filter.active = true;
  } else if (query.active === 'false' || query.active === false) {
    filter.active = false;
  }
  if (typeof query.code === 'string' && query.code.trim()) {
    filter.code = query.code.trim().toUpperCase();
  }
  if (typeof query.q === 'string' && query.q.trim()) {
    const regex = new RegExp(escapeRegex(query.q.trim()), 'i');
    filter.$or = [{ code: regex }, { name: regex }];
  }

  const [docs, total] = await Promise.all([
    Promotion.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Promotion.countDocuments(filter),
  ]);

  return {
    data: docs.map((d) => toPromotionDTO(d as unknown as Record<string, unknown>)),
    pageInfo: {
      page,
      limit,
      total,
      hasNext: skip + docs.length < total,
    },
  };
}

export async function createPromotion(
  input: CreatePromotionInput,
  actor: UserDTO,
  requestId?: string,
) {
  assertNoDangerousKeys(input, 4);

  const fieldErrors: Record<string, string> = {};

  const code = typeof input?.code === 'string' ? input.code.trim().toUpperCase() : '';
  if (!PROMO_CODE_RE.test(code)) {
    fieldErrors.code = 'Mã khuyến mãi gồm 2–40 ký tự chữ hoa, số, dấu "-" hoặc "_".';
  }

  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  if (!name) {
    fieldErrors.name = 'Tên chương trình khuyến mãi là bắt buộc.';
  }

  if (input?.type !== 'fixed' && input?.type !== 'percent') {
    fieldErrors.type = 'Loại khuyến mãi phải là "fixed" hoặc "percent".';
  }

  let valueBigInt = 0n;
  try {
    valueBigInt = parseVndBigInt(input?.value, { field: 'value' });
    if (valueBigInt <= 0n) {
      fieldErrors.value = 'Giá trị giảm giá phải lớn hơn 0.';
    } else if (input?.type === 'percent' && valueBigInt > 100n) {
      fieldErrors.value = 'Phần trăm giảm giá không được vượt quá 100%.';
    }
  } catch {
    fieldErrors.value = 'Giá trị giảm giá phải là số nguyên không âm.';
  }

  const startAt = new Date(input?.startAt);
  const endAt = new Date(input?.endAt);
  if (Number.isNaN(startAt.getTime())) {
    fieldErrors.startAt = 'Thời điểm bắt đầu không hợp lệ.';
  }
  if (Number.isNaN(endAt.getTime())) {
    fieldErrors.endAt = 'Thời điểm kết thúc không hợp lệ.';
  }
  if (!Number.isNaN(startAt.getTime()) && !Number.isNaN(endAt.getTime()) && startAt >= endAt) {
    fieldErrors.endAt = 'Thời điểm kết thúc phải lớn hơn thời điểm bắt đầu (startAt < endAt).';
  }

  const quota = Number(input?.quota);
  if (!Number.isInteger(quota) || quota < 1) {
    fieldErrors.quota = 'Hạn mức lượt dùng (quota) phải là số nguyên >= 1.';
  }

  let maxDiscount: mongoose.Types.Decimal128 | undefined;
  if (input?.maxDiscount !== undefined && input.maxDiscount !== '') {
    try {
      maxDiscount = toDecimal128(input.maxDiscount, { field: 'maxDiscount' });
    } catch {
      fieldErrors.maxDiscount = 'Mức giảm tối đa không hợp lệ.';
    }
  }

  let minOrderTotal: mongoose.Types.Decimal128 | undefined;
  if (input?.minOrderTotal !== undefined && input.minOrderTotal !== '') {
    try {
      minOrderTotal = toDecimal128(input.minOrderTotal, { field: 'minOrderTotal' });
    } catch {
      fieldErrors.minOrderTotal = 'Giá trị đơn hàng tối thiểu không hợp lệ.';
    }
  }

  let applicableSkus: string[] | undefined;
  if (Array.isArray(input?.applicableSkus) && input.applicableSkus.length > 0) {
    try {
      applicableSkus = Array.from(new Set(input.applicableSkus.map((s) => normalizeSku(s))));
    } catch {
      fieldErrors.applicableSkus = 'Danh sách SKU áp dụng chứa mã không hợp lệ.';
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'Thông tin chương trình khuyến mãi không hợp lệ.',
      fieldErrors,
    );
  }

  const actorObjId = new mongoose.Types.ObjectId(actor._id);
  const created = await Promotion.create({
    code,
    name,
    type: input.type,
    value: toDecimal128(valueBigInt),
    ...(maxDiscount !== undefined ? { maxDiscount } : {}),
    ...(minOrderTotal !== undefined ? { minOrderTotal } : {}),
    ...(applicableSkus ? { applicableSkus } : {}),
    startAt,
    endAt,
    quota,
    reservedCount: 0,
    usedCount: 0,
    active: input.active !== false,
    createdBy: actorObjId,
  });

  await writeAuditLog({
    actorId: actor._id,
    action: 'promotion.created',
    targetType: 'promotion',
    targetId: String(created._id),
    requestId,
    changedFields: {
      code,
      type: input.type,
      value: valueBigInt.toString(),
      quota,
    },
  });

  return toPromotionDTO(created.toObject() as unknown as Record<string, unknown>);
}

export async function updatePromotion(
  id: string,
  input: UpdatePromotionInput,
  actor: UserDTO,
  requestId?: string,
) {
  if (!isValidObjectId(id)) {
    throw new AppError(400, 'INVALID_ID', 'Mã khuyến mãi không hợp lệ.');
  }
  assertNoDangerousKeys(input, 4);

  const existing = await Promotion.findById(id);
  if (!existing) {
    throw new AppError(404, 'PROMOTION_NOT_FOUND', 'Không tìm thấy chương trình khuyến mãi.');
  }

  const fieldErrors: Record<string, string> = {};
  const setFields: Record<string, unknown> = {};
  const unsetFields: Record<string, unknown> = {};

  if (input.name !== undefined) {
    const trimmed = typeof input.name === 'string' ? input.name.trim() : '';
    if (!trimmed) fieldErrors.name = 'Tên chương trình khuyến mãi không được để trống.';
    else setFields.name = trimmed;
  }

  if (input.active !== undefined) {
    setFields.active = Boolean(input.active);
  }

  let nextStartAt = existing.startAt;
  let nextEndAt = existing.endAt;
  if (input.startAt !== undefined) {
    const parsed = new Date(input.startAt);
    if (Number.isNaN(parsed.getTime())) fieldErrors.startAt = 'Thời điểm bắt đầu không hợp lệ.';
    else {
      nextStartAt = parsed;
      setFields.startAt = parsed;
    }
  }
  if (input.endAt !== undefined) {
    const parsed = new Date(input.endAt);
    if (Number.isNaN(parsed.getTime())) fieldErrors.endAt = 'Thời điểm kết thúc không hợp lệ.';
    else {
      nextEndAt = parsed;
      setFields.endAt = parsed;
    }
  }
  if (nextStartAt >= nextEndAt) {
    fieldErrors.endAt = 'Thời điểm kết thúc phải lớn hơn thời điểm bắt đầu.';
  }

  if (input.quota !== undefined) {
    const quota = Number(input.quota);
    const allocated = existing.reservedCount + existing.usedCount;
    if (!Number.isInteger(quota) || quota < 1) {
      fieldErrors.quota = 'Hạn mức (quota) phải là số nguyên >= 1.';
    } else if (quota < allocated) {
      fieldErrors.quota = `Hạn mức mới (${quota}) không thể nhỏ hơn số lượt đã giữ/đã dùng (${allocated}).`;
    } else {
      setFields.quota = quota;
    }
  }

  if (input.maxDiscount !== undefined) {
    if (input.maxDiscount === null || input.maxDiscount === '') {
      unsetFields.maxDiscount = '';
    } else {
      try {
        setFields.maxDiscount = toDecimal128(input.maxDiscount, { field: 'maxDiscount' });
      } catch {
        fieldErrors.maxDiscount = 'Mức giảm tối đa không hợp lệ.';
      }
    }
  }

  if (input.minOrderTotal !== undefined) {
    if (input.minOrderTotal === null || input.minOrderTotal === '') {
      unsetFields.minOrderTotal = '';
    } else {
      try {
        setFields.minOrderTotal = toDecimal128(input.minOrderTotal, { field: 'minOrderTotal' });
      } catch {
        fieldErrors.minOrderTotal = 'Giá trị đơn tối thiểu không hợp lệ.';
      }
    }
  }

  if (input.applicableSkus !== undefined) {
    if (input.applicableSkus === null || (Array.isArray(input.applicableSkus) && input.applicableSkus.length === 0)) {
      unsetFields.applicableSkus = '';
    } else if (Array.isArray(input.applicableSkus)) {
      try {
        setFields.applicableSkus = Array.from(
          new Set(input.applicableSkus.map((s) => normalizeSku(s))),
        );
      } catch {
        fieldErrors.applicableSkus = 'Danh sách SKU áp dụng chứa mã không hợp lệ.';
      }
    } else {
      fieldErrors.applicableSkus = 'applicableSkus phải là mảng SKU.';
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Dữ liệu cập nhật khuyến mãi không hợp lệ.', fieldErrors);
  }

  const updateOp: Record<string, unknown> = {};
  if (Object.keys(setFields).length > 0) updateOp.$set = setFields;
  if (Object.keys(unsetFields).length > 0) updateOp.$unset = unsetFields;

  const updated =
    Object.keys(updateOp).length > 0
      ? await Promotion.findByIdAndUpdate(existing._id, updateOp, {
          returnDocument: 'after',
        }).lean()
      : existing.toObject();

  await writeAuditLog({
    actorId: actor._id,
    action: 'promotion.updated',
    targetType: 'promotion',
    targetId: String(existing._id),
    requestId,
    changedFields: {
      code: existing.code,
      updatedKeys: [...Object.keys(setFields), ...Object.keys(unsetFields)],
    },
  });

  return toPromotionDTO(updated as unknown as Record<string, unknown>);
}
