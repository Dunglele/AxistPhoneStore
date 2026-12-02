import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { AppError, DEFAULT_LOCATIONS } from '../contracts/types.js';
import { Device, DeviceEvent, Inventory, Order, ReturnRecord } from '../models/operations.models.js';
import type { IDevice, IReturnRecord } from '../models/operations.models.js';
import type { UserDTO } from './user.service.js';
import { fromDecimal128, parseVndBigInt, toDecimal128 } from '../utils/money.js';
import { assertNoDangerousKeys, escapeRegex, normalizeImei } from '../utils/sanitize.js';
import { writeAuditLog } from '../utils/audit.js';

const VN_OFFSET_MS = 7 * 3600_000;

export type ReturnStatus = IReturnRecord['status'];
export type ReturnType = IReturnRecord['type'];

async function withTx<T>(fn: (session: mongoose.ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(
      async () => {
        result = await fn(session);
      },
      {
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
        readPreference: 'primary',
      },
    );
    return result;
  } finally {
    await session.endSession();
  }
}

function genCode(prefix: string): string {
  const vn = new Date(Date.now() + VN_OFFSET_MS);
  const y = vn.getUTCFullYear();
  const m = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const d = String(vn.getUTCDate()).padStart(2, '0');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${y}${m}${d}-${rand}`;
}

export interface ReturnDTO {
  _id: string;
  code: string;
  orderId: string;
  deviceId: string;
  imei?: string;
  sku: string;
  reason: string;
  type: ReturnType;
  status: ReturnStatus;
  inspection?: {
    condition: string;
    passed: boolean;
    notes?: string;
  };
  approvedRefund: string;
  refundPaymentId?: string;
  exchangeOrderId?: string;
  createdBy: string;
  approvedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

function toReturnDTO(doc: Record<string, unknown>): ReturnDTO {
  return {
    _id: String(doc._id),
    code: String(doc.code),
    orderId: String(doc.orderId),
    deviceId: String(doc.deviceId),
    imei: typeof doc.imei === 'string' ? doc.imei : undefined,
    sku: String(doc.sku),
    reason: String(doc.reason),
    type: doc.type as ReturnType,
    status: doc.status as ReturnStatus,
    inspection: doc.inspection as ReturnDTO['inspection'],
    approvedRefund: fromDecimal128(doc.approvedRefund),
    refundPaymentId: doc.refundPaymentId ? String(doc.refundPaymentId) : undefined,
    exchangeOrderId: doc.exchangeOrderId ? String(doc.exchangeOrderId) : undefined,
    createdBy: String(doc.createdBy),
    approvedBy: doc.approvedBy ? String(doc.approvedBy) : undefined,
    createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : undefined,
    updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : undefined,
  };
}

export interface ListReturnsQuery {
  page?: number;
  limit?: number;
  status?: string;
  type?: string;
  orderId?: string;
  deviceId?: string;
  q?: string;
}

export async function listReturns(query: ListReturnsQuery) {
  const page = Math.max(1, query.page ?? 1);
  const limit = Math.min(100, Math.max(1, query.limit ?? 20));
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {};
  if (query.status) filter.status = query.status;
  if (query.type) filter.type = query.type;
  if (query.orderId) {
    if (!mongoose.isValidObjectId(query.orderId)) {
      throw new AppError(400, 'INVALID_ID', 'orderId không hợp lệ.');
    }
    filter.orderId = new mongoose.Types.ObjectId(query.orderId);
  }
  if (query.deviceId) {
    if (!mongoose.isValidObjectId(query.deviceId)) {
      throw new AppError(400, 'INVALID_ID', 'deviceId không hợp lệ.');
    }
    filter.deviceId = new mongoose.Types.ObjectId(query.deviceId);
  }
  if (query.q && query.q.trim()) {
    const rx = new RegExp(escapeRegex(query.q.trim()), 'i');
    filter.$or = [{ code: rx }, { imei: rx }, { sku: rx }, { reason: rx }];
  }

  const [docs, total] = await Promise.all([
    ReturnRecord.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    ReturnRecord.countDocuments(filter),
  ]);

  return {
    data: docs.map((d) => toReturnDTO(d as unknown as Record<string, unknown>)),
    pageInfo: {
      page,
      limit,
      total,
      hasNext: skip + docs.length < total,
      nextCursor: null,
    },
  };
}

export async function getReturnById(id: string): Promise<ReturnDTO> {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, 'INVALID_ID', 'ID phiếu đổi trả không hợp lệ.');
  }
  const doc = await ReturnRecord.findById(id).lean();
  if (!doc) {
    throw new AppError(404, 'RETURN_NOT_FOUND', 'Không tìm thấy phiếu đổi trả.');
  }
  return toReturnDTO(doc as unknown as Record<string, unknown>);
}

export interface CreateReturnInput {
  orderId?: string;
  deviceId?: string;
  imei?: string;
  reason?: string;
  type?: string;
}

export async function createReturn(
  body: CreateReturnInput,
  user: UserDTO,
  requestId?: string,
): Promise<ReturnDTO> {
  assertNoDangerousKeys(body, 3);

  const fieldErrors: Record<string, string> = {};
  if (!body.orderId || !mongoose.isValidObjectId(body.orderId)) {
    fieldErrors.orderId = 'orderId hợp lệ là bắt buộc.';
  }
  if (!body.deviceId && !body.imei) {
    fieldErrors.deviceId = 'Cần cung cấp deviceId hoặc IMEI thiết bị trả hàng.';
  }
  if (body.deviceId && !mongoose.isValidObjectId(body.deviceId)) {
    fieldErrors.deviceId = 'deviceId không hợp lệ.';
  }
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (!reason) {
    fieldErrors.reason = 'Lý do đổi trả là bắt buộc.';
  }
  const returnType: ReturnType = body.type === 'exchange' ? 'exchange' : 'refund';
  if (body.type !== undefined && body.type !== 'refund' && body.type !== 'exchange') {
    fieldErrors.type = 'Loại đổi trả chỉ chấp nhận refund hoặc exchange.';
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Dữ liệu tạo phiếu đổi trả không hợp lệ.', fieldErrors);
  }

  const normalizedImei =
    typeof body.imei === 'string' && body.imei.trim() ? normalizeImei(body.imei) : undefined;
  const now = new Date();

  const created = await withTx(async (session) => {
    // 1. Validate Order status
    const order = await Order.findById(body.orderId).session(session);
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
    }
    if (!['completed', 'delivered_pending_settlement', 'shipped'].includes(order.status)) {
      throw new AppError(
        409,
        'ORDER_NOT_ELIGIBLE_FOR_RETURN',
        `Đơn hàng ở trạng thái "${order.status}" không đủ điều kiện tạo phiếu đổi trả.`,
      );
    }

    // 2. Resolve Device and verify it belongs to order.items[]
    let device: IDevice | null = null;
    if (body.deviceId) {
      device = await Device.findById(body.deviceId).session(session);
    } else if (normalizedImei) {
      device = await Device.findOne({
        $or: [{ imei: normalizedImei }, { identifiers: `imei:${normalizedImei}` }],
      }).session(session);
    }

    if (!device) {
      throw new AppError(404, 'DEVICE_NOT_FOUND', 'Không tìm thấy thiết bị.');
    }

    const belongsToOrder = order.items.some((item) =>
      item.deviceIds.some((dId) => String(dId) === String(device._id)),
    );
    if (!belongsToOrder) {
      throw new AppError(
        422,
        'DEVICE_NOT_IN_ORDER',
        'Thiết bị không thuộc danh sách sản phẩm của đơn hàng này.',
        { deviceId: 'Thiết bị không thuộc đơn hàng.' },
      );
    }

    // 3. Insert ReturnRecord (relies on partial unique index uq_returns_open_device_partial - T24!)
    const code = genCode('RT');
    let retDoc: IReturnRecord;
    try {
      const [inserted] = await ReturnRecord.create(
        [
          {
            code,
            orderId: order._id,
            deviceId: device._id,
            imei: device.imei,
            sku: device.sku,
            reason,
            type: returnType,
            status: 'requested',
            approvedRefund: toDecimal128(0),
            createdBy: new mongoose.Types.ObjectId(user._id),
          },
        ],
        { session },
      );
      retDoc = inserted;
    } catch (err: unknown) {
      const mongoCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? (err as { code?: number }).code
          : undefined;
      if (mongoCode === 11000) {
        throw new AppError(
          409,
          'DUPLICATE_OPEN_RETURN',
          'Thiết bị này đã có một phiếu đổi trả đang mở, không thể tạo thêm.',
        );
      }
      throw err;
    }

    // 4. Verify device is currently sold or shipped, then transition to quarantined (NEVER available/stock - T27!)
    const prevStatus = device.status;
    if (prevStatus !== 'sold' && prevStatus !== 'shipped') {
      throw new AppError(
        409,
        'DEVICE_NOT_RETURNABLE',
        `Thiết bị đang ở trạng thái "${prevStatus}", không thể tiếp nhận trả hàng.`,
      );
    }

    const updatedDevice = await Device.findOneAndUpdate(
      { _id: device._id, status: prevStatus },
      {
        $set: {
          status: 'quarantined',
          locationId: DEFAULT_LOCATIONS.QUARANTINE,
          ownership: 'store',
        },
        $unset: {
          reservedOrderId: '',
          reservationExpiresAt: '',
        },
      },
      { new: true, session },
    );
    if (!updatedDevice) {
      throw new AppError(409, 'DEVICE_STATUS_CONFLICT', 'Trạng thái thiết bị đã thay đổi đồng thời.');
    }

    // 5. Update Inventory: quarantined +1 (and shipped -1 if previously shipped). NEVER increments stock!
    if (prevStatus === 'shipped') {
      const invRes = await Inventory.updateOne(
        { sku: device.sku, branchId: device.branchId, shipped: { $gte: 1 } },
        { $inc: { shipped: -1, quarantined: 1 } },
        { session },
      );
      if (invRes.matchedCount !== 1) {
        throw new AppError(
          409,
          'INVENTORY_INVARIANT_VIOLATION',
          'Số lượng tồn đang giao (shipped) không đủ để chuyển sang cách ly.',
        );
      }
    } else {
      await Inventory.updateOne(
        { sku: device.sku, branchId: device.branchId },
        {
          $inc: { quarantined: 1 },
          $setOnInsert: {
            sku: device.sku,
            productId: device.productId,
            trackingMode: 'serialized',
            branchId: device.branchId,
            stock: 0,
            reserved: 0,
            shipped: 0,
          },
        },
        { upsert: true, session },
      );
    }

    // 6. Append return_received DeviceEvent
    await DeviceEvent.create(
      [
        {
          deviceId: device._id,
          type: 'return_received',
          occurredAt: now,
          actorId: new mongoose.Types.ObjectId(user._id),
          actorName: user.name,
          sourceType: 'return',
          sourceId: String(retDoc._id),
          sourceCode: retDoc.code,
          fromStatus: prevStatus,
          toStatus: 'quarantined',
          branchId: device.branchId,
          locationId: DEFAULT_LOCATIONS.QUARANTINE,
          payload: {
            returnCode: retDoc.code,
            orderId: String(order._id),
            orderCode: order.code,
            reason,
            type: returnType,
          },
        },
      ],
      { session },
    );

    // Link returnId on order without altering immutable order items snapshot
    order.returnId = retDoc._id;
    await order.save({ session });

    await writeAuditLog(
      {
        actorId: user._id,
        action: 'return.create',
        targetType: 'return',
        targetId: String(retDoc._id),
        requestId,
        changedFields: {
          code: retDoc.code,
          orderId: String(order._id),
          deviceId: String(device._id),
          fromDeviceStatus: prevStatus,
          toDeviceStatus: 'quarantined',
        },
      },
      session,
    );

    return retDoc.toObject() as unknown as Record<string, unknown>;
  });

  return toReturnDTO(created);
}

export async function inspectReturn(
  id: string,
  body: { condition?: string; passed?: unknown; notes?: string },
  user: UserDTO,
  requestId?: string,
): Promise<ReturnDTO> {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, 'INVALID_ID', 'ID phiếu đổi trả không hợp lệ.');
  }
  assertNoDangerousKeys(body, 2);

  const condition = typeof body.condition === 'string' ? body.condition.trim() : '';
  const fieldErrors: Record<string, string> = {};
  if (!condition) fieldErrors.condition = 'Mô tả tình trạng máy kiểm tra là bắt buộc.';
  if (typeof body.passed !== 'boolean') fieldErrors.passed = 'Kết quả kiểm tra (passed) phải là boolean.';
  if (Object.keys(fieldErrors).length > 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Thông tin kiểm định hàng trả không hợp lệ.', fieldErrors);
  }

  const updated = await withTx(async (session) => {
    const ret = await ReturnRecord.findById(id).session(session);
    if (!ret) {
      throw new AppError(404, 'RETURN_NOT_FOUND', 'Không tìm thấy phiếu đổi trả.');
    }
    if (ret.status !== 'requested') {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Chỉ có thể kiểm định phiếu đổi trả ở trạng thái "requested" (hiện tại: "${ret.status}").`,
      );
    }

    ret.inspection = {
      condition,
      passed: body.passed as boolean,
      notes: typeof body.notes === 'string' ? body.notes.trim() : undefined,
    };
    ret.status = 'inspected';
    await ret.save({ session });

    await writeAuditLog(
      {
        actorId: user._id,
        action: 'return.inspect',
        targetType: 'return',
        targetId: String(ret._id),
        requestId,
        changedFields: {
          status: 'inspected',
          passed: body.passed,
          condition,
        },
      },
      session,
    );

    return ret.toObject() as unknown as Record<string, unknown>;
  });

  return toReturnDTO(updated);
}

