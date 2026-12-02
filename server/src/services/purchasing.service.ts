import mongoose from 'mongoose';
import {
  AppError,
  BUSINESS_LIMITS,
  DEFAULT_BRANCH_ID,
  DEFAULT_LOCATIONS,
} from '../contracts/types.js';
import type { TrackingMode } from '../contracts/types.js';
import { Product, Supplier } from '../models/core.models.js';
import {
  Device,
  DeviceEvent,
  GoodsReceipt,
  Inventory,
  InventoryMovement,
  PurchaseOrder,
} from '../models/operations.models.js';
import type {
  IGoodsReceiptLine,
  IPurchaseOrderLine,
} from '../models/operations.models.js';
import type { UserDTO } from './user.service.js';
import { writeAuditLog } from '../utils/audit.js';
import { generateDocCode } from '../utils/codeGen.js';
import {
  checkIdempotency,
  hashPayload,
  saveIdempotency,
} from '../utils/idempotency.js';
import { fromDecimal128, parseVndBigInt, toDecimal128 } from '../utils/money.js';
import {
  assertNoDangerousKeys,
  buildDeviceIdentifiers,
  escapeRegex,
  normalizeSku,
} from '../utils/sanitize.js';
import { runInTransaction } from '../utils/transaction.js';

export interface PurchaseOrderLineInput {
  sku: string;
  orderedQty: number;
  expectedCost: string | number;
}

export interface CreatePurchaseOrderInput {
  supplierId: string;
  branchId?: string;
  expectedDeliveryDate?: string;
  notes?: string;
  lines: PurchaseOrderLineInput[];
}

export interface GoodsReceiptDeviceInput {
  imei?: string;
  secondaryImei?: string;
  serialNumber?: string;
  grade?: 'new' | 'like_new' | 'good' | 'fair' | 'damaged';
  batteryHealth?: number;
  notes?: string;
}

export interface GoodsReceiptLineInput {
  sku: string;
  quantity: number;
  unitCost?: string | number;
  imeis?: string[];
  serialNumbers?: string[];
  devices?: GoodsReceiptDeviceInput[];
}

export interface PostGoodsReceiptInput {
  purchaseOrderId: string;
  locationId?: string;
  lines: GoodsReceiptLineInput[];
}

function isValidObjectId(id: unknown): id is string {
  return typeof id === 'string' && mongoose.Types.ObjectId.isValid(id);
}

function isMongoDuplicateError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: number }).code === 11000
  );
}

function toPurchaseOrderDTO(
  doc: Record<string, unknown>,
  supplierName?: string,
) {
  const lines = ((doc.lines as IPurchaseOrderLine[]) ?? []).map((line) => ({
    sku: line.sku,
    productName: line.productName,
    trackingMode: line.trackingMode,
    orderedQty: line.orderedQty,
    receivedQty: line.receivedQty,
    expectedCost: fromDecimal128(line.expectedCost),
  }));

  return {
    _id: String(doc._id),
    code: doc.code as string,
    supplierId: String(doc.supplierId),
    supplierName,
    branchId: doc.branchId as string,
    status: doc.status as string,
    lines,
    totalExpectedCost: fromDecimal128(doc.totalExpectedCost),
    expectedDeliveryDate:
      doc.expectedDeliveryDate instanceof Date
        ? doc.expectedDeliveryDate.toISOString()
        : undefined,
    createdBy: String(doc.createdBy),
    approvedBy: doc.approvedBy ? String(doc.approvedBy) : undefined,
    approvedAt:
      doc.approvedAt instanceof Date ? doc.approvedAt.toISOString() : undefined,
    notes: doc.notes as string | undefined,
    createdAt:
      doc.createdAt instanceof Date
        ? doc.createdAt.toISOString()
        : new Date().toISOString(),
  };
}

function toGoodsReceiptDTO(
  doc: Record<string, unknown>,
  purchaseOrderCode?: string,
) {
  const lines = ((doc.lines as IGoodsReceiptLine[]) ?? []).map((line) => ({
    sku: line.sku,
    trackingMode: line.trackingMode,
    quantity: line.quantity,
    imeis: line.imeis,
    serialNumbers: line.serialNumbers,
    unitCost: fromDecimal128(line.unitCost),
    deviceIds: Array.isArray(line.deviceIds)
      ? line.deviceIds.map((id) => String(id))
      : undefined,
  }));

  return {
    _id: String(doc._id),
    code: doc.code as string,
    purchaseOrderId: String(doc.purchaseOrderId),
    purchaseOrderCode,
    branchId: doc.branchId as string,
    locationId: doc.locationId as string,
    status: doc.status as 'draft' | 'posted',
    lines,
    totalCost: fromDecimal128(doc.totalCost),
    postedAt:
      doc.postedAt instanceof Date ? doc.postedAt.toISOString() : undefined,
    createdBy: String(doc.createdBy),
    createdAt:
      doc.createdAt instanceof Date
        ? doc.createdAt.toISOString()
        : new Date().toISOString(),
  };
}

