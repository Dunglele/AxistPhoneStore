import mongoose from 'mongoose';
import { AppError, DEFAULT_BRANCH_ID } from '../contracts/types.js';
import { User } from '../models/user.model.js';
import { ShiftClosing } from '../models/operations.models.js';
import type { UserDTO } from './user.service.js';
import { writeAuditLog } from '../utils/audit.js';
import { generateDocCode } from '../utils/codeGen.js';
import { fromDecimal128, parseVndBigInt, toDecimal128 } from '../utils/money.js';
import { assertNoDangerousKeys } from '../utils/sanitize.js';
import { runInTransaction } from '../utils/transaction.js';

export interface OpenShiftInput {
  branchId?: string;
  openingCash?: string | number;
}

export interface CloseShiftInput {
  actualCash: string | number;
  discrepancyReason?: string;
}

function isValidObjectId(id: unknown): id is string {
  return typeof id === 'string' && mongoose.Types.ObjectId.isValid(id);
}

function toShiftDTO(doc: Record<string, unknown>, cashierName?: string) {
  return {
    _id: String(doc._id),
    code: doc.code as string,
    branchId: doc.branchId as string,
    cashierId: String(doc.cashierId),
    cashierName,
    status: doc.status as 'open' | 'closed' | 'approved',
    openedAt:
      doc.openedAt instanceof Date
        ? doc.openedAt.toISOString()
        : new Date().toISOString(),
    closedAt: doc.closedAt instanceof Date ? doc.closedAt.toISOString() : undefined,
    openingCash: fromDecimal128(doc.openingCash),
    expectedCash: fromDecimal128(doc.expectedCash),
    actualCash:
      doc.actualCash !== undefined ? fromDecimal128(doc.actualCash) : undefined,
    cashCaptured: fromDecimal128(doc.cashCaptured),
    transferCaptured: fromDecimal128(doc.transferCaptured),
    cashRefunded: fromDecimal128(doc.cashRefunded),
    discrepancy:
      doc.discrepancy !== undefined ? fromDecimal128(doc.discrepancy) : undefined,
    discrepancyReason: doc.discrepancyReason as string | undefined,
    approvedBy: doc.approvedBy ? String(doc.approvedBy) : undefined,
    formulaVersion: Number(doc.formulaVersion ?? 1),
  };
}

