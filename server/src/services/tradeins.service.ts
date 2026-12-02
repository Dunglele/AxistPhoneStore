import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { AppError, DEFAULT_BRANCH_ID, DEFAULT_LOCATIONS } from '../contracts/types.js';
import { Product } from '../models/core.models.js';
import { Device, DeviceEvent, Inventory, TradeIn } from '../models/operations.models.js';
import type { IDeviceCondition, ITradeIn } from '../models/operations.models.js';
import type { UserDTO } from './user.service.js';
import { fromDecimal128, toDecimal128 } from '../utils/money.js';
import {
  assertNoDangerousKeys,
  buildDeviceIdentifiers,
  escapeRegex,
  normalizeImei,
  normalizeSku,
} from '../utils/sanitize.js';
import { checkIdempotency, hashPayload, saveIdempotency } from '../utils/idempotency.js';
import { writeAuditLog } from '../utils/audit.js';

const VN_OFFSET_MS = 7 * 3600_000;

export type TradeInStatus = ITradeIn['status'];
export type TradeInOrigin = ITradeIn['origin'];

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

function deriveConditionGrade(inspection: ITradeIn['inspection']): IDeviceCondition['grade'] {
  if (!inspection.functionalityOk) return 'damaged';
  if (inspection.batteryHealth >= 95 && inspection.replacedParts.length === 0) return 'like_new';
  if (inspection.batteryHealth >= 85) return 'good';
  return 'fair';
}

export interface TradeInDTO {
  _id: string;
  code: string;
  branchId: string;
  customerId?: string;
  customerName: string;
  customerPhone: string;
  origin: TradeInOrigin;
  sku: string;
  productName?: string;
  imei: string;
  deviceId?: string;
  inspection: ITradeIn['inspection'];
  proposedPrice: string;
  approvedPrice?: string;
  resalePrice?: string;
  status: TradeInStatus;
  linkedOrderId?: string;
  inspectedBy: string;
  approvedBy?: string;
  purchasedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

function toTradeInDTO(doc: Record<string, unknown>): TradeInDTO {
  return {
    _id: String(doc._id),
    code: String(doc.code),
    branchId: String(doc.branchId),
    customerId: doc.customerId ? String(doc.customerId) : undefined,
    customerName: String(doc.customerName),
    customerPhone: String(doc.customerPhone),
    origin: doc.origin as TradeInOrigin,
    sku: String(doc.sku),
    productName: typeof doc.productName === 'string' ? doc.productName : undefined,
    imei: String(doc.imei),
    deviceId: doc.deviceId ? String(doc.deviceId) : undefined,
    inspection: doc.inspection as ITradeIn['inspection'],
    proposedPrice: fromDecimal128(doc.proposedPrice),
    approvedPrice:
      doc.approvedPrice !== undefined && doc.approvedPrice !== null
        ? fromDecimal128(doc.approvedPrice)
        : undefined,
    resalePrice:
      doc.resalePrice !== undefined && doc.resalePrice !== null
        ? fromDecimal128(doc.resalePrice)
        : undefined,
    status: doc.status as TradeInStatus,
    linkedOrderId: doc.linkedOrderId ? String(doc.linkedOrderId) : undefined,
    inspectedBy: String(doc.inspectedBy),
    approvedBy: doc.approvedBy ? String(doc.approvedBy) : undefined,
    purchasedAt: doc.purchasedAt instanceof Date ? doc.purchasedAt.toISOString() : undefined,
    createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : undefined,
    updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : undefined,
  };
}

export interface ListTradeInsQuery {
  page?: number;
  limit?: number;
  status?: string;
  origin?: string;
  imei?: string;
  sku?: string;
  branchId?: string;
  q?: string;
}

export async function listTradeIns(query: ListTradeInsQuery) {
  const page = Math.max(1, query.page ?? 1);
  const limit = Math.min(100, Math.max(1, query.limit ?? 20));
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {};
  if (query.status) filter.status = query.status;
  if (query.origin) filter.origin = query.origin;
  if (query.imei) filter.imei = query.imei.replace(/[\s-]+/g, '').trim();
  if (query.sku) filter.sku = query.sku.trim().toUpperCase();
  if (query.branchId) filter.branchId = query.branchId.trim().toUpperCase();
  if (query.q && query.q.trim()) {
    const rx = new RegExp(escapeRegex(query.q.trim()), 'i');
    filter.$or = [
      { code: rx },
      { imei: rx },
      { sku: rx },
      { customerName: rx },
      { customerPhone: rx },
    ];
  }

  const [docs, total] = await Promise.all([
    TradeIn.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    TradeIn.countDocuments(filter),
  ]);

  return {
    data: docs.map((d) => toTradeInDTO(d as unknown as Record<string, unknown>)),
    pageInfo: {
      page,
      limit,
      total,
      hasNext: skip + docs.length < total,
      nextCursor: null,
    },
  };
}

export async function getTradeInById(id: string): Promise<TradeInDTO> {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, 'INVALID_ID', 'ID phiếu thu cũ không hợp lệ.');
  }
  const doc = await TradeIn.findById(id).lean();
  if (!doc) {
    throw new AppError(404, 'TRADEIN_NOT_FOUND', 'Không tìm thấy phiếu thu cũ.');
  }
  return toTradeInDTO(doc as unknown as Record<string, unknown>);
}