export async function listPurchaseOrders(query: {
  page?: unknown;
  limit?: unknown;
  status?: unknown;
  supplierId?: unknown;
  branchId?: unknown;
  q?: unknown;
}) {
  const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(String(query.limit ?? '20'), 10) || 20),
  );
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {};
  if (typeof query.status === 'string' && query.status.trim()) {
    filter.status = query.status.trim();
  }
  if (isValidObjectId(query.supplierId)) {
    filter.supplierId = new mongoose.Types.ObjectId(query.supplierId);
  }
  if (typeof query.branchId === 'string' && query.branchId.trim()) {
    filter.branchId = query.branchId.trim().toUpperCase();
  }
  if (typeof query.q === 'string' && query.q.trim()) {
    const regex = new RegExp(escapeRegex(query.q.trim()), 'i');
    filter.$or = [{ code: regex }, { 'lines.sku': regex }, { notes: regex }];
  }

  const [docs, total] = await Promise.all([
    PurchaseOrder.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    PurchaseOrder.countDocuments(filter),
  ]);

  const supplierIds = Array.from(new Set(docs.map((d) => String(d.supplierId))));
  const suppliers =
    supplierIds.length > 0
      ? await Supplier.find({ _id: { $in: supplierIds } })
          .select('_id name')
          .lean()
      : [];
  const supplierNameMap = new Map(suppliers.map((s) => [String(s._id), s.name]));

  return {
    data: docs.map((d) =>
      toPurchaseOrderDTO(
        d as unknown as Record<string, unknown>,
        supplierNameMap.get(String(d.supplierId)),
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

export async function createPurchaseOrder(
  input: CreatePurchaseOrderInput,
  actor: UserDTO,
  requestId?: string,
) {
  assertNoDangerousKeys(input, 4);

  if (!isValidObjectId(input.supplierId)) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Nhà cung cấp không hợp lệ.', {
      supplierId: 'Mã nhà cung cấp không hợp lệ.',
    });
  }

  const supplier = await Supplier.findById(input.supplierId).lean();
  if (!supplier) {
    throw new AppError(404, 'SUPPLIER_NOT_FOUND', 'Không tìm thấy nhà cung cấp.', {
      supplierId: 'Nhà cung cấp không tồn tại.',
    });
  }
  if (!supplier.active) {
    throw new AppError(
      422,
      'SUPPLIER_INACTIVE',
      'Nhà cung cấp đã ngừng hoạt động, không thể lập đơn mua hàng mới.',
      { supplierId: 'Nhà cung cấp đang ngừng hoạt động.' },
    );
  }

  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'Đơn mua hàng phải có ít nhất 1 dòng sản phẩm.',
      { lines: 'Cần ít nhất 1 dòng sản phẩm.' },
    );
  }
  if (input.lines.length > 50) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Tối đa 50 dòng sản phẩm trên một đơn mua hàng.', {
      lines: 'Tối đa 50 dòng sản phẩm.',
    });
  }

  const branchId =
    typeof input.branchId === 'string' && input.branchId.trim()
      ? input.branchId.trim().toUpperCase()
      : DEFAULT_BRANCH_ID;

  let expectedDeliveryDate: Date | undefined;
  if (input.expectedDeliveryDate) {
    const parsed = new Date(input.expectedDeliveryDate);
    if (Number.isNaN(parsed.getTime())) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Ngày giao dự kiến không hợp lệ.', {
        expectedDeliveryDate: 'Định dạng ngày không hợp lệ.',
      });
    }
    expectedDeliveryDate = parsed;
  }

  const normalizedInputs: Array<{
    sku: string;
    orderedQty: number;
    expectedCostBigInt: bigint;
  }> = [];
  const seenSkus = new Set<string>();
  const fieldErrors: Record<string, string> = {};

  for (let i = 0; i < input.lines.length; i += 1) {
    const line = input.lines[i];
    if (!line || typeof line !== 'object') {
      fieldErrors[`lines[${i}]`] = 'Dòng sản phẩm không hợp lệ.';
      continue;
    }

    let sku: string;
    try {
      sku = normalizeSku(line.sku);
    } catch {
      fieldErrors[`lines[${i}].sku`] = 'Mã SKU không hợp lệ.';
      continue;
    }

    if (seenSkus.has(sku)) {
      fieldErrors[`lines[${i}].sku`] = `SKU "${sku}" bị lặp trong cùng đơn mua hàng.`;
      continue;
    }
    seenSkus.add(sku);

    const qty = Number(line.orderedQty);
    if (!Number.isInteger(qty) || qty < 1) {
      fieldErrors[`lines[${i}].orderedQty`] = 'Số lượng đặt phải là số nguyên dương (>= 1).';
      continue;
    }

    let costBigInt: bigint;
    try {
      costBigInt = parseVndBigInt(line.expectedCost, { field: `lines[${i}].expectedCost` });
    } catch {
      fieldErrors[`lines[${i}].expectedCost`] = 'Đơn giá nhập dự kiến phải là số nguyên VND không âm.';
      continue;
    }

    normalizedInputs.push({ sku, orderedQty: qty, expectedCostBigInt: costBigInt });
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'Thông tin dòng sản phẩm trên đơn mua hàng không hợp lệ.',
      fieldErrors,
    );
  }

  // Validate all SKUs exist in products.variants
  const requestedSkus = normalizedInputs.map((l) => l.sku);
  const products = await Product.find({ 'variants.sku': { $in: requestedSkus } })
    .select('_id name trackingMode variants')
    .lean();

  const skuMetaMap = new Map<
    string,
    { productName: string; trackingMode: TrackingMode }
  >();
  for (const product of products) {
    for (const variant of product.variants) {
      skuMetaMap.set(variant.sku, {
        productName: product.name,
        trackingMode: product.trackingMode,
      });
    }
  }

  const poLines: IPurchaseOrderLine[] = [];
  let totalExpectedCost = 0n;

  for (let i = 0; i < normalizedInputs.length; i += 1) {
    const item = normalizedInputs[i];
    const meta = skuMetaMap.get(item.sku);
    if (!meta) {
      fieldErrors[`lines[${i}].sku`] = `Không tìm thấy SKU "${item.sku}" trong danh mục sản phẩm.`;
      continue;
    }

    totalExpectedCost += item.expectedCostBigInt * BigInt(item.orderedQty);
    poLines.push({
      sku: item.sku,
      productName: meta.productName,
      trackingMode: meta.trackingMode,
      orderedQty: item.orderedQty,
      receivedQty: 0,
      expectedCost: toDecimal128(item.expectedCostBigInt),
    });
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new AppError(
      422,
      'SKU_NOT_FOUND',
      'Một hoặc nhiều SKU không tồn tại trong hệ thống.',
      fieldErrors,
    );
  }

  const po = await PurchaseOrder.create({
    code: generateDocCode('PO'),
    supplierId: supplier._id,
    branchId,
    status: 'draft',
    lines: poLines,
    totalExpectedCost: toDecimal128(totalExpectedCost),
    expectedDeliveryDate,
    createdBy: new mongoose.Types.ObjectId(actor._id),
    notes: typeof input.notes === 'string' && input.notes.trim() ? input.notes.trim() : undefined,
  });

  await writeAuditLog({
    actorId: actor._id,
    action: 'purchase_order.created',
    targetType: 'purchase_order',
    targetId: String(po._id),
    requestId,
    changedFields: {
      code: po.code,
      supplierId: String(supplier._id),
      lineCount: poLines.length,
      totalExpectedCost: totalExpectedCost.toString(),
    },
  });

  return toPurchaseOrderDTO(po.toObject() as unknown as Record<string, unknown>, supplier.name);
}