export async function listShifts(query: {
  page?: unknown;
  limit?: unknown;
  status?: unknown;
  branchId?: unknown;
  cashierId?: unknown;
}) {
  const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(String(query.limit ?? '20'), 10) || 20),
  );
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {};
  if (query.status === 'open' || query.status === 'closed' || query.status === 'approved') {
    filter.status = query.status;
  }
  if (typeof query.branchId === 'string' && query.branchId.trim()) {
    filter.branchId = query.branchId.trim().toUpperCase();
  }
  if (isValidObjectId(query.cashierId)) {
    filter.cashierId = new mongoose.Types.ObjectId(query.cashierId);
  }

  const [docs, total] = await Promise.all([
    ShiftClosing.find(filter)
      .sort({ openedAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    ShiftClosing.countDocuments(filter),
  ]);

  const cashierIds = Array.from(new Set(docs.map((d) => String(d.cashierId))));
  const users =
    cashierIds.length > 0
      ? await User.find({ _id: { $in: cashierIds } })
          .select('_id name')
          .lean()
      : [];
  const nameMap = new Map(users.map((u) => [String(u._id), u.name]));

  return {
    data: docs.map((d) =>
      toShiftDTO(
        d as unknown as Record<string, unknown>,
        nameMap.get(String(d.cashierId)),
      ),
    ),
    pageInfo: {
      page,
      limit,
      total,
      hasNext: skip + docs.length < total,
    },
  };
}

export async function getCurrentShift(user: UserDTO, branchIdRaw?: unknown) {
  const branchId =
    typeof branchIdRaw === 'string' && branchIdRaw.trim()
      ? branchIdRaw.trim().toUpperCase()
      : DEFAULT_BRANCH_ID;

  // Prefer user's own open shift, otherwise active branch open shift (for POS sales staff)
  let doc = await ShiftClosing.findOne({
    cashierId: new mongoose.Types.ObjectId(user._id),
    branchId,
    status: 'open',
  })
    .sort({ openedAt: -1 })
    .lean();

  if (!doc) {
    doc = await ShiftClosing.findOne({ branchId, status: 'open' })
      .sort({ openedAt: -1 })
      .lean();
  }

  if (!doc) return null;

  const cashier = await User.findById(doc.cashierId).select('name').lean();
  return toShiftDTO(doc as unknown as Record<string, unknown>, cashier?.name);
}

export async function openShift(
  input: OpenShiftInput,
  actor: UserDTO,
  requestId?: string,
) {
  assertNoDangerousKeys(input, 3);

  const branchId =
    typeof input?.branchId === 'string' && input.branchId.trim()
      ? input.branchId.trim().toUpperCase()
      : DEFAULT_BRANCH_ID;

  const openingCash =
    input?.openingCash !== undefined
      ? parseVndBigInt(input.openingCash, { field: 'openingCash' })
      : 0n;

  const actorObjId = new mongoose.Types.ObjectId(actor._id);

  const shift = await runInTransaction(async (session) => {
    // Enforce 1 open shift per cashier per branch
    const existingOpen = await ShiftClosing.findOne({
      cashierId: actorObjId,
      branchId,
      status: 'open',
    })
      .session(session)
      .lean();

    if (existingOpen) {
      throw new AppError(
        409,
        'SHIFT_ALREADY_OPEN',
        `Thu ngân đã có ca đang mở (${existingOpen.code}) tại chi nhánh ${branchId}. Vui lòng chốt ca hiện tại trước khi mở ca mới.`,
      );
    }

    const [created] = await ShiftClosing.create(
      [
        {
          code: generateDocCode('SHIFT'),
          branchId,
          cashierId: actorObjId,
          status: 'open',
          openedAt: new Date(),
          openingCash: toDecimal128(openingCash),
          expectedCash: toDecimal128(openingCash),
          cashCaptured: toDecimal128(0),
          transferCaptured: toDecimal128(0),
          cashRefunded: toDecimal128(0),
          formulaVersion: 1,
        },
      ],
      { session },
    );

    await writeAuditLog(
      {
        actorId: actor._id,
        action: 'shift.opened',
        targetType: 'shift_closing',
        targetId: String(created._id),
        requestId,
        changedFields: {
          code: created.code,
          branchId,
          openingCash: openingCash.toString(),
        },
      },
      session,
    );

    return created;
  });

  return toShiftDTO(shift.toObject() as unknown as Record<string, unknown>, actor.name);
}

export async function closeShift(
  shiftId: string,
  input: CloseShiftInput,
  actor: UserDTO,
  requestId?: string,
) {
  if (!isValidObjectId(shiftId)) {
    throw new AppError(400, 'INVALID_ID', 'Mã ca bán hàng không hợp lệ.');
  }
  assertNoDangerousKeys(input, 3);

  if (input?.actualCash === undefined) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Bắt buộc nhập tiền mặt thực đếm cuối ca.', {
      actualCash: 'Tiền mặt thực đếm là bắt buộc.',
    });
  }

  const actualCash = parseVndBigInt(input.actualCash, { field: 'actualCash' });
  const discrepancyReason =
    typeof input.discrepancyReason === 'string' && input.discrepancyReason.trim()
      ? input.discrepancyReason.trim()
      : undefined;

  const updated = await runInTransaction(async (session) => {
    const shift = await ShiftClosing.findById(shiftId).session(session);
    if (!shift) {
      throw new AppError(404, 'SHIFT_NOT_FOUND', 'Không tìm thấy ca bán hàng.');
    }
    if (shift.status !== 'open') {
      throw new AppError(
        409,
        'SHIFT_NOT_OPEN',
        `Chỉ có thể chốt ca đang ở trạng thái mở (hiện tại: ${shift.status}).`,
      );
    }

    const openingCash = parseVndBigInt(fromDecimal128(shift.openingCash));
    const cashCaptured = parseVndBigInt(fromDecimal128(shift.cashCaptured));
    const cashRefunded = parseVndBigInt(fromDecimal128(shift.cashRefunded));
    const expectedCash = openingCash + cashCaptured - cashRefunded;
    const discrepancy = actualCash - expectedCash;

    if (discrepancy !== 0n && !discrepancyReason) {
      throw new AppError(
        422,
        'DISCREPANCY_REASON_REQUIRED',
        `Phát sinh chênh lệch tiền mặt (${discrepancy.toString()}đ). Bắt buộc nhập lý do chênh lệch.`,
        { discrepancyReason: 'Bắt buộc nhập lý do khi tiền mặt thực đếm lệch với kỳ vọng.' },
      );
    }

    const now = new Date();
    const closedShift = await ShiftClosing.findOneAndUpdate(
      { _id: shift._id, status: 'open' },
      {
        $set: {
          status: 'closed',
          closedAt: now,
          expectedCash: toDecimal128(expectedCash, { allowNegative: true }),
          actualCash: toDecimal128(actualCash),
          discrepancy: toDecimal128(discrepancy, { allowNegative: true }),
          ...(discrepancyReason ? { discrepancyReason } : {}),
        },
      },
      { session, returnDocument: 'after' },
    );

    if (!closedShift) {
      throw new AppError(409, 'SHIFT_NOT_OPEN', 'Ca bán hàng đã được chốt trước đó.');
    }

    await writeAuditLog(
      {
        actorId: actor._id,
        action: 'shift.closed',
        targetType: 'shift_closing',
        targetId: String(shift._id),
        requestId,
        changedFields: {
          code: shift.code,
          expectedCash: expectedCash.toString(),
          actualCash: actualCash.toString(),
          discrepancy: discrepancy.toString(),
          discrepancyReason,
        },
      },
      session,
    );

    return closedShift;
  });

  const cashier = await User.findById(updated.cashierId).select('name').lean();
  return toShiftDTO(updated.toObject() as unknown as Record<string, unknown>, cashier?.name);
}

