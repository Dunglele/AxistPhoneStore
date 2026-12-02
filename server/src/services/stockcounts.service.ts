import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { AppError, DEFAULT_BRANCH_ID, DEFAULT_LOCATIONS } from '../contracts/types.js';
import { Device, DeviceEvent, Inventory, StockCount } from '../models/operations.models.js';
import type { IStockCount, IStockCountDifference } from '../models/operations.models.js';
import type { UserDTO } from './user.service.js';
import { assertNoDangerousKeys, escapeRegex, normalizeImei } from '../utils/sanitize.js';
import { writeAuditLog } from '../utils/audit.js';

const VN_OFFSET_MS = 7 * 3600_000;

export type StockCountStatus = IStockCount['status'];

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

export interface StockCountDTO {
  _id: string;
  code: string;
  branchId: string;
  locationId: string;
  cutoffAt: string;
  status: StockCountStatus;
  expectedCount: number;
  scannedCount: number;
  scannedImeis: string[];
  differences: IStockCountDifference[];
  createdBy: string;
  approvedBy?: string;
  postedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

function toStockCountDTO(doc: Record<string, unknown>): StockCountDTO {
  return {
    _id: String(doc._id),
    code: String(doc.code),
    branchId: String(doc.branchId),
    locationId: String(doc.locationId),
    cutoffAt: doc.cutoffAt instanceof Date ? doc.cutoffAt.toISOString() : new Date().toISOString(),
    status: doc.status as StockCountStatus,
    expectedCount: Number(doc.expectedCount ?? 0),
    scannedCount: Number(doc.scannedCount ?? 0),
    scannedImeis: Array.isArray(doc.scannedImeis) ? (doc.scannedImeis as string[]) : [],
    differences: Array.isArray(doc.differences)
      ? (doc.differences as IStockCountDifference[])
      : [],
    createdBy: String(doc.createdBy),
    approvedBy: doc.approvedBy ? String(doc.approvedBy) : undefined,
    postedAt: doc.postedAt instanceof Date ? doc.postedAt.toISOString() : undefined,
    createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : undefined,
    updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : undefined,
  };
}

export interface ListStockCountsQuery {
  page?: number;
  limit?: number;
  status?: string;
  branchId?: string;
  locationId?: string;
  q?: string;
}

export async function listStockCounts(query: ListStockCountsQuery) {
  const page = Math.max(1, query.page ?? 1);
  const limit = Math.min(100, Math.max(1, query.limit ?? 20));
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {};
  if (query.status) filter.status = query.status;
  if (query.branchId) filter.branchId = query.branchId.trim().toUpperCase();
  if (query.locationId) filter.locationId = query.locationId.trim().toUpperCase();
  if (query.q && query.q.trim()) {
    const rx = new RegExp(escapeRegex(query.q.trim()), 'i');
    filter.$or = [{ code: rx }, { locationId: rx }, { branchId: rx }];
  }

  const [docs, total] = await Promise.all([
    StockCount.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    StockCount.countDocuments(filter),
  ]);

  return {
    data: docs.map((d) => toStockCountDTO(d as unknown as Record<string, unknown>)),
    pageInfo: {
      page,
      limit,
      total,
      hasNext: skip + docs.length < total,
      nextCursor: null,
    },
  };
}

export async function getStockCountById(id: string): Promise<StockCountDTO> {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, 'INVALID_ID', 'ID phiếu kiểm kê không hợp lệ.');
  }
  const doc = await StockCount.findById(id).lean();
  if (!doc) {
    throw new AppError(404, 'STOCK_COUNT_NOT_FOUND', 'Không tìm thấy phiếu kiểm kê.');
  }
  return toStockCountDTO(doc as unknown as Record<string, unknown>);
}

export interface CreateStockCountInput {
  branchId?: string;
  locationId?: string;
  scannedImeis?: unknown;
}

