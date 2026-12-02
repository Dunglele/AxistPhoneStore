import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { AppError } from '../contracts/types.js';
import { Product } from '../models/core.models.js';
import { Device, DeviceEvent, Order, Warranty } from '../models/operations.models.js';
import type { IDevice, IOrder, IWarranty } from '../models/operations.models.js';
import type { UserDTO } from './user.service.js';
import { fromDecimal128, toDecimal128 } from '../utils/money.js';
import { assertNoDangerousKeys, escapeRegex, normalizeImei } from '../utils/sanitize.js';
import { writeAuditLog } from '../utils/audit.js';

const VN_OFFSET_MS = 7 * 3600_000;

export type WarrantyStatus = IWarranty['status'];

const ALLOWED_WARRANTY_TRANSITIONS: Record<WarrantyStatus, readonly WarrantyStatus[]> = {
  received: ['diagnosing', 'rejected'],
  diagnosing: [
    'waiting_customer_approval',
    'repairing',
    'sent_to_brand',
    'ready_for_pickup',
    'rejected',
  ],
  waiting_customer_approval: ['repairing', 'sent_to_brand', 'ready_for_pickup', 'rejected'],
  repairing: ['ready_for_pickup', 'sent_to_brand', 'completed', 'rejected'],
  sent_to_brand: ['ready_for_pickup', 'repairing', 'completed', 'rejected'],
  ready_for_pickup: ['completed', 'rejected'],
  completed: [],
  rejected: [],
};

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

/**
 * Adds calendar months in Asia/Ho_Chi_Minh (+07:00), clamping month-end days
 * (e.g., Jan 31 + 1 month -> Feb 28/29 instead of overflowing into March).
 */
export function addCalendarMonthsVn(baseDate: Date, months: number): Date {
  const vnMs = baseDate.getTime() + VN_OFFSET_MS;
  const vn = new Date(vnMs);
  const year = vn.getUTCFullYear();
  const month = vn.getUTCMonth();
  const day = vn.getUTCDate();
  const hours = vn.getUTCHours();
  const minutes = vn.getUTCMinutes();
  const seconds = vn.getUTCSeconds();
  const ms = vn.getUTCMilliseconds();

  const totalMonths = year * 12 + month + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDay);

  return new Date(
    Date.UTC(targetYear, targetMonth, clampedDay, hours, minutes, seconds, ms) - VN_OFFSET_MS,
  );
}

export interface WarrantyDTO {
  _id: string;
  code: string;
  deviceId: string;
  imei?: string;
  sku: string;
  productName?: string;
  customerId?: string;
  customerName: string;
  customerPhone: string;
  orderId?: string;
  orderCode?: string;
  inWarranty: boolean;
  warrantyExpiresAt?: string;
  status: WarrantyStatus;
  custodyStatus: 'store_custody' | 'returned_to_customer';
  issueDescription: string;
  accessories: string[];
  diagnosis?: string;
  estimatedFee?: string;
  approvedFee?: string;
  resolutionNotes?: string;
  replacementImei?: string;
  receivedBy?: string;
  technicianId?: string;
  handedOverAt?: string;
  allowedNextStatuses: readonly WarrantyStatus[];
  createdAt?: string;
  updatedAt?: string;
}