export async function approvePurchaseOrder(
  poId: string,
  actor: UserDTO,
  requestId?: string,
) {
  if (!isValidObjectId(poId)) {
    throw new AppError(400, 'INVALID_ID', 'Mã đơn mua hàng không hợp lệ.');
  }

  const actorObjId = new mongoose.Types.ObjectId(actor._id);

  const updated = await runInTransaction(async (session) => {
    const po = await PurchaseOrder.findById(poId).session(session);
    if (!po) {
      throw new AppError(404, 'PURCHASE_ORDER_NOT_FOUND', 'Không tìm thấy đơn mua hàng.');
    }

    // Strict maker-checker separation: creator can NEVER self-approve (T30 / NV01)
    if (String(po.createdBy) === String(actor._id)) {
      throw new AppError(
        403,
        'SELF_APPROVAL_FORBIDDEN',
        'Người lập đơn mua hàng không được tự phê duyệt (vi phạm nguyên tắc phân tách trách nhiệm maker-checker).',
      );
    }

    if (po.status !== 'draft') {
      throw new AppError(
        409,
        'INVALID_PO_STATUS',
        `Chỉ có thể phê duyệt đơn mua hàng ở trạng thái nháp (hiện tại: ${po.status}).`,
      );
    }

    const now = new Date();
    const doc = await PurchaseOrder.findOneAndUpdate(
      {
        _id: po._id,
        status: 'draft',
        createdBy: { $ne: actorObjId },
      },
      {
        $set: {
          status: 'approved',
          approvedBy: actorObjId,
          approvedAt: now,
        },
      },
      { session, returnDocument: 'after' },
    );

    if (!doc) {
      throw new AppError(
        409,
        'PO_APPROVAL_CONFLICT',
        'Đơn mua hàng đã thay đổi trạng thái hoặc không đủ điều kiện phê duyệt.',
      );
    }

    // IMPORTANT: Approving a PO MUST NOT increase inventory or create devices.
    await writeAuditLog(
      {
        actorId: actor._id,
        action: 'purchase_order.approved',
        targetType: 'purchase_order',
        targetId: String(doc._id),
        requestId,
        changedFields: {
          code: doc.code,
          status: 'approved',
          approvedBy: actor._id,
        },
      },
      session,
    );

    return doc;
  });

  const supplier = await Supplier.findById(updated.supplierId).select('name').lean();
  return toPurchaseOrderDTO(
    updated.toObject() as unknown as Record<string, unknown>,
    supplier?.name,
  );
}