export async function createStockCount(
  body: CreateStockCountInput,
  user: UserDTO,
  requestId?: string,
): Promise<StockCountDTO> {
  assertNoDangerousKeys(body, 3);

  const branchId =
    typeof body.branchId === 'string' && body.branchId.trim()
      ? body.branchId.trim().toUpperCase()
      : DEFAULT_BRANCH_ID;
  const locationId =
    typeof body.locationId === 'string' && body.locationId.trim()
      ? body.locationId.trim().toUpperCase()
      : DEFAULT_LOCATIONS.SALES;

  if (!Array.isArray(body.scannedImeis)) {
    throw new AppError(422, 'VALIDATION_ERROR', 'scannedImeis phải là một mảng IMEI.', {
      scannedImeis: 'scannedImeis là bắt buộc và phải là mảng.',
    });
  }

  const scannedImeis: string[] = [];
  const scannedSet = new Set<string>();
  for (const raw of body.scannedImeis) {
    const normalized = normalizeImei(String(raw ?? ''));
    if (!scannedSet.has(normalized)) {
      scannedSet.add(normalized);
      scannedImeis.push(normalized);
    }
  }

  const cutoffAt = new Date();

  // Snapshot devices currently recorded at (branchId, locationId)
  const locationDevices = await Device.find({
    branchId,
    locationId,
    status: { $in: ['available', 'reserved', 'shipped'] },
  }).lean();

  const availableDevices = locationDevices.filter((d) => d.status === 'available');
  const expectedAvailableImeis = new Set<string>();
  const differences: IStockCountDifference[] = [];
  const flaggedReconImeis = new Set<string>();

  for (const dev of availableDevices) {
    if (dev.imei) {
      expectedAvailableImeis.add(dev.imei);
      if (!scannedSet.has(dev.imei)) {
        differences.push({
          imei: dev.imei,
          sku: dev.sku,
          expectedStatus: 'available',
          actualStatus: 'missing',
          reason: 'Thiết bị khả dụng tại vị trí nhưng không xuất hiện trong danh sách quét kiểm kê.',
        });
      }
    }
  }

  // Explicitly flag reserved / shipped devices as requires_reconciliation (NEVER suggest converting to available - T29!)
  for (const dev of locationDevices) {
    if (dev.status === 'reserved' || dev.status === 'shipped') {
      const key = dev.imei ?? String(dev._id);
      flaggedReconImeis.add(key);
      differences.push({
        imei: dev.imei,
        sku: dev.sku,
        expectedStatus: dev.status,
        actualStatus: 'requires_reconciliation',
        reason: `Thiết bị đang ở trạng thái "${dev.status}"; yêu cầu đối chiếu đơn hàng/vận đơn, không tự chuyển thành available.`,
      });
    }
  }

  // Inspect scanned IMEIs that were not among expected available devices at this location
  const unexpectedImeis = scannedImeis.filter((imei) => !expectedAvailableImeis.has(imei));
  if (unexpectedImeis.length > 0) {
    const foundElsewhere = await Device.find({
      $or: [
        { imei: { $in: unexpectedImeis } },
        { identifiers: { $in: unexpectedImeis.map((i) => `imei:${i}`) } },
      ],
    }).lean();

    const byImei = new Map<string, (typeof foundElsewhere)[number]>();
    for (const d of foundElsewhere) {
      if (d.imei) byImei.set(d.imei, d);
    }

    for (const imei of unexpectedImeis) {
      if (flaggedReconImeis.has(imei)) continue;

      const dev = byImei.get(imei);
      if (!dev) {
        differences.push({
          imei,
          sku: 'UNKNOWN',
          expectedStatus: 'not_found',
          actualStatus: 'unexpected',
          reason: 'IMEI quét được không tồn tại trong cơ sở dữ liệu.',
        });
      } else if (dev.status === 'reserved' || dev.status === 'shipped') {
        flaggedReconImeis.add(imei);
        differences.push({
          imei,
          sku: dev.sku,
          expectedStatus: dev.status,
          actualStatus: 'requires_reconciliation',
          reason: `IMEI quét được đang ở trạng thái "${dev.status}"; cần đối chiếu chứng từ, không tự chuyển thành available.`,
        });
      } else {
        differences.push({
          imei,
          sku: dev.sku,
          expectedStatus: dev.status,
          actualStatus: 'unexpected',
          reason: `IMEI đang có trạng thái "${dev.status}" tại vị trí "${dev.locationId}" (${dev.branchId}).`,
        });
      }
    }
  }

  const code = genCode('KK');
  const [created] = await StockCount.create([
    {
      code,
      branchId,
      locationId,
      cutoffAt,
      status: 'draft',
      expectedCount: availableDevices.length,
      scannedCount: scannedImeis.length,
      scannedImeis,
      differences,
      createdBy: new mongoose.Types.ObjectId(user._id),
    },
  ]);

  await writeAuditLog({
    actorId: user._id,
    action: 'stock_count.create',
    targetType: 'stock_count',
    targetId: String(created._id),
    requestId,
    changedFields: {
      code: created.code,
      branchId,
      locationId,
      expectedCount: availableDevices.length,
      scannedCount: scannedImeis.length,
      differenceCount: differences.length,
    },
  });

  return toStockCountDTO(created.toObject() as unknown as Record<string, unknown>);
}