export interface CreateTradeInInput {
  origin?: string;
  imei?: string;
  sku?: string;
  branchId?: string;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  inspection?: {
    batteryHealth?: unknown;
    screen?: unknown;
    body?: unknown;
    faceId?: unknown;
    functionalityOk?: unknown;
    replacedParts?: unknown;
    notes?: unknown;
  };
  proposedPrice?: string | number;
  linkedOrderId?: string;
}

export async function createTradeIn(
  body: CreateTradeInInput,
  user: UserDTO,
  requestId?: string,
): Promise<TradeInDTO> {
  assertNoDangerousKeys(body, 3);

  const origin = body.origin;
  if (origin !== 'store_sold' && origin !== 'external') {
    throw new AppError(422, 'VALIDATION_ERROR', 'Nguồn thu cũ (origin) phải là store_sold hoặc external.', {
      origin: 'Chỉ chấp nhận store_sold hoặc external.',
    });
  }

  const imei = normalizeImei(String(body.imei ?? ''));
  const sku = normalizeSku(String(body.sku ?? ''));
  const branchId =
    typeof body.branchId === 'string' && body.branchId.trim()
      ? body.branchId.trim().toUpperCase()
      : DEFAULT_BRANCH_ID;

  const customerName = typeof body.customerName === 'string' ? body.customerName.trim() : '';
  const customerPhone = typeof body.customerPhone === 'string' ? body.customerPhone.trim() : '';
  const fieldErrors: Record<string, string> = {};
  if (!customerName) fieldErrors.customerName = 'Tên khách hàng là bắt buộc.';
  if (!customerPhone) fieldErrors.customerPhone = 'Số điện thoại khách hàng là bắt buộc.';

  const insp = body.inspection;
  if (!insp || typeof insp !== 'object' || Array.isArray(insp)) {
    fieldErrors.inspection = 'Thông tin kiểm định là bắt buộc.';
  }
  if (Object.keys(fieldErrors).length > 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Thiếu thông tin bắt buộc cho phiếu thu cũ.', fieldErrors);
  }

  const batteryHealth = Number(insp!.batteryHealth);
  if (!Number.isFinite(batteryHealth) || batteryHealth < 0 || batteryHealth > 100) {
    fieldErrors['inspection.batteryHealth'] = 'Tình trạng pin phải từ 0 đến 100.';
  }
  const screen = typeof insp!.screen === 'string' ? insp!.screen.trim() : '';
  const bodyCond = typeof insp!.body === 'string' ? insp!.body.trim() : '';
  if (!screen) fieldErrors['inspection.screen'] = 'Tình trạng màn hình là bắt buộc.';
  if (!bodyCond) fieldErrors['inspection.body'] = 'Tình trạng ngoại hình là bắt buộc.';
  if (typeof insp!.faceId !== 'boolean') {
    fieldErrors['inspection.faceId'] = 'Trạng thái FaceID/sinh trắc học phải là boolean.';
  }
  if (typeof insp!.functionalityOk !== 'boolean') {
    fieldErrors['inspection.functionalityOk'] = 'Trạng thái chức năng phải là boolean.';
  }

  const replacedParts: string[] = [];
  if (insp!.replacedParts !== undefined) {
    if (!Array.isArray(insp!.replacedParts)) {
      fieldErrors['inspection.replacedParts'] = 'replacedParts phải là mảng chuỗi.';
    } else {
      for (const p of insp!.replacedParts) {
        if (typeof p === 'string' && p.trim()) replacedParts.push(p.trim());
      }
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Thông tin kiểm định không hợp lệ.', fieldErrors);
  }

  if (body.proposedPrice === undefined || body.proposedPrice === '') {
    throw new AppError(422, 'VALIDATION_ERROR', 'Giá đề xuất thu cũ là bắt buộc.', {
      proposedPrice: 'Vui lòng nhập giá đề xuất.',
    });
  }
  const proposedPrice = toDecimal128(body.proposedPrice, { field: 'proposedPrice' });

  if (body.customerId && !mongoose.isValidObjectId(body.customerId)) {
    throw new AppError(422, 'VALIDATION_ERROR', 'customerId không hợp lệ.', {
      customerId: 'ID khách hàng không hợp lệ.',
    });
  }
  if (body.linkedOrderId && !mongoose.isValidObjectId(body.linkedOrderId)) {
    throw new AppError(422, 'VALIDATION_ERROR', 'linkedOrderId không hợp lệ.', {
      linkedOrderId: 'ID đơn hàng liên kết không hợp lệ.',
    });
  }

  // Verify SKU exists in products.variants[]
  const product = await Product.findOne({ 'variants.sku': sku }).lean();
  if (!product) {
    throw new AppError(404, 'SKU_NOT_FOUND', `Không tìm thấy SKU "${sku}" trong danh mục sản phẩm.`);
  }
  if (product.trackingMode !== 'serialized') {
    throw new AppError(
      422,
      'NOT_SERIALIZED_SKU',
      `SKU "${sku}" không phải thiết bị theo dõi từng IMEI, không hỗ trợ thu cũ.`,
    );
  }

  // Check existing device by IMEI
  const existingDevice = await Device.findOne({
    $or: [{ imei }, { identifiers: `imei:${imei}` }],
  }).lean();

  if (origin === 'store_sold') {
    if (!existingDevice) {
      throw new AppError(
        404,
        'DEVICE_NOT_FOUND',
        `Không tìm thấy thiết bị có IMEI "${imei}" trong lịch sử bán của cửa hàng.`,
      );
    }
    if (existingDevice.status !== 'sold') {
      throw new AppError(
        409,
        'DEVICE_NOT_SOLD',
        `Thiết bị IMEI "${imei}" đang ở trạng thái "${existingDevice.status}", không phải "sold".`,
      );
    }
  } else {
    // origin === 'external': reject 409 if an active store-owned device already holds that IMEI
    if (
      existingDevice &&
      (existingDevice.ownership === 'store' ||
        ['available', 'reserved', 'shipped', 'quarantined'].includes(existingDevice.status))
    ) {
      throw new AppError(
        409,
        'IMEI_ALREADY_IN_STORE',
        `IMEI "${imei}" đang thuộc thiết bị sở hữu bởi cửa hàng (trạng thái "${existingDevice.status}").`,
      );
    }
  }

  // Reject if another open trade-in already exists for this IMEI
  const openTradeIn = await TradeIn.findOne({
    imei,
    status: { $in: ['inspected', 'quoted', 'approved'] },
  }).lean();
  if (openTradeIn) {
    throw new AppError(
      409,
      'OPEN_TRADEIN_EXISTS',
      `IMEI "${imei}" đang có phiếu thu cũ mở (${openTradeIn.code}).`,
    );
  }

  const code = genCode('TI');
  const [created] = await TradeIn.create([
    {
      code,
      branchId,
      customerId: body.customerId ? new mongoose.Types.ObjectId(body.customerId) : undefined,
      customerName,
      customerPhone,
      origin,
      sku,
      productName: product.name,
      imei,
      deviceId: existingDevice?._id,
      inspection: {
        batteryHealth,
        screen,
        body: bodyCond,
        faceId: insp!.faceId as boolean,
        functionalityOk: insp!.functionalityOk as boolean,
        replacedParts,
        notes: typeof insp!.notes === 'string' ? insp!.notes.trim() : undefined,
      },
      proposedPrice,
      status: 'quoted',
      linkedOrderId: body.linkedOrderId ? new mongoose.Types.ObjectId(body.linkedOrderId) : undefined,
      inspectedBy: new mongoose.Types.ObjectId(user._id),
    },
  ]);

  await writeAuditLog({
    actorId: user._id,
    action: 'tradein.create',
    targetType: 'trade_in',
    targetId: String(created._id),
    requestId,
    changedFields: {
      code: created.code,
      origin,
      imei,
      sku,
      proposedPrice: fromDecimal128(proposedPrice),
    },
  });

  return toTradeInDTO(created.toObject() as unknown as Record<string, unknown>);
}

export async function approveTradeIn(
  id: string,
  body: { approvedPrice?: string | number },
  user: UserDTO,
  requestId?: string,
): Promise<TradeInDTO> {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, 'INVALID_ID', 'ID phiếu thu cũ không hợp lệ.');
  }
  assertNoDangerousKeys(body, 2);

  const overridePrice =
    body.approvedPrice !== undefined && body.approvedPrice !== ''
      ? toDecimal128(body.approvedPrice, { field: 'approvedPrice' })
      : undefined;

  const updated = await withTx(async (session) => {
    const tradeIn = await TradeIn.findById(id).session(session);
    if (!tradeIn) {
      throw new AppError(404, 'TRADEIN_NOT_FOUND', 'Không tìm thấy phiếu thu cũ.');
    }

    // Maker-checker separation: inspector cannot self-approve
    if (String(tradeIn.inspectedBy) === String(user._id)) {
      throw new AppError(
        403,
        'MAKER_CHECKER_VIOLATION',
        'Người kiểm định không được tự phê duyệt phiếu thu cũ của chính mình.',
      );
    }

    if (tradeIn.status !== 'quoted') {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Chỉ có thể phê duyệt phiếu thu cũ ở trạng thái "quoted" (hiện tại: "${tradeIn.status}").`,
      );
    }

    tradeIn.approvedPrice = overridePrice ?? tradeIn.proposedPrice;
    tradeIn.approvedBy = new mongoose.Types.ObjectId(user._id);
    tradeIn.status = 'approved';
    await tradeIn.save({ session });

    await writeAuditLog(
      {
        actorId: user._id,
        action: 'tradein.approve',
        targetType: 'trade_in',
        targetId: String(tradeIn._id),
        requestId,
        changedFields: {
          status: 'approved',
          approvedPrice: fromDecimal128(tradeIn.approvedPrice),
        },
      },
      session,
    );

    return tradeIn.toObject() as unknown as Record<string, unknown>;
  });

  return toTradeInDTO(updated);
}

export interface PurchaseTradeInResult {
  statusCode: number;
  body: { data: TradeInDTO };
  replayed?: boolean;
}

export async function purchaseTradeIn(
  id: string,
  body: { linkedOrderId?: string; notes?: string },
  user: UserDTO,
  idempotencyKey?: string,
  requestId?: string,
): Promise<PurchaseTradeInResult> {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, 'INVALID_ID', 'ID phiếu thu cũ không hợp lệ.');
  }
  assertNoDangerousKeys(body, 2);

  if (body.linkedOrderId && !mongoose.isValidObjectId(body.linkedOrderId)) {
    throw new AppError(422, 'VALIDATION_ERROR', 'linkedOrderId không hợp lệ.', {
      linkedOrderId: 'ID đơn hàng liên kết không hợp lệ.',
    });
  }

  const trimmedKey = typeof idempotencyKey === 'string' && idempotencyKey.trim()
    ? idempotencyKey.trim()
    : undefined;
  const actorScope = user._id;
  const operation = `tradeins:purchase:${id}`;
  const payloadHash = hashPayload({
    id,
    linkedOrderId: body.linkedOrderId ?? null,
    notes: body.notes ?? null,
  });

  const now = new Date();

  return withTx(async (session) => {
    // 1. Check Idempotency-Key inside transaction (N07)
    if (trimmedKey) {
      const idem = await checkIdempotency(
        { actorScope, operation, key: trimmedKey, payloadHash },
        session,
      );
      if (idem.hit) {
        return {
          statusCode: idem.statusCode ?? 200,
          body: idem.response as { data: TradeInDTO },
          replayed: true,
        };
      }
    }

    // 2. Verify TradeIn is approved (prevents double purchase!)
    const tradeIn = await TradeIn.findById(id).session(session);
    if (!tradeIn) {
      throw new AppError(404, 'TRADEIN_NOT_FOUND', 'Không tìm thấy phiếu thu cũ.');
    }
    if (tradeIn.status !== 'approved') {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Phiếu thu cũ phải ở trạng thái "approved" để xác nhận mua lại (hiện tại: "${tradeIn.status}").`,
      );
    }

    const product = await Product.findOne({ 'variants.sku': tradeIn.sku }).session(session).lean();
    if (!product) {
      throw new AppError(404, 'SKU_NOT_FOUND', `Không tìm thấy SKU "${tradeIn.sku}".`);
    }

    const approvedPrice = tradeIn.approvedPrice ?? tradeIn.proposedPrice;
    const conditionPayload: IDeviceCondition = {
      grade: deriveConditionGrade(tradeIn.inspection),
      batteryHealth: tradeIn.inspection.batteryHealth,
      screen: tradeIn.inspection.screen,
      body: tradeIn.inspection.body,
      faceId: tradeIn.inspection.faceId,
      replacedParts: [...tradeIn.inspection.replacedParts],
      notes: tradeIn.inspection.notes,
    };

    // 3. Reuse existing sold Device (N06) OR insert new external Device
    const existingDevice = await Device.findOne({
      $or: [{ imei: tradeIn.imei }, { identifiers: `imei:${tradeIn.imei}` }],
    }).session(session);

    let deviceId: mongoose.Types.ObjectId;
    let fromStatus: ITradeIn['origin'] extends string ? 'sold' | undefined : never;

    if (tradeIn.origin === 'store_sold' || (existingDevice && existingDevice.status === 'sold')) {
      if (!existingDevice) {
        throw new AppError(
          404,
          'DEVICE_NOT_FOUND',
          `Không tìm thấy thiết bị đã bán với IMEI "${tradeIn.imei}" để tái nhập.`,
        );
      }
      if (existingDevice.status !== 'sold') {
        throw new AppError(
          409,
          'DEVICE_STATUS_CONFLICT',
          `Thiết bị IMEI "${tradeIn.imei}" đang ở trạng thái "${existingDevice.status}", không thể mua lại.`,
        );
      }

      // REUSE the exact Device document; preserve soldOrderId/soldAt history & device_events!
      const reused = await Device.findOneAndUpdate(
        { _id: existingDevice._id, status: 'sold' },
        {
          $set: {
            sku: tradeIn.sku,
            productId: product._id,
            branchId: tradeIn.branchId,
            locationId: DEFAULT_LOCATIONS.QUARANTINE,
            status: 'quarantined',
            ownership: 'store',
            currentCost: approvedPrice,
            condition: conditionPayload,
          },
          $unset: {
            reservedOrderId: '',
            reservationExpiresAt: '',
          },
        },
        { new: true, session },
      );

      if (!reused) {
        throw new AppError(409, 'DEVICE_CONFLICT', 'Thiết bị đã thay đổi trạng thái trong lúc xử lý.');
      }
      deviceId = reused._id;
      fromStatus = 'sold';
    } else {
      if (existingDevice) {
        throw new AppError(
          409,
          'IMEI_CONFLICT',
          `IMEI "${tradeIn.imei}" đã tồn tại ở trạng thái "${existingDevice.status}".`,
        );
      }

      const idBundle = buildDeviceIdentifiers({
        imei: tradeIn.imei,
        brand: product.brand,
      });

      const [newDevice] = await Device.create(
        [
          {
            sku: tradeIn.sku,
            productId: product._id,
            branchId: tradeIn.branchId,
            locationId: DEFAULT_LOCATIONS.QUARANTINE,
            imei: idBundle.imei,
            identifiers: idBundle.identifiers,
            status: 'quarantined',
            ownership: 'store',
            currentCost: approvedPrice,
            condition: conditionPayload,
          },
        ],
        { session },
      );
      deviceId = newDevice._id;
      fromStatus = undefined;
    }

    // 4. Atomically upsert Inventory quarantined +1 ONCE (NEVER increases stock!)
    await Inventory.updateOne(
      { sku: tradeIn.sku, branchId: tradeIn.branchId },
      {
        $inc: { quarantined: 1 },
        $setOnInsert: {
          sku: tradeIn.sku,
          productId: product._id,
          trackingMode: 'serialized',
          branchId: tradeIn.branchId,
          stock: 0,
          reserved: 0,
          shipped: 0,
        },
      },
      { upsert: true, session },
    );

    // 5. Append trade_in DeviceEvent
    await DeviceEvent.create(
      [
        {
          deviceId,
          type: 'trade_in',
          occurredAt: now,
          actorId: new mongoose.Types.ObjectId(user._id),
          actorName: user.name,
          sourceType: 'trade_in',
          sourceId: String(tradeIn._id),
          sourceCode: tradeIn.code,
          fromStatus,
          toStatus: 'quarantined',
          branchId: tradeIn.branchId,
          locationId: DEFAULT_LOCATIONS.QUARANTINE,
          amount: approvedPrice,
          payload: {
            tradeInCode: tradeIn.code,
            origin: tradeIn.origin,
            customerName: tradeIn.customerName,
            approvedPrice: fromDecimal128(approvedPrice),
            inspection: tradeIn.inspection,
            linkedOrderId: body.linkedOrderId ?? (tradeIn.linkedOrderId ? String(tradeIn.linkedOrderId) : undefined),
          },
        },
      ],
      { session },
    );

    // 6. Mark tradeIn purchased
    tradeIn.status = 'purchased';
    tradeIn.deviceId = deviceId;
    tradeIn.purchasedAt = now;
    if (body.linkedOrderId) {
      tradeIn.linkedOrderId = new mongoose.Types.ObjectId(body.linkedOrderId);
    }
    await tradeIn.save({ session });

    await writeAuditLog(
      {
        actorId: user._id,
        action: 'tradein.purchase',
        targetType: 'trade_in',
        targetId: String(tradeIn._id),
        requestId,
        changedFields: {
          status: 'purchased',
          deviceId: String(deviceId),
          origin: tradeIn.origin,
          approvedPrice: fromDecimal128(approvedPrice),
        },
      },
      session,
    );

    const responseBody = { data: toTradeInDTO(tradeIn.toObject() as unknown as Record<string, unknown>) };

    // 7. Persist IdempotencyKey inside the SAME transaction!
    if (trimmedKey) {
      await saveIdempotency(
        {
          actorScope,
          operation,
          key: trimmedKey,
          payloadHash,
          statusCode: 200,
          response: responseBody,
        },
        session,
      );
    }

    return { statusCode: 200, body: responseBody };
  });
}

