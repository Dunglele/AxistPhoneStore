import mongoose from 'mongoose';
import { AppError, hasRolePermission } from '../contracts/types.js';
import { Product } from '../models/core.models.js';
import { Device, DeviceEvent, Inventory } from '../models/operations.models.js';
import { fromDecimal128 } from '../utils/money.js';
import { escapeRegex } from '../utils/sanitize.js';
function userCanViewCost(user) {
    const roles = Array.isArray(user.roles) && user.roles.length > 0 ? user.roles : [user.role];
    return hasRolePermission(roles, 'reports:cost', Boolean(user.canViewCost));
}
function isValidObjectId(id) {
    return typeof id === 'string' && mongoose.Types.ObjectId.isValid(id);
}
function toInventoryDTO(doc, productMeta) {
    return {
        _id: String(doc._id),
        sku: doc.sku,
        productId: String(doc.productId),
        productName: productMeta?.name,
        brand: productMeta?.brand,
        trackingMode: doc.trackingMode || productMeta?.trackingMode || 'serialized',
        branchId: doc.branchId,
        stock: Number(doc.stock ?? 0),
        reserved: Number(doc.reserved ?? 0),
        shipped: Number(doc.shipped ?? 0),
        quarantined: Number(doc.quarantined ?? 0),
        updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : undefined,
    };
}
function toDeviceDTO(doc, includeCost, productName) {
    const dto = {
        _id: String(doc._id),
        sku: doc.sku,
        productId: String(doc.productId),
        productName,
        branchId: doc.branchId,
        locationId: doc.locationId,
        imei: doc.imei,
        secondaryImei: doc.secondaryImei,
        serialNumber: doc.serialNumber,
        identifiers: Array.isArray(doc.identifiers) ? doc.identifiers : [],
        status: doc.status,
        ownership: doc.ownership,
        condition: doc.condition,
        reservedOrderId: doc.reservedOrderId ? String(doc.reservedOrderId) : undefined,
        reservationExpiresAt: doc.reservationExpiresAt instanceof Date
            ? doc.reservationExpiresAt.toISOString()
            : undefined,
        soldOrderId: doc.soldOrderId ? String(doc.soldOrderId) : undefined,
        soldAt: doc.soldAt instanceof Date ? doc.soldAt.toISOString() : undefined,
        warrantyExpiresAt: doc.warrantyExpiresAt instanceof Date
            ? doc.warrantyExpiresAt.toISOString()
            : undefined,
        createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : undefined,
        updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : undefined,
    };
    if (includeCost) {
        dto.currentCost = fromDecimal128(doc.currentCost);
    }
    return dto;
}
function toDeviceEventDTO(doc) {
    return {
        _id: String(doc._id),
        deviceId: String(doc.deviceId),
        type: doc.type,
        occurredAt: doc.occurredAt instanceof Date
            ? doc.occurredAt.toISOString()
            : new Date().toISOString(),
        actorId: doc.actorId ? String(doc.actorId) : undefined,
        actorName: doc.actorName,
        sourceType: doc.sourceType,
        sourceId: doc.sourceId,
        sourceCode: doc.sourceCode,
        fromStatus: doc.fromStatus,
        toStatus: doc.toStatus,
        branchId: doc.branchId,
        locationId: doc.locationId,
        amount: doc.amount !== undefined ? fromDecimal128(doc.amount) : undefined,
        payload: doc.payload ?? {},
    };
}
export async function listInventory(query) {
    const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(query.limit ?? '20'), 10) || 20));
    const skip = (page - 1) * limit;
    const filter = {};
    if (typeof query.sku === 'string' && query.sku.trim()) {
        filter.sku = query.sku.trim().toUpperCase();
    }
    if (typeof query.branchId === 'string' && query.branchId.trim()) {
        filter.branchId = query.branchId.trim().toUpperCase();
    }
    if (query.trackingMode === 'serialized' || query.trackingMode === 'bulk') {
        filter.trackingMode = query.trackingMode;
    }
    if (typeof query.q === 'string' && query.q.trim()) {
        const regex = new RegExp(escapeRegex(query.q.trim()), 'i');
        const matchingProducts = await Product.find({
            $or: [{ name: regex }, { brand: regex }, { 'variants.sku': regex }],
        })
            .select('_id')
            .lean();
        const productIds = matchingProducts.map((p) => p._id);
        filter.$or = [{ sku: regex }, ...(productIds.length > 0 ? [{ productId: { $in: productIds } }] : [])];
    }
    const [docs, total] = await Promise.all([
        Inventory.find(filter)
            .sort({ sku: 1, branchId: 1, _id: 1 })
            .skip(skip)
            .limit(limit)
            .lean(),
        Inventory.countDocuments(filter),
    ]);
    const productIds = Array.from(new Set(docs.map((d) => String(d.productId))));
    const products = productIds.length > 0
        ? await Product.find({ _id: { $in: productIds } })
            .select('_id name brand trackingMode')
            .lean()
        : [];
    const prodMap = new Map(products.map((p) => [
        String(p._id),
        { name: p.name, brand: p.brand, trackingMode: p.trackingMode },
    ]));
    return {
        data: docs.map((d) => toInventoryDTO(d, prodMap.get(String(d.productId)))),
        pageInfo: {
            page,
            limit,
            total,
            hasNext: skip + docs.length < total,
        },
    };
}
/**
 * Strictly read-only reconciliation between `inventory` buckets and `devices`
 * (where `ownership === 'store'`) for serialized SKUs. NEVER mutates inventory.
 */