function toWarrantyDTO(doc: Record<string, unknown>): WarrantyDTO {
  const status = doc.status as WarrantyStatus;
  return {
    _id: String(doc._id),
    code: String(doc.code),
    deviceId: String(doc.deviceId),
    imei: typeof doc.imei === 'string' ? doc.imei : undefined,
    sku: String(doc.sku),
    productName: typeof doc.productName === 'string' ? doc.productName : undefined,
    customerId: doc.customerId ? String(doc.customerId) : undefined,
    customerName: String(doc.customerName),
    customerPhone: String(doc.customerPhone),
    orderId: doc.orderId ? String(doc.orderId) : undefined,
    orderCode: typeof doc.orderCode === 'string' ? doc.orderCode : undefined,
    inWarranty: Boolean(doc.inWarranty),
    warrantyExpiresAt:
      doc.warrantyExpiresAt instanceof Date ? doc.warrantyExpiresAt.toISOString() : undefined,
    status,
    custodyStatus: (doc.custodyStatus as 'store_custody' | 'returned_to_customer') ?? 'store_custody',
    issueDescription: String(doc.issueDescription),
    accessories: Array.isArray(doc.accessories) ? (doc.accessories as string[]) : [],
    diagnosis: typeof doc.diagnosis === 'string' ? doc.diagnosis : undefined,
    estimatedFee:
      doc.estimatedFee !== undefined && doc.estimatedFee !== null
        ? fromDecimal128(doc.estimatedFee)
        : undefined,
    approvedFee:
      doc.approvedFee !== undefined && doc.approvedFee !== null
        ? fromDecimal128(doc.approvedFee)
        : undefined,
    resolutionNotes: typeof doc.resolutionNotes === 'string' ? doc.resolutionNotes : undefined,
    replacementImei: typeof doc.replacementImei === 'string' ? doc.replacementImei : undefined,
    receivedBy: doc.receivedBy ? String(doc.receivedBy) : undefined,
    technicianId: doc.technicianId ? String(doc.technicianId) : undefined,
    handedOverAt: doc.handedOverAt instanceof Date ? doc.handedOverAt.toISOString() : undefined,
    allowedNextStatuses: ALLOWED_WARRANTY_TRANSITIONS[status] ?? [],
    createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : undefined,
    updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : undefined,
  };
}

export interface ListWarrantiesQuery {
  page?: number;
  limit?: number;
  status?: string;
  inWarranty?: string;
  imei?: string;
  deviceId?: string;
  customerId?: string;
  q?: string;
}

export async function listWarranties(query: ListWarrantiesQuery) {
  const page = Math.max(1, query.page ?? 1);
  const limit = Math.min(100, Math.max(1, query.limit ?? 20));
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {};
  if (query.status) {
    filter.status = query.status;
  }
  if (query.inWarranty === 'true' || query.inWarranty === 'false') {
    filter.inWarranty = query.inWarranty === 'true';
  }
  if (query.imei) {
    filter.imei = query.imei.replace(/[\s-]+/g, '').trim();
  }
  if (query.deviceId) {
    if (!mongoose.isValidObjectId(query.deviceId)) {
      throw new AppError(400, 'INVALID_ID', 'deviceId không hợp lệ.');
    }
    filter.deviceId = new mongoose.Types.ObjectId(query.deviceId);
  }
  if (query.customerId) {
    if (!mongoose.isValidObjectId(query.customerId)) {
      throw new AppError(400, 'INVALID_ID', 'customerId không hợp lệ.');
    }
    filter.customerId = new mongoose.Types.ObjectId(query.customerId);
  }
  if (query.q && query.q.trim()) {
    const rx = new RegExp(escapeRegex(query.q.trim()), 'i');
    filter.$or = [
      { code: rx },
      { imei: rx },
      { sku: rx },
      { customerName: rx },
      { customerPhone: rx },
      { orderCode: rx },
    ];
  }

  const [docs, total] = await Promise.all([
    Warranty.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    Warranty.countDocuments(filter),
  ]);

  return {
    data: docs.map((d) => toWarrantyDTO(d as unknown as Record<string, unknown>)),
    pageInfo: {
      page,
      limit,
      total,
      hasNext: skip + docs.length < total,
      nextCursor: null,
    },
  };
}

export async function listMyWarranties(user: UserDTO, query: { page?: number; limit?: number; status?: string }) {
  const page = Math.max(1, query.page ?? 1);
  const limit = Math.min(100, Math.max(1, query.limit ?? 20));
  const skip = (page - 1) * limit;

  if (!user.customerId || !mongoose.isValidObjectId(user.customerId)) {
    return {
      data: [] as WarrantyDTO[],
      pageInfo: { page, limit, total: 0, hasNext: false, nextCursor: null },
    };
  }

  const filter: Record<string, unknown> = {
    customerId: new mongoose.Types.ObjectId(user.customerId),
  };
  if (query.status) {
    filter.status = query.status;
  }

  const [docs, total] = await Promise.all([
    Warranty.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    Warranty.countDocuments(filter),
  ]);

  return {
    data: docs.map((d) => toWarrantyDTO(d as unknown as Record<string, unknown>)),
    pageInfo: {
      page,
      limit,
      total,
      hasNext: skip + docs.length < total,
      nextCursor: null,
    },
  };
}