export async function approveShift(
  shiftId: string,
  actor: UserDTO,
  requestId?: string,
) {
  if (!isValidObjectId(shiftId)) {
    throw new AppError(400, 'INVALID_ID', 'Mã ca bán hàng không hợp lệ.');
  }

  const actorObjId = new mongoose.Types.ObjectId(actor._id);

  const updated = await runInTransaction(async (session) => {
    const shift = await ShiftClosing.findById(shiftId).session(session);
    if (!shift) {
      throw new AppError(404, 'SHIFT_NOT_FOUND', 'Không tìm thấy ca bán hàng.');
    }

    // Strict maker-checker: cashier cannot approve their own shift closing
    if (String(shift.cashierId) === String(actor._id)) {
      throw new AppError(
        403,
        'SELF_APPROVAL_FORBIDDEN',
        'Thu ngân không được tự phê duyệt biên bản chốt ca của chính mình.',
      );
    }

    if (shift.status !== 'closed') {
      throw new AppError(
        409,
        'SHIFT_NOT_CLOSED',
        `Chỉ có thể phê duyệt ca ở trạng thái đã chốt (hiện tại: ${shift.status}).`,
      );
    }

    const approvedShift = await ShiftClosing.findOneAndUpdate(
      { _id: shift._id, status: 'closed', cashierId: { $ne: actorObjId } },
      { $set: { status: 'approved', approvedBy: actorObjId } },
      { session, returnDocument: 'after' },
    );

    if (!approvedShift) {
      throw new AppError(409, 'SHIFT_APPROVAL_CONFLICT', 'Ca bán hàng đã thay đổi trạng thái.');
    }

    await writeAuditLog(
      {
        actorId: actor._id,
        action: 'shift.approved',
        targetType: 'shift_closing',
        targetId: String(shift._id),
        requestId,
        changedFields: {
          code: shift.code,
          status: 'approved',
          approvedBy: actor._id,
        },
      },
      session,
    );

    return approvedShift;
  });

  const cashier = await User.findById(updated.cashierId).select('name').lean();
  return toShiftDTO(updated.toObject() as unknown as Record<string, unknown>, cashier?.name);
}