export async function reconcileInventory(query) {
    const branchFilter = {};
    if (typeof query.branchId === 'string' && query.branchId.trim()) {
        branchFilter.branchId = query.branchId.trim().toUpperCase();
    }
    const [invDocs, deviceAgg] = await Promise.all([
        Inventory.find({ ...branchFilter, trackingMode: 'serialized' }).lean(),
        Device.aggregate([
            {
                $match: {
                    ...branchFilter,
                    ownership: 'store',
                    status: { $in: ['available', 'reserved', 'shipped', 'quarantined'] },
                },
            },
            {
                $group: {
                    _id: { sku: '$sku', branchId: '$branchId', status: '$status' },
                    count: { $sum: 1 },
                },
            },
        ]),
    ]);
    const invMap = new Map();
    for (const inv of invDocs) {
        const key = `${inv.sku}::${inv.branchId}`;
        invMap.set(key, {
            sku: inv.sku,
            branchId: inv.branchId,
            stock: Number(inv.stock ?? 0),
            reserved: Number(inv.reserved ?? 0),
            shipped: Number(inv.shipped ?? 0),
            quarantined: Number(inv.quarantined ?? 0),
        });
    }
    const devMap = new Map();
    for (const row of deviceAgg) {
        const { sku, branchId, status } = row._id;
        const key = `${sku}::${branchId}`;
        let entry = devMap.get(key);
        if (!entry) {
            entry = { sku, branchId, available: 0, reserved: 0, shipped: 0, quarantined: 0 };
            devMap.set(key, entry);
        }
        if (status === 'available')
            entry.available = row.count;
        else if (status === 'reserved')
            entry.reserved = row.count;
        else if (status === 'shipped')
            entry.shipped = row.count;
        else if (status === 'quarantined')
            entry.quarantined = row.count;
    }
    const allKeys = new Set([...invMap.keys(), ...devMap.keys()]);
    const discrepancies = [];
    for (const key of Array.from(allKeys).sort()) {
        const inv = invMap.get(key);
        const dev = devMap.get(key);
        const sku = inv?.sku ?? dev?.sku ?? '';
        const branchId = inv?.branchId ?? dev?.branchId ?? '';
        const invBuckets = {
            stock: inv?.stock ?? 0,
            reserved: inv?.reserved ?? 0,
            shipped: inv?.shipped ?? 0,
            quarantined: inv?.quarantined ?? 0,
        };
        const devBuckets = {
            available: dev?.available ?? 0,
            reserved: dev?.reserved ?? 0,
            shipped: dev?.shipped ?? 0,
            quarantined: dev?.quarantined ?? 0,
        };
        const diffs = {
            stock: invBuckets.stock - devBuckets.available,
            reserved: invBuckets.reserved - devBuckets.reserved,
            shipped: invBuckets.shipped - devBuckets.shipped,
            quarantined: invBuckets.quarantined - devBuckets.quarantined,
        };
        if (diffs.stock !== 0 ||
            diffs.reserved !== 0 ||
            diffs.shipped !== 0 ||
            diffs.quarantined !== 0) {
            discrepancies.push({
                sku,
                branchId,
                inventory: invBuckets,
                devices: devBuckets,
                diffs,
            });
        }
    }
    return {
        ok: discrepancies.length === 0,
        checkedSkus: allKeys.size,
        checkedAt: new Date().toISOString(),
        discrepancies,
    };
}
export async function listDevices(query, user) {
    const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(query.limit ?? '20'), 10) || 20));
    const skip = (page - 1) * limit;
    const filter = {};
    if (typeof query.imei === 'string' && query.imei.trim()) {
        const clean = query.imei.replace(/[\s-]+/g, '').trim();
        filter.$or = [
            { imei: clean },
            { secondaryImei: clean },
            { identifiers: `imei:${clean}` },
        ];
    }
    if (typeof query.sku === 'string' && query.sku.trim()) {
        filter.sku = query.sku.trim().toUpperCase();
    }
    if (typeof query.status === 'string' && query.status.trim()) {
        filter.status = query.status.trim();
    }
    if (typeof query.branchId === 'string' && query.branchId.trim()) {
        filter.branchId = query.branchId.trim().toUpperCase();
    }
    if (query.ownership === 'store' || query.ownership === 'customer') {
        filter.ownership = query.ownership;
    }
    if (typeof query.q === 'string' && query.q.trim()) {
        const regex = new RegExp(escapeRegex(query.q.trim()), 'i');
        const qOr = [
            { imei: regex },
            { secondaryImei: regex },
            { serialNumber: regex },
            { sku: regex },
            { identifiers: regex },
        ];
        if (filter.$or) {
            filter.$and = [{ $or: filter.$or }, { $or: qOr }];
            delete filter.$or;
        }
        else {
            filter.$or = qOr;
        }
    }
    const includeCost = userCanViewCost(user);
    const [docs, total] = await Promise.all([
        Device.find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
        Device.countDocuments(filter),
    ]);
    const productIds = Array.from(new Set(docs.map((d) => String(d.productId))));
    const products = productIds.length > 0
        ? await Product.find({ _id: { $in: productIds } })
            .select('_id name')
            .lean()
        : [];
    const prodNameMap = new Map(products.map((p) => [String(p._id), p.name]));
    return {
        data: docs.map((d) => toDeviceDTO(d, includeCost, prodNameMap.get(String(d.productId)))),
        pageInfo: {
            page,
            limit,
            total,
            hasNext: skip + docs.length < total,
        },
    };
}
export async function getDeviceById(id, user) {
    if (!isValidObjectId(id)) {
        throw new AppError(400, 'INVALID_ID', 'Mã thiết bị không hợp lệ.');
    }
    const doc = await Device.findById(id).lean();
    if (!doc) {
        throw new AppError(404, 'DEVICE_NOT_FOUND', 'Không tìm thấy thiết bị.');
    }
    const product = await Product.findById(doc.productId).select('name').lean();
    return toDeviceDTO(doc, userCanViewCost(user), product?.name);
}
export async function getDeviceEvents(deviceId, query) {
    if (!isValidObjectId(deviceId)) {
        throw new AppError(400, 'INVALID_ID', 'Mã thiết bị không hợp lệ.');
    }
    const exists = await Device.exists({ _id: deviceId });
    if (!exists) {
        throw new AppError(404, 'DEVICE_NOT_FOUND', 'Không tìm thấy thiết bị.');
    }
    const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(query.limit ?? '20'), 10) || 20));
    const skip = (page - 1) * limit;
    const filter = {
        deviceId: new mongoose.Types.ObjectId(deviceId),
    };
    if (typeof query.cursor === 'string' && query.cursor.includes('|')) {
        const [isoTime, rawId] = query.cursor.split('|');
        const cursorDate = new Date(isoTime);
        if (!Number.isNaN(cursorDate.getTime()) && isValidObjectId(rawId)) {
            const cursorObjId = new mongoose.Types.ObjectId(rawId);
            filter.$or = [
                { occurredAt: { $lt: cursorDate } },
                { occurredAt: cursorDate, _id: { $lt: cursorObjId } },
            ];
        }
    }
    const useCursor = typeof query.cursor === 'string' && query.cursor.includes('|');
    const [docs, total] = await Promise.all([
        DeviceEvent.find(filter)
            .sort({ occurredAt: -1, _id: -1 })
            .skip(useCursor ? 0 : skip)
            .limit(limit + 1)
            .lean(),
        DeviceEvent.countDocuments({ deviceId: new mongoose.Types.ObjectId(deviceId) }),
    ]);
    const hasNext = docs.length > limit;
    const pageDocs = hasNext ? docs.slice(0, limit) : docs;
    const last = pageDocs[pageDocs.length - 1];
    const nextCursor = hasNext && last
        ? `${(last.occurredAt instanceof Date ? last.occurredAt : new Date()).toISOString()}|${String(last._id)}`
        : null;
    return {
        data: pageDocs.map((d) => toDeviceEventDTO(d)),
        pageInfo: {
            page,
            limit,
            total,
            hasNext,
            nextCursor,
        },
    };
}