export async function getWarrantyById(id: string, user: UserDTO, canReadAny: boolean): Promise<WarrantyDTO> {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, 'INVALID_ID', 'ID phiếu bảo hành không hợp lệ.');
  }

  const doc = await Warranty.findById(id).lean();
  if (!doc) {
    throw new AppError(404, 'WARRANTY_NOT_FOUND', 'Không tìm thấy phiếu bảo hành.');
  }

  const isOwner = Boolean(user.customerId && doc.customerId && String(doc.customerId) === user.customerId);
  if (!canReadAny && !isOwner) {
    throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem phiếu bảo hành này.');
  }

  return toWarrantyDTO(doc as unknown as Record<string, unknown>);
}

export interface CreateWarrantyInput {
  deviceId?: string;
  imei?: string;
  orderId?: string;
  issueDescription?: string;
  accessories?: unknown;
  customerName?: string;
  customerPhone?: string;
}

export async function createWarranty(
  body: CreateWarrantyInput,
  user: UserDTO,
  requestId?: string,
): Promise<WarrantyDTO> {
  assertNoDangerousKeys(body, 3);

  const issueDescription = typeof body.issueDescription === 'string' ? body.issueDescription.trim() : '';
  if (!issueDescription) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Mô tả lỗi bảo hành là bắt buộc.', {
      issueDescription: 'Vui lòng nhập mô tả lỗi.',
    });
  }

  const accessories: string[] = [];
  if (body.accessories !== undefined) {
    if (!Array.isArray(body.accessories)) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Danh sách phụ kiện kèm theo phải là mảng.', {
        accessories: 'accessories phải là mảng chuỗi.',
      });
    }
    for (const item of body.accessories) {
      if (typeof item === 'string' && item.trim()) {
        accessories.push(item.trim());
      }
    }
  }

  if (!body.deviceId && !body.imei) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Cần cung cấp deviceId hoặc IMEI thiết bị.', {
      imei: 'Vui lòng cung cấp deviceId hoặc IMEI.',
    });
  }

  let normalizedImei: string | undefined;
  if (typeof body.imei === 'string' && body.imei.trim()) {
    normalizedImei = normalizeImei(body.imei);
  }
  if (body.deviceId && !mongoose.isValidObjectId(body.deviceId)) {
    throw new AppError(400, 'INVALID_ID', 'deviceId không hợp lệ.');
  }
  if (body.orderId && !mongoose.isValidObjectId(body.orderId)) {
    throw new AppError(400, 'INVALID_ID', 'orderId không hợp lệ.');
  }

  const now = new Date();

  const created = await withTx(async (session) => {
    // 1. Lookup Device (READ-ONLY: NEVER mutates device.ownership, device.status, or inventory!)
    let device: IDevice | null = null;
    if (body.deviceId) {
      device = await Device.findById(body.deviceId).session(session);
    } else if (normalizedImei) {
      device = await Device.findOne({
        $or: [{ imei: normalizedImei }, { identifiers: `imei:${normalizedImei}` }],
      }).session(session);
    }

    if (!device) {
      throw new AppError(404, 'DEVICE_NOT_FOUND', 'Không tìm thấy thiết bị theo IMEI/ID đã cung cấp.');
    }

    // 2. Lookup Order to obtain exact sale snapshot (warrantyMonths, fulfilledAt/soldAt, customer)
    const targetOrderId = device.soldOrderId
      ? device.soldOrderId
      : body.orderId
        ? new mongoose.Types.ObjectId(body.orderId)
        : undefined;

    let order: IOrder | null = null;
    if (targetOrderId) {
      order = await Order.findById(targetOrderId).session(session);
    } else if (body.orderId) {
      order = await Order.findById(body.orderId).session(session);
    }

    // Find matched order item snapshot (NEVER read current catalog warrantyMonths - N05!)
    const matchedItem = order?.items.find((it) =>
      it.deviceIds.some((dId) => String(dId) === String(device._id)),
    ) ?? order?.items.find((it) => it.sku === device.sku);

    let warrantyExpiresAt: Date | undefined;
    let warrantyMonthsSnapshot: number | undefined;

    if (order && matchedItem) {
      warrantyMonthsSnapshot = matchedItem.warrantyMonths;
      const saleStartDate = order.fulfilledAt ?? device.soldAt ?? order.createdAt ?? now;
      warrantyExpiresAt = addCalendarMonthsVn(saleStartDate, matchedItem.warrantyMonths);
    } else if (device.warrantyExpiresAt instanceof Date) {
      warrantyExpiresAt = device.warrantyExpiresAt;
    }

    const inWarranty = Boolean(warrantyExpiresAt && now.getTime() <= warrantyExpiresAt.getTime());

    const customerName =
      (typeof body.customerName === 'string' && body.customerName.trim()) ||
      order?.customerName ||
      '';
    const customerPhone =
      (typeof body.customerPhone === 'string' && body.customerPhone.trim()) ||
      order?.customerPhone ||
      '';

    if (!customerName || !customerPhone) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'Thiếu thông tin tên hoặc số điện thoại khách hàng gửi bảo hành.',
        {
          ...(customerName ? {} : { customerName: 'Tên khách hàng là bắt buộc.' }),
          ...(customerPhone ? {} : { customerPhone: 'Số điện thoại khách hàng là bắt buộc.' }),
        },
      );
    }

    let productName = matchedItem?.productName;
    if (!productName) {
      const prod = await Product.findById(device.productId).select('name').session(session).lean();
      if (prod?.name) productName = prod.name;
    }

    const code = genCode('BH');
    const [warranty] = await Warranty.create(
      [
        {
          code,
          deviceId: device._id,
          imei: device.imei,
          sku: device.sku,
          productName,
          customerId: order?.customerId,
          customerName,
          customerPhone,
          orderId: order?._id,
          orderCode: order?.code,
          inWarranty,
          warrantyExpiresAt,
          status: 'received',
          custodyStatus: 'store_custody',
          issueDescription,
          accessories,
          receivedBy: new mongoose.Types.ObjectId(user._id),
        },
      ],
      { session },
    );

    // 3. Append warranty_in event (device status & ownership remain UNCHANGED - T28, N05!)
    await DeviceEvent.create(
      [
        {
          deviceId: device._id,
          type: 'warranty_in',
          occurredAt: now,
          actorId: new mongoose.Types.ObjectId(user._id),
          actorName: user.name,
          sourceType: 'warranty',
          sourceId: String(warranty._id),
          sourceCode: warranty.code,
          fromStatus: device.status,
          toStatus: device.status,
          branchId: device.branchId,
          locationId: device.locationId,
          payload: {
            warrantyCode: warranty.code,
            orderId: order ? String(order._id) : undefined,
            orderCode: order?.code,
            inWarranty,
            warrantyMonthsSnapshot,
            warrantyExpiresAt: warrantyExpiresAt?.toISOString(),
            custodyStatus: 'store_custody',
            issueDescription,
            accessories,
          },
        },
      ],
      { session },
    );

    await writeAuditLog(
      {
        actorId: user._id,
        action: 'warranty.create',
        targetType: 'warranty',
        targetId: String(warranty._id),
        requestId,
        changedFields: {
          code: warranty.code,
          deviceId: String(device._id),
          imei: device.imei,
          inWarranty,
          warrantyExpiresAt: warrantyExpiresAt?.toISOString(),
        },
      },
      session,
    );

    return warranty.toObject() as unknown as Record<string, unknown>;
  });

  return toWarrantyDTO(created);
}