export async function listGoodsReceipts(query: {
  page?: unknown;
  limit?: unknown;
  purchaseOrderId?: unknown;
  branchId?: unknown;
  q?: unknown;
}) {
  const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(String(query.limit ?? '20'), 10) || 20),
  );
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {};
  if (isValidObjectId(query.purchaseOrderId)) {
    filter.purchaseOrderId = new mongoose.Types.ObjectId(query.purchaseOrderId);
  }
  if (typeof query.branchId === 'string' && query.branchId.trim()) {
    filter.branchId = query.branchId.trim().toUpperCase();
  }
  if (typeof query.q === 'string' && query.q.trim()) {
    const regex = new RegExp(escapeRegex(query.q.trim()), 'i');
    filter.$or = [{ code: regex }, { 'lines.sku': regex }, { 'lines.imeis': regex }];
  }

  const [docs, total] = await Promise.all([
    GoodsReceipt.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    GoodsReceipt.countDocuments(filter),
  ]);

  const poIds = Array.from(new Set(docs.map((d) => String(d.purchaseOrderId))));
  const pos =
    poIds.length > 0
      ? await PurchaseOrder.find({ _id: { $in: poIds } })
          .select('_id code')
          .lean()
      : [];
  const poCodeMap = new Map(pos.map((p) => [String(p._id), p.code]));

  return {
    data: docs.map((d) =>
      toGoodsReceiptDTO(
        d as unknown as Record<string, unknown>,
        poCodeMap.get(String(d.purchaseOrderId)),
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

interface PreparedReceiptUnit {
  imei?: string;
  secondaryImei?: string;
  serialNumber?: string;
  identifiers: string[];
  grade: 'new' | 'like_new' | 'good' | 'fair' | 'damaged';
  batteryHealth?: number;
  notes?: string;
}

interface PreparedReceiptLine {
  sku: string;
  productId: mongoose.Types.ObjectId;
  brand: string;
  trackingMode: TrackingMode;
  quantity: number;
  orderedQtyOnPo: number;
  unitCostBigInt: bigint;
  units: PreparedReceiptUnit[];
  imeis: string[];
  serialNumbers: string[];
}

export async function postGoodsReceipt(
  input: PostGoodsReceiptInput,
  actor: UserDTO,
  idempotencyKey?: string,
  requestId?: string,
): Promise<{ statusCode: number; data: unknown }> {
  assertNoDangerousKeys(input, 5);

  const actorScope = `user:${actor._id}`;
  const operation = 'goods_receipt:post';
  const payloadHash = hashPayload(input);

  // Fast-path idempotency check before heavy validation/transaction
  if (idempotencyKey) {
    const idem = await checkIdempotency({
      actorScope,
      operation,
      key: idempotencyKey,
      payloadHash,
    });
    if (idem.hit) {
      return { statusCode: idem.statusCode ?? 201, data: idem.response };
    }
  }

  if (!isValidObjectId(input.purchaseOrderId)) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Mã đơn mua hàng không hợp lệ.', {
      purchaseOrderId: 'Mã đơn mua hàng không hợp lệ.',
    });
  }
  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Phiếu nhập kho phải có ít nhất 1 dòng hàng.', {
      lines: 'Cần ít nhất 1 dòng hàng.',
    });
  }

  const locationId =
    typeof input.locationId === 'string' && input.locationId.trim()
      ? input.locationId.trim().toUpperCase()
      : DEFAULT_LOCATIONS.STORAGE;

  const poPreview = await PurchaseOrder.findById(input.purchaseOrderId).lean();
  if (!poPreview) {
    throw new AppError(404, 'PURCHASE_ORDER_NOT_FOUND', 'Không tìm thấy đơn mua hàng.');
  }
  if (poPreview.status !== 'approved' && poPreview.status !== 'partially_received') {
    throw new AppError(
      409,
      'INVALID_PO_STATUS',
      `Chỉ có thể nhập kho cho đơn mua hàng đã duyệt hoặc đang nhận một phần (hiện tại: ${poPreview.status}).`,
    );
  }

  const poLineMap = new Map(poPreview.lines.map((l) => [l.sku, l]));
  const requestedSkus: string[] = [];
  const seenSkusInReceipt = new Set<string>();
  const fieldErrors: Record<string, string> = {};

  for (let i = 0; i < input.lines.length; i += 1) {
    const rawLine = input.lines[i];
    if (!rawLine || typeof rawLine !== 'object') {
      fieldErrors[`lines[${i}]`] = 'Dòng nhập kho không hợp lệ.';
      continue;
    }
    let sku: string;
    try {
      sku = normalizeSku(rawLine.sku);
    } catch {
      fieldErrors[`lines[${i}].sku`] = 'Mã SKU không hợp lệ.';
      continue;
    }
    if (seenSkusInReceipt.has(sku)) {
      fieldErrors[`lines[${i}].sku`] = `SKU "${sku}" bị trùng lặp trong cùng phiếu nhập.`;
      continue;
    }
    seenSkusInReceipt.add(sku);
    requestedSkus.push(sku);
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Dữ liệu phiếu nhập không hợp lệ.', fieldErrors);
  }

  const products = await Product.find({ 'variants.sku': { $in: requestedSkus } })
    .select('_id brand trackingMode variants')
    .lean();
  const productBySku = new Map<
    string,
    { productId: mongoose.Types.ObjectId; brand: string; trackingMode: TrackingMode }
  >();
  for (const prod of products) {
    for (const v of prod.variants) {
      productBySku.set(v.sku, {
        productId: prod._id as mongoose.Types.ObjectId,
        brand: prod.brand,
        trackingMode: prod.trackingMode,
      });
    }
  }

  // Validate lines, quantities, limits, and intra-batch duplicate IMEIs/serials BEFORE transaction
  let totalSerializedDevices = 0;
  let totalReceiptCost = 0n;
  const batchIdentifiers = new Map<string, string>(); // normalized identifier -> first location label
  const preparedLines: PreparedReceiptLine[] = [];

  for (let i = 0; i < input.lines.length; i += 1) {
    const rawLine = input.lines[i];
    const sku = normalizeSku(rawLine.sku);
    const poLine = poLineMap.get(sku);
    if (!poLine) {
      throw new AppError(
        422,
        'SKU_NOT_ON_PO',
        `SKU "${sku}" không thuộc đơn mua hàng ${poPreview.code}.`,
        { [`lines[${i}].sku`]: 'SKU không có trong đơn mua hàng.' },
      );
    }

    const prodMeta = productBySku.get(sku);
    if (!prodMeta) {
      throw new AppError(422, 'SKU_NOT_FOUND', `Không tìm thấy sản phẩm cho SKU "${sku}".`, {
        [`lines[${i}].sku`]: 'SKU không tồn tại trong danh mục.',
      });
    }

    const quantity = Number(rawLine.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Số lượng nhập phải là số nguyên dương.', {
        [`lines[${i}].quantity`]: 'Số lượng phải >= 1.',
      });
    }

    const remainingAllowed = poLine.orderedQty - poLine.receivedQty;
    if (quantity > remainingAllowed) {
      throw new AppError(
        422,
        'OVER_RECEIPT_EXCEEDED',
        `Số lượng nhập cho SKU "${sku}" (${quantity}) vượt quá số lượng còn được nhận trên đơn mua (${remainingAllowed}).`,
        {
          [`lines[${i}].quantity`]: `Vượt quá số lượng đặt còn lại (${remainingAllowed}).`,
        },
      );
    }

    const unitCostBigInt =
      rawLine.unitCost !== undefined
        ? parseVndBigInt(rawLine.unitCost, { field: `lines[${i}].unitCost` })
        : parseVndBigInt(fromDecimal128(poLine.expectedCost), {
            field: `lines[${i}].unitCost`,
          });

    totalReceiptCost += unitCostBigInt * BigInt(quantity);

    const units: PreparedReceiptUnit[] = [];
    const imeis: string[] = [];
    const serialNumbers: string[] = [];

    if (prodMeta.trackingMode === 'serialized') {
      totalSerializedDevices += quantity;
      if (totalSerializedDevices > BUSINESS_LIMITS.MAX_DEVICES_PER_GOODS_RECEIPT) {
        throw new AppError(
          422,
          'RECEIPT_DEVICE_LIMIT_EXCEEDED',
          `Một phiếu nhập kho chỉ được nhập tối đa ${BUSINESS_LIMITS.MAX_DEVICES_PER_GOODS_RECEIPT} thiết bị vật lý.`,
          {
            lines: `Vượt quá giới hạn ${BUSINESS_LIMITS.MAX_DEVICES_PER_GOODS_RECEIPT} thiết bị/phiếu.`,
          },
        );
      }

      const rawDevices = Array.isArray(rawLine.devices) ? rawLine.devices : null;
      const rawImeis = Array.isArray(rawLine.imeis) ? rawLine.imeis : [];
      const rawSerials = Array.isArray(rawLine.serialNumbers) ? rawLine.serialNumbers : [];

      if (rawDevices) {
        if (rawDevices.length !== quantity) {
          throw new AppError(
            422,
            'IDENTIFIER_COUNT_MISMATCH',
            `Số lượng thiết bị khai báo (${rawDevices.length}) không khớp với số lượng nhập (${quantity}) cho SKU "${sku}".`,
            { [`lines[${i}].devices`]: `Phải khai báo đúng ${quantity} thiết bị.` },
          );
        }
        for (let u = 0; u < rawDevices.length; u += 1) {
          const dev = rawDevices[u];
          const built = buildDeviceIdentifiers({
            imei: dev.imei,
            secondaryImei: dev.secondaryImei,
            serialNumber: dev.serialNumber,
            brand: prodMeta.brand,
          });
          for (const ident of built.identifiers) {
            const existingLoc = batchIdentifiers.get(ident);
            if (existingLoc) {
              throw new AppError(
                422,
                'DUPLICATE_IDENTIFIER_IN_BATCH',
                `Định danh "${ident}" bị trùng lặp trong cùng phiếu nhập (dòng ${i + 1}, thiết bị ${u + 1}, trùng với ${existingLoc}).`,
                { [`lines[${i}].devices[${u}]`]: `Định danh bị trùng với ${existingLoc}.` },
              );
            }
            batchIdentifiers.set(ident, `dòng ${i + 1} thiết bị ${u + 1}`);
          }
          if (built.imei) imeis.push(built.imei);
          if (built.serialNumber) serialNumbers.push(built.serialNumber);
          units.push({
            imei: built.imei,
            secondaryImei: built.secondaryImei,
            serialNumber: built.serialNumber,
            identifiers: built.identifiers,
            grade: dev.grade || 'new',
            batteryHealth: dev.batteryHealth,
            notes: dev.notes,
          });
        }
      } else {
        const providedCount = Math.max(rawImeis.length, rawSerials.length);
        if (providedCount !== quantity) {
          throw new AppError(
            422,
            'IDENTIFIER_COUNT_MISMATCH',
            `Số lượng IMEI/Serial (${providedCount}) không khớp với số lượng nhập (${quantity}) cho SKU "${sku}".`,
            { [`lines[${i}].imeis`]: `Cần nhập đúng ${quantity} IMEI hoặc Serial.` },
          );
        }
        for (let u = 0; u < quantity; u += 1) {
          const built = buildDeviceIdentifiers({
            imei: rawImeis[u],
            serialNumber: rawSerials[u],
            brand: prodMeta.brand,
          });
          for (const ident of built.identifiers) {
            const existingLoc = batchIdentifiers.get(ident);
            if (existingLoc) {
              throw new AppError(
                422,
                'DUPLICATE_IDENTIFIER_IN_BATCH',
                `Định danh "${ident}" bị trùng lặp trong cùng phiếu nhập (dòng ${i + 1}, vị trí ${u + 1}, trùng với ${existingLoc}).`,
                { [`lines[${i}].imeis[${u}]`]: `Trùng lặp với ${existingLoc}.` },
              );
            }
            batchIdentifiers.set(ident, `dòng ${i + 1} vị trí ${u + 1}`);
          }
          if (built.imei) imeis.push(built.imei);
          if (built.serialNumber) serialNumbers.push(built.serialNumber);
          units.push({
            imei: built.imei,
            secondaryImei: built.secondaryImei,
            serialNumber: built.serialNumber,
            identifiers: built.identifiers,
            grade: 'new',
          });
        }
      }
    }

    preparedLines.push({
      sku,
      productId: prodMeta.productId,
      brand: prodMeta.brand,
      trackingMode: prodMeta.trackingMode,
      quantity,
      orderedQtyOnPo: poLine.orderedQty,
      unitCostBigInt,
      units,
      imeis,
      serialNumbers,
    });
  }

  // Deterministic ordering by SKU to avoid deadlocks under concurrent receipts
  preparedLines.sort((a, b) => a.sku.localeCompare(b.sku));

  const actorObjId = new mongoose.Types.ObjectId(actor._id);

  return runInTransaction(async (session) => {
    // 1. Re-check idempotency inside transaction
    if (idempotencyKey) {
      const idem = await checkIdempotency(
        { actorScope, operation, key: idempotencyKey, payloadHash },
        session,
      );
      if (idem.hit) {
        return { statusCode: idem.statusCode ?? 201, data: idem.response };
      }
    }

    // 2. Verify PO status inside snapshot transaction
    const po = await PurchaseOrder.findById(input.purchaseOrderId).session(session);
    if (!po) {
      throw new AppError(404, 'PURCHASE_ORDER_NOT_FOUND', 'Không tìm thấy đơn mua hàng.');
    }
    if (po.status !== 'approved' && po.status !== 'partially_received') {
      throw new AppError(
        409,
        'INVALID_PO_STATUS',
        `Đơn mua hàng ở trạng thái "${po.status}" không thể ghi sổ nhập kho.`,
      );
    }

    const now = new Date();
    const grId = new mongoose.Types.ObjectId();
    const grCode = generateDocCode('GR');
    const grLines: IGoodsReceiptLine[] = [];

    // 3. Sequentially update PO lines, create Devices + DeviceEvents, and update Inventory
    for (const line of preparedLines) {
      // Atomic conditional update ensuring receivedQty + quantity <= orderedQty (T07)
      const poUpdate = await PurchaseOrder.updateOne(
        {
          _id: po._id,
          status: { $in: ['approved', 'partially_received'] },
          lines: {
            $elemMatch: {
              sku: line.sku,
              receivedQty: { $lte: line.orderedQtyOnPo - line.quantity },
            },
          },
        },
        {
          $inc: { 'lines.$.receivedQty': line.quantity },
        },
        { session },
      );

      if (poUpdate.matchedCount !== 1) {
        throw new AppError(
          409,
          'OVER_RECEIPT_EXCEEDED',
          `Số lượng nhập cho SKU "${line.sku}" vượt quá số lượng còn được nhận trên đơn mua ${po.code}.`,
        );
      }

      const createdDeviceIds: mongoose.Types.ObjectId[] = [];

      if (line.trackingMode === 'serialized') {
        const deviceDocs = line.units.map((u) => {
          const devId = new mongoose.Types.ObjectId();
          createdDeviceIds.push(devId);
          return {
            _id: devId,
            sku: line.sku,
            productId: line.productId,
            branchId: po.branchId,
            locationId,
            ...(u.imei ? { imei: u.imei } : {}),
            ...(u.secondaryImei ? { secondaryImei: u.secondaryImei } : {}),
            ...(u.serialNumber ? { serialNumber: u.serialNumber } : {}),
            identifiers: u.identifiers,
            status: 'available' as const,
            ownership: 'store' as const,
            condition: {
              grade: u.grade,
              ...(u.batteryHealth !== undefined ? { batteryHealth: u.batteryHealth } : {}),
              ...(u.notes ? { notes: u.notes } : {}),
            },
            currentCost: toDecimal128(line.unitCostBigInt),
          };
        });

        try {
          await Device.insertMany(deviceDocs, { session, ordered: true });
        } catch (err) {
          if (isMongoDuplicateError(err)) {
            throw new AppError(
              409,
              'DUPLICATE_IMEI',
              'Một hoặc nhiều IMEI/Serial đã tồn tại trong hệ thống. Toàn bộ phiếu nhập đã được hoàn tác.',
            );
          }
          throw err;
        }

        const eventDocs = deviceDocs.map((d) => ({
          deviceId: d._id,
          type: 'import' as const,
          occurredAt: now,
          actorId: actorObjId,
          actorName: actor.name,
          sourceType: 'goods_receipt',
          sourceId: String(grId),
          sourceCode: grCode,
          toStatus: 'available' as const,
          branchId: po.branchId,
          locationId,
          amount: toDecimal128(line.unitCostBigInt),
          payload: {
            purchaseOrderId: String(po._id),
            purchaseOrderCode: po.code,
            sku: line.sku,
            imei: d.imei,
            serialNumber: d.serialNumber,
          },
        }));

        await DeviceEvent.insertMany(eventDocs, { session, ordered: true });
      } else {
        await InventoryMovement.create(
          [
            {
              sku: line.sku,
              productId: line.productId,
              branchId: po.branchId,
              type: 'import',
              bucket: 'stock',
              delta: line.quantity,
              sourceType: 'goods_receipt',
              sourceId: String(grId),
              actorId: actorObjId,
              notes: `Nhập kho theo đơn mua ${po.code}`,
              occurredAt: now,
            },
          ],
          { session },
        );
      }

      // Upsert inventory stock atomically in same transaction
      await Inventory.updateOne(
        { sku: line.sku, branchId: po.branchId },
        {
          $inc: { stock: line.quantity },
          $setOnInsert: {
            productId: line.productId,
            trackingMode: line.trackingMode,
            reserved: 0,
            shipped: 0,
            quarantined: 0,
          },
        },
        { upsert: true, session },
      );

      grLines.push({
        sku: line.sku,
        trackingMode: line.trackingMode,
        quantity: line.quantity,
        imeis: line.imeis.length > 0 ? line.imeis : undefined,
        serialNumbers: line.serialNumbers.length > 0 ? line.serialNumbers : undefined,
        unitCost: toDecimal128(line.unitCostBigInt),
        deviceIds: createdDeviceIds.length > 0 ? createdDeviceIds : undefined,
      });
    }

    // 4. Recompute PO status (`partially_received` vs `received`)
    const refreshedPo = await PurchaseOrder.findById(po._id).session(session);
    if (!refreshedPo) {
      throw new AppError(404, 'PURCHASE_ORDER_NOT_FOUND', 'Không tìm thấy đơn mua hàng.');
    }
    const allReceived = refreshedPo.lines.every((l) => l.receivedQty >= l.orderedQty);
    const nextPoStatus = allReceived ? 'received' : 'partially_received';
    await PurchaseOrder.updateOne(
      { _id: po._id },
      { $set: { status: nextPoStatus } },
      { session },
    );

    // 5. Insert GoodsReceipt (`status: 'posted'`)
    const [receipt] = await GoodsReceipt.create(
      [
        {
          _id: grId,
          code: grCode,
          purchaseOrderId: po._id,
          branchId: po.branchId,
          locationId,
          status: 'posted',
          lines: grLines,
          totalCost: toDecimal128(totalReceiptCost),
          postedAt: now,
          createdBy: actorObjId,
        },
      ],
      { session },
    );

    const dto = toGoodsReceiptDTO(
      receipt.toObject() as unknown as Record<string, unknown>,
      po.code,
    );

    // 6. Save AuditLog and IdempotencyKey in same transaction
    await writeAuditLog(
      {
        actorId: actor._id,
        action: 'goods_receipt.posted',
        targetType: 'goods_receipt',
        targetId: String(grId),
        requestId,
        changedFields: {
          code: grCode,
          purchaseOrderId: String(po._id),
          purchaseOrderCode: po.code,
          poStatus: nextPoStatus,
          totalSerializedDevices,
          totalCost: totalReceiptCost.toString(),
        },
      },
      session,
    );

    if (idempotencyKey) {
      await saveIdempotency(
        {
          actorScope,
          operation,
          key: idempotencyKey,
          payloadHash,
          statusCode: 201,
          response: dto,
        },
        session,
      );
    }

    return { statusCode: 201, data: dto };
  });
}