export async function approveReturn(
  id: string,
  body: { approvedRefund?: string | number },
  user: UserDTO,
  requestId?: string,
): Promise<ReturnDTO> {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, 'INVALID_ID', 'ID phiếu đổi trả không hợp lệ.');
  }
  assertNoDangerousKeys(body, 2);

  const updated = await withTx(async (session) => {
    const ret = await ReturnRecord.findById(id).session(session);
    if (!ret) {
      throw new AppError(404, 'RETURN_NOT_FOUND', 'Không tìm thấy phiếu đổi trả.');
    }

    // Maker-checker separation: creator cannot self-approve return/refund!
    if (String(ret.createdBy) === String(user._id)) {
      throw new AppError(
        403,
        'MAKER_CHECKER_VIOLATION',
        'Người lập phiếu đổi trả không được tự phê duyệt phiếu của chính mình.',
      );
    }

    if (!['requested', 'inspected'].includes(ret.status)) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Chỉ có thể phê duyệt phiếu đổi trả ở trạng thái "requested" hoặc "inspected" (hiện tại: "${ret.status}").`,
      );
    }

    const order = await Order.findById(ret.orderId).session(session);
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng liên quan.');
    }

    const rawRefund =
      body.approvedRefund !== undefined && body.approvedRefund !== ''
        ? body.approvedRefund
        : ret.type === 'exchange'
          ? '0'
          : undefined;

    if (rawRefund === undefined) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Số tiền hoàn duyệt (approvedRefund) là bắt buộc.', {
        approvedRefund: 'Vui lòng nhập số tiền hoàn duyệt.',
      });
    }

    const requestedRefund = parseVndBigInt(rawRefund, { field: 'approvedRefund' });
    const captured = parseVndBigInt(fromDecimal128(order.financial.capturedAmount));
    const refunded = parseVndBigInt(fromDecimal128(order.financial.refundedAmount));
    const reserved = parseVndBigInt(fromDecimal128(order.financial.refundReserved));
    const availableCapacity = captured - refunded - reserved;

    if (requestedRefund > availableCapacity) {
      throw new AppError(
        409,
        'REFUND_EXCEEDS_CAPTURED',
        `Số tiền hoàn duyệt (${requestedRefund.toString()} VND) vượt quá hạn mức còn có thể hoàn (${availableCapacity.toString()} VND).`,
      );
    }

    ret.status = 'approved';
    ret.approvedRefund = toDecimal128(requestedRefund);
    ret.approvedBy = new mongoose.Types.ObjectId(user._id);
    await ret.save({ session });

    await writeAuditLog(
      {
        actorId: user._id,
        action: 'return.approve',
        targetType: 'return',
        targetId: String(ret._id),
        requestId,
        changedFields: {
          status: 'approved',
          approvedRefund: requestedRefund.toString(),
        },
      },
      session,
    );

    return ret.toObject() as unknown as Record<string, unknown>;
  });

  return toReturnDTO(updated);
}

export async function rejectReturn(
  id: string,
  body: { reason?: string },
  user: UserDTO,
  requestId?: string,
): Promise<ReturnDTO> {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, 'INVALID_ID', 'ID phiếu đổi trả không hợp lệ.');
  }
  assertNoDangerousKeys(body, 2);

  const updated = await withTx(async (session) => {
    const ret = await ReturnRecord.findById(id).session(session);
    if (!ret) {
      throw new AppError(404, 'RETURN_NOT_FOUND', 'Không tìm thấy phiếu đổi trả.');
    }

    if (!['requested', 'inspected'].includes(ret.status)) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Chỉ có thể từ chối phiếu đổi trả ở trạng thái "requested" hoặc "inspected" (hiện tại: "${ret.status}").`,
      );
    }

    ret.status = 'rejected';
    ret.approvedBy = new mongoose.Types.ObjectId(user._id);
    await ret.save({ session });

    await writeAuditLog(
      {
        actorId: user._id,
        action: 'return.reject',
        targetType: 'return',
        targetId: String(ret._id),
        requestId,
        changedFields: {
          status: 'rejected',
          rejectReason: typeof body.reason === 'string' ? body.reason.trim() : undefined,
        },
      },
      session,
    );

    return ret.toObject() as unknown as Record<string, unknown>;
  });

  return toReturnDTO(updated);
}