export async function approveTradeInResale(
  id: string,
  body: { resalePrice?: string | number; locationId?: string; notes?: string },
  user: UserDTO,
  requestId?: string,
): Promise<TradeInDTO> {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, 'INVALID_ID', 'ID phiếu thu cũ không hợp lệ.');
  }
  assertNoDangerousKeys(body, 2);

  const resalePrice =
    body.resalePrice !== undefined && body.resalePrice !== ''
      ? toDecimal128(body.resalePrice, { field: 'resalePrice' })
      : undefined;
  const locationId =
    typeof body.locationId === 'string' && body.locationId.trim()
      ? body.locationId.trim().toUpperCase()
      : DEFAULT_LOCATIONS.SALES;

  const now = new Date();

  const updated = await withTx(async (session) => {
    const tradeIn = await TradeIn.findById(id).session(session);
    if (!tradeIn) {
      throw new AppError(404, 'TRADEIN_NOT_FOUND', 'Không tìm thấy phiếu thu cũ.');
    }
    if (tradeIn.status !== 'purchased' || !tradeIn.deviceId) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Chỉ có thể duyệt tái bán khi phiếu thu cũ đã ở trạng thái "purchased" (hiện tại: "${tradeIn.status}").`,
      );
    }

    // 1. Transition quarantined -> available (does NOT touch any prior Order snapshots - N08!)
    const device = await Device.findOneAndUpdate(
      { _id: tradeIn.deviceId, status: 'quarantined', ownership: 'store' },
      {
        $set: {
          status: 'available',
          locationId,
        },
        $unset: {
          reservedOrderId: '',
          reservationExpiresAt: '',
        },
      },
      { new: true, session },
    );

    if (!device) {
      throw new AppError(
        409,
        'DEVICE_NOT_QUARANTINED',
        'Thiết bị không còn ở trạng thái cách ly (quarantined) để duyệt tái bán.',
      );
    }

    // 2. Atomically move Inventory: quarantined -1, stock +1
    const invRes = await Inventory.updateOne(
      { sku: device.sku, branchId: device.branchId, quarantined: { $gte: 1 } },
      { $inc: { quarantined: -1, stock: 1 } },
      { session },
    );
    if (invRes.matchedCount !== 1) {
      throw new AppError(
        409,
        'INVENTORY_INVARIANT_VIOLATION',
        'Không đủ số lượng tồn cách ly (quarantined) để chuyển sang bán lại.',
      );
    }

    // 3. Append resale_approved DeviceEvent
    await DeviceEvent.create(
      [
        {
          deviceId: device._id,
          type: 'resale_approved',
          occurredAt: now,
          actorId: new mongoose.Types.ObjectId(user._id),
          actorName: user.name,
          sourceType: 'trade_in_resale',
          sourceId: String(tradeIn._id),
          sourceCode: tradeIn.code,
          fromStatus: 'quarantined',
          toStatus: 'available',
          branchId: device.branchId,
          locationId,
          amount: resalePrice ?? device.currentCost,
          payload: {
            tradeInCode: tradeIn.code,
            currentCost: fromDecimal128(device.currentCost),
            resalePrice: resalePrice ? fromDecimal128(resalePrice) : undefined,
            notes: typeof body.notes === 'string' ? body.notes.trim() : undefined,
          },
        },
      ],
      { session },
    );

    // 4. Update TradeIn status
    tradeIn.status = 'resale_ready';
    if (resalePrice !== undefined) {
      tradeIn.resalePrice = resalePrice;
    }
    await tradeIn.save({ session });

    await writeAuditLog(
      {
        actorId: user._id,
        action: 'tradein.resale_approve',
        targetType: 'trade_in',
        targetId: String(tradeIn._id),
        requestId,
        changedFields: {
          status: 'resale_ready',
          deviceId: String(device._id),
          locationId,
          resalePrice: resalePrice ? fromDecimal128(resalePrice) : undefined,
        },
      },
      session,
    );

    return tradeIn.toObject() as unknown as Record<string, unknown>;
  });

  return toTradeInDTO(updated);
}

export async function cancelTradeIn(
  id: string,
  user: UserDTO,
  requestId?: string,
  targetStatus: 'cancelled' | 'rejected' = 'cancelled',
): Promise<TradeInDTO> {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, 'INVALID_ID', 'ID phiếu thu cũ không hợp lệ.');
  }

  const updated = await withTx(async (session) => {
    const tradeIn = await TradeIn.findById(id).session(session);
    if (!tradeIn) {
      throw new AppError(404, 'TRADEIN_NOT_FOUND', 'Không tìm thấy phiếu thu cũ.');
    }

    // Allowed ONLY before purchased; NEVER touches inventory or device (N07!)
    if (!['inspected', 'quoted', 'approved'].includes(tradeIn.status)) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Không thể chuyển phiếu thu cũ từ "${tradeIn.status}" sang "${targetStatus}".`,
      );
    }

    const prevStatus = tradeIn.status;
    tradeIn.status = targetStatus;
    await tradeIn.save({ session });

    await writeAuditLog(
      {
        actorId: user._id,
        action: targetStatus === 'rejected' ? 'tradein.reject' : 'tradein.cancel',
        targetType: 'trade_in',
        targetId: String(tradeIn._id),
        requestId,
        changedFields: { fromStatus: prevStatus, toStatus: targetStatus },
      },
      session,
    );

    return tradeIn.toObject() as unknown as Record<string, unknown>;
  });

  return toTradeInDTO(updated);
}