export interface UpdateWarrantyInput {
  status?: WarrantyStatus;
  diagnosis?: string;
  estimatedFee?: string | number;
  approvedFee?: string | number;
  resolutionNotes?: string;
  replacementImei?: string;
  technicianId?: string;
}

export async function updateWarranty(
  id: string,
  body: UpdateWarrantyInput,
  user: UserDTO,
  requestId?: string,
): Promise<WarrantyDTO> {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, 'INVALID_ID', 'ID phiếu bảo hành không hợp lệ.');
  }
  assertNoDangerousKeys(body, 3);

  const estimatedFee =
    body.estimatedFee !== undefined && body.estimatedFee !== ''
      ? toDecimal128(body.estimatedFee, { field: 'estimatedFee' })
      : undefined;
  const approvedFee =
    body.approvedFee !== undefined && body.approvedFee !== ''
      ? toDecimal128(body.approvedFee, { field: 'approvedFee' })
      : undefined;

  let replacementImei: string | undefined;
  if (typeof body.replacementImei === 'string' && body.replacementImei.trim()) {
    replacementImei = normalizeImei(body.replacementImei);
  }

  if (body.technicianId && !mongoose.isValidObjectId(body.technicianId)) {
    throw new AppError(422, 'VALIDATION_ERROR', 'technicianId không hợp lệ.', {
      technicianId: 'ID kỹ thuật viên không hợp lệ.',
    });
  }

  const now = new Date();

  const updated = await withTx(async (session) => {
    const warranty = await Warranty.findById(id).session(session);
    if (!warranty) {
      throw new AppError(404, 'WARRANTY_NOT_FOUND', 'Không tìm thấy phiếu bảo hành.');
    }

    const prevStatus = warranty.status;
    if (prevStatus === 'completed' || prevStatus === 'rejected') {
      throw new AppError(
        409,
        'WARRANTY_ALREADY_CLOSED',
        `Phiếu bảo hành đã kết thúc ở trạng thái "${prevStatus}", không thể chỉnh sửa.`,
      );
    }

    const nextStatus = body.status ?? prevStatus;
    if (nextStatus !== prevStatus) {
      const allowed = ALLOWED_WARRANTY_TRANSITIONS[prevStatus] ?? [];
      if (!allowed.includes(nextStatus)) {
        throw new AppError(
          409,
          'INVALID_STATUS_TRANSITION',
          `Không thể chuyển trạng thái bảo hành từ "${prevStatus}" sang "${nextStatus}".`,
        );
      }
      warranty.status = nextStatus;
    }

    if (typeof body.diagnosis === 'string') {
      warranty.diagnosis = body.diagnosis.trim();
    }
    if (estimatedFee !== undefined) {
      warranty.estimatedFee = estimatedFee;
    }
    if (approvedFee !== undefined) {
      warranty.approvedFee = approvedFee;
    }
    if (typeof body.resolutionNotes === 'string') {
      warranty.resolutionNotes = body.resolutionNotes.trim();
    }
    if (replacementImei !== undefined) {
      warranty.replacementImei = replacementImei;
    }
    if (body.technicianId) {
      warranty.technicianId = new mongoose.Types.ObjectId(body.technicianId);
    } else if (!warranty.technicianId && nextStatus === 'diagnosing') {
      warranty.technicianId = new mongoose.Types.ObjectId(user._id);
    }

    const isCompleting = nextStatus === 'completed';
    const isRejecting = nextStatus === 'rejected';

    if (isCompleting || isRejecting) {
      warranty.handedOverAt = now;
      warranty.custodyStatus = 'returned_to_customer';
    }

    await warranty.save({ session });

    if (isCompleting || isRejecting) {
      // Read-only device lookup for event context — NEVER mutates device or inventory!
      const device = await Device.findById(warranty.deviceId).session(session);
      if (device) {
        await DeviceEvent.create(
          [
            {
              deviceId: device._id,
              type: 'warranty_out',
              occurredAt: now,
              actorId: new mongoose.Types.ObjectId(user._id),
              actorName: user.name,
              sourceType: 'warranty',
              sourceId: String(warranty._id),
              sourceCode: warranty.code,
              fromStatus: device.status,
              toStatus: device.status,
              branchId: device.branchId,
              locationId: device.locationId,
              amount: warranty.approvedFee,
              payload: {
                warrantyCode: warranty.code,
                finalStatus: nextStatus,
                custodyStatus: 'returned_to_customer',
                diagnosis: warranty.diagnosis,
                resolutionNotes: warranty.resolutionNotes,
                replacementImei: warranty.replacementImei,
                approvedFee: warranty.approvedFee ? fromDecimal128(warranty.approvedFee) : '0',
              },
            },
          ],
          { session },
        );
      }
    }

    await writeAuditLog(
      {
        actorId: user._id,
        action: 'warranty.update',
        targetType: 'warranty',
        targetId: String(warranty._id),
        requestId,
        changedFields: {
          fromStatus: prevStatus,
          toStatus: nextStatus,
          diagnosis: warranty.diagnosis,
          approvedFee: warranty.approvedFee ? fromDecimal128(warranty.approvedFee) : undefined,
          replacementImei: warranty.replacementImei,
        },
      },
      session,
    );

    return warranty.toObject() as unknown as Record<string, unknown>;
  });

  return toWarrantyDTO(updated);
}