export async function submitStockCount(
  id: string,
  user: UserDTO,
  requestId?: string,
): Promise<StockCountDTO> {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, 'INVALID_ID', 'ID phiếu kiểm kê không hợp lệ.');
  }

  const updated = await withTx(async (session) => {
    const sc = await StockCount.findById(id).session(session);
    if (!sc) {
      throw new AppError(404, 'STOCK_COUNT_NOT_FOUND', 'Không tìm thấy phiếu kiểm kê.');
    }
    if (sc.status !== 'draft') {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Chỉ có thể gửi duyệt phiếu kiểm kê ở trạng thái "draft" (hiện tại: "${sc.status}").`,
      );
    }

    sc.status = 'submitted';
    await sc.save({ session });

    await writeAuditLog(
      {
        actorId: user._id,
        action: 'stock_count.submit',
        targetType: 'stock_count',
        targetId: String(sc._id),
        requestId,
        changedFields: { status: 'submitted' },
      },
      session,
    );

    return sc.toObject() as unknown as Record<string, unknown>;
  });

  return toStockCountDTO(updated);
}

export interface StockCountAdjustmentInput {
  imei?: string;
  deviceId?: string;
  targetStatus?: string;
  reason?: string;
}

export interface PostStockCountInput {
  adjustments?: StockCountAdjustmentInput[];
  approvedAdjustments?: StockCountAdjustmentInput[];
}

export async function postStockCount(
  id: string,
  body: PostStockCountInput,
  user: UserDTO,
  requestId?: string,
): Promise<StockCountDTO> {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, 'INVALID_ID', 'ID phiếu kiểm kê không hợp lệ.');
  }
  assertNoDangerousKeys(body, 3);

  const explicitAdjustments = body.approvedAdjustments ?? body.adjustments;
  if (explicitAdjustments !== undefined && !Array.isArray(explicitAdjustments)) {
    throw new AppError(422, 'VALIDATION_ERROR', 'adjustments phải là một mảng.', {
      adjustments: 'adjustments phải là mảng.',
    });
  }

  const now = new Date();

  const updated = await withTx(async (session) => {
    const sc = await StockCount.findById(id).session(session);
    if (!sc) {
      throw new AppError(404, 'STOCK_COUNT_NOT_FOUND', 'Không tìm thấy phiếu kiểm kê.');
    }

    // Maker-checker (T30): creator MUST NOT self-approve/post stock count adjustments!
    if (String(sc.createdBy) === String(user._id)) {
      throw new AppError(
        403,
        'MAKER_CHECKER_VIOLATION',
        'Người lập phiếu kiểm kê không được tự duyệt và ghi sổ điều chỉnh tồn kho.',
      );
    }

    if (sc.status !== 'submitted' && sc.status !== 'approved') {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Phiếu kiểm kê phải ở trạng thái "submitted" hoặc "approved" để ghi sổ (hiện tại: "${sc.status}").`,
      );
    }

    // Build list of validated adjustments to execute sequentially
    const toWriteOff: Array<{ imei?: string; deviceId?: string; reason: string }> = [];

    if (explicitAdjustments !== undefined) {
      for (const adj of explicitAdjustments) {
        const targetStatus = adj.targetStatus ?? 'written_off';
        const normalizedImei =
          typeof adj.imei === 'string' && adj.imei.trim() ? normalizeImei(adj.imei) : undefined;

        if (!normalizedImei && (!adj.deviceId || !mongoose.isValidObjectId(adj.deviceId))) {
          throw new AppError(422, 'VALIDATION_ERROR', 'Mỗi dòng điều chỉnh cần imei hoặc deviceId hợp lệ.');
        }

        const dev = adj.deviceId
          ? await Device.findById(adj.deviceId).session(session)
          : await Device.findOne({
              $or: [{ imei: normalizedImei }, { identifiers: `imei:${normalizedImei}` }],
            }).session(session);

        if (!dev) {
          throw new AppError(
            404,
            'DEVICE_NOT_FOUND',
            `Không tìm thấy thiết bị ${normalizedImei ?? adj.deviceId} để điều chỉnh.`,
          );
        }

        // CRITICAL INVARIANT (T29): NEVER allow converting reserved/shipped devices to available or modifying them via stock count!
        if (dev.status === 'reserved' || dev.status === 'shipped') {
          throw new AppError(
            409,
            'FORBIDDEN_STOCK_ADJUSTMENT',
            `Không được phép điều chỉnh thiết bị "${dev.imei ?? String(dev._id)}" đang ở trạng thái "${dev.status}" sang "${targetStatus}" qua kiểm kê.`,
          );
        }

        if (targetStatus === 'available') {
          throw new AppError(
            409,
            'FORBIDDEN_STOCK_ADJUSTMENT',
            'Kiểm kê không được phép tự động chuyển thiết bị sang trạng thái available.',
          );
        }

        if (targetStatus !== 'written_off') {
          throw new AppError(
            422,
            'INVALID_ADJUSTMENT_TARGET',
            `Trạng thái điều chỉnh "${targetStatus}" không được hỗ trợ khi ghi sổ kiểm kê.`,
          );
        }

        toWriteOff.push({
          deviceId: String(dev._id),
          imei: dev.imei,
          reason: adj.reason?.trim() || 'Xác nhận thiếu hụt khi kiểm kê kho',
        });
      }
    } else {
      // Default: check differences; reject if any diff tried to convert reserved/shipped -> available
      for (const diff of sc.differences) {
        if (
          (diff.expectedStatus === 'reserved' || diff.expectedStatus === 'shipped') &&
          diff.actualStatus === 'available'
        ) {
          throw new AppError(
            409,
            'FORBIDDEN_STOCK_ADJUSTMENT',
            'Không được phép chuyển thiết bị đang reserved/shipped sang available khi ghi sổ kiểm kê.',
          );
        }
        if (diff.expectedStatus === 'available' && diff.actualStatus === 'missing' && diff.imei) {
          toWriteOff.push({
            imei: diff.imei,
            reason: diff.reason || 'Xác nhận thiếu hụt khi kiểm kê kho',
          });
        }
      }
    }

    // Apply confirmed missing adjustments (available -> written_off) sequentially inside transaction
    const processedDeviceIds = new Set<string>();
    for (const item of toWriteOff) {
      const dev = item.deviceId
        ? await Device.findById(item.deviceId).session(session)
        : await Device.findOne({
            $or: [{ imei: item.imei }, { identifiers: `imei:${item.imei}` }],
          }).session(session);

      if (!dev) {
        throw new AppError(404, 'DEVICE_NOT_FOUND', `Không tìm thấy thiết bị ${item.imei ?? item.deviceId}.`);
      }

      if (processedDeviceIds.has(String(dev._id))) continue;
      processedDeviceIds.add(String(dev._id));

      // Re-verify protected statuses inside tx in case status changed after cutoff!
      if (dev.status === 'reserved' || dev.status === 'shipped') {
        throw new AppError(
          409,
          'FORBIDDEN_STOCK_ADJUSTMENT',
          `Thiết bị "${dev.imei ?? String(dev._id)}" hiện đang ở trạng thái "${dev.status}" (biến động sau cutoff); không thể điều chỉnh kiểm kê.`,
        );
      }

      if (dev.status !== 'available') {
        throw new AppError(
          409,
          'DEVICE_STATUS_CHANGED',
          `Thiết bị "${dev.imei ?? String(dev._id)}" đã đổi sang trạng thái "${dev.status}", không còn là "available".`,
        );
      }

      const updatedDev = await Device.findOneAndUpdate(
        { _id: dev._id, status: 'available' },
        {
          $set: { status: 'written_off' },
          $unset: { reservedOrderId: '', reservationExpiresAt: '' },
        },
        { new: true, session },
      );
      if (!updatedDev) {
        throw new AppError(409, 'DEVICE_CONFLICT', 'Trạng thái thiết bị đã thay đổi đồng thời.');
      }

      const invRes = await Inventory.updateOne(
        { sku: dev.sku, branchId: dev.branchId, stock: { $gte: 1 } },
        { $inc: { stock: -1 } },
        { session },
      );
      if (invRes.matchedCount !== 1) {
        throw new AppError(
          409,
          'INVENTORY_INVARIANT_VIOLATION',
          `Tồn khả dụng (stock) cho SKU "${dev.sku}" không đủ để ghi giảm kiểm kê.`,
        );
      }

      await DeviceEvent.create(
        [
          {
            deviceId: dev._id,
            type: 'stock_adjustment',
            occurredAt: now,
            actorId: new mongoose.Types.ObjectId(user._id),
            actorName: user.name,
            sourceType: 'stock_count',
            sourceId: String(sc._id),
            sourceCode: sc.code,
            fromStatus: 'available',
            toStatus: 'written_off',
            branchId: dev.branchId,
            locationId: dev.locationId,
            amount: dev.currentCost,
            payload: {
              stockCountCode: sc.code,
              cutoffAt: sc.cutoffAt.toISOString(),
              reason: item.reason,
            },
          },
        ],
        { session },
      );
    }

    sc.status = 'posted';
    sc.approvedBy = new mongoose.Types.ObjectId(user._id);
    sc.postedAt = now;
    await sc.save({ session });

    await writeAuditLog(
      {
        actorId: user._id,
        action: 'stock_count.post',
        targetType: 'stock_count',
        targetId: String(sc._id),
        requestId,
        changedFields: {
          status: 'posted',
          adjustedDeviceCount: processedDeviceIds.size,
        },
      },
      session,
    );

    return sc.toObject() as unknown as Record<string, unknown>;
  });

  return toStockCountDTO(updated);
}
