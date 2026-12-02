import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { AppError, DEFAULT_LOCATIONS } from '../contracts/types.js';
import { ExternalEvent } from '../models/core.models.js';
import { Device, DeviceEvent, Inventory, InventoryMovement, Order, Payment, Shipment, } from '../models/operations.models.js';
import { addCalendarMonthsVn } from './warranties.service.js';
import { addVnd, fromDecimal128, parseVndBigInt, toDecimal128 } from '../utils/money.js';
import { assertNoDangerousKeys, escapeRegex, normalizeImei } from '../utils/sanitize.js';
import { writeAuditLog } from '../utils/audit.js';
const VN_OFFSET_MS = 7 * 3600_000;
// Strict forward-only DAG: rejects all backward or cross-branch transitions with 409
const ALLOWED_SHIPMENT_TRANSITIONS = {
    created: ['in_transit', 'delivered', 'failed'],
    in_transit: ['delivered', 'failed', 'returning'],
    delivered: [],
    failed: ['returning', 'returned'],
    returning: ['returned'],
    returned: [],
};
async function withTx(fn) {
    const session = await mongoose.startSession();
    try {
        let result;
        await session.withTransaction(async () => {
            result = await fn(session);
        }, {
            readConcern: { level: 'snapshot' },
            writeConcern: { w: 'majority' },
            readPreference: 'primary',
        });
        return result;
    }
    finally {
        await session.endSession();
    }
}
function genCode(prefix) {
    const vn = new Date(Date.now() + VN_OFFSET_MS);
    const y = vn.getUTCFullYear();
    const m = String(vn.getUTCMonth() + 1).padStart(2, '0');
    const d = String(vn.getUTCDate()).padStart(2, '0');
    const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
    return `${prefix}-${y}${m}${d}-${rand}`;
}
function toShipmentDTO(doc) {
    return {
        _id: String(doc._id),
        code: String(doc.code),
        orderId: String(doc.orderId),
        carrier: String(doc.carrier),
        trackingCode: String(doc.trackingCode),
        status: doc.status,
        imeis: Array.isArray(doc.imeis) ? doc.imeis : [],
        deviceIds: Array.isArray(doc.deviceIds) ? doc.deviceIds.map(String) : [],
        codAmount: fromDecimal128(doc.codAmount),
        codSettled: Boolean(doc.codSettled),
        codSettledAt: doc.codSettledAt instanceof Date ? doc.codSettledAt.toISOString() : undefined,
        deliveredAt: doc.deliveredAt instanceof Date ? doc.deliveredAt.toISOString() : undefined,
        createdBy: doc.createdBy ? String(doc.createdBy) : undefined,
        createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : undefined,
        updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : undefined,
    };
}
export async function listShipments(query) {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));
    const skip = (page - 1) * limit;
    const filter = {};
    if (query.status)
        filter.status = query.status;
    if (query.orderId) {
        if (!mongoose.isValidObjectId(query.orderId)) {
            throw new AppError(400, 'INVALID_ID', 'orderId không hợp lệ.');
        }
        filter.orderId = new mongoose.Types.ObjectId(query.orderId);
    }
    if (query.carrier)
        filter.carrier = query.carrier.trim();
    if (query.trackingCode)
        filter.trackingCode = query.trackingCode.trim();
    if (query.codSettled === 'true' || query.codSettled === 'false') {
        filter.codSettled = query.codSettled === 'true';
    }
    if (query.q && query.q.trim()) {
        const rx = new RegExp(escapeRegex(query.q.trim()), 'i');
        filter.$or = [{ code: rx }, { trackingCode: rx }, { carrier: rx }, { imeis: rx }];
    }
    const [docs, total] = await Promise.all([
        Shipment.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
        Shipment.countDocuments(filter),
    ]);
    return {
        data: docs.map((d) => toShipmentDTO(d)),
        pageInfo: {
            page,
            limit,
            total,
            hasNext: skip + docs.length < total,
            nextCursor: null,
        },
    };
}
export async function getShipmentById(id) {
    if (!mongoose.isValidObjectId(id)) {
        throw new AppError(400, 'INVALID_ID', 'ID vận đơn không hợp lệ.');
    }
    const doc = await Shipment.findById(id).lean();
    if (!doc) {
        throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Không tìm thấy vận đơn.');
    }
    return toShipmentDTO(doc);
}
export async function createShipment(body, user, requestId) {
    assertNoDangerousKeys(body, 3);
    const fieldErrors = {};
    if (!body.orderId || !mongoose.isValidObjectId(body.orderId)) {
        fieldErrors.orderId = 'orderId hợp lệ là bắt buộc.';
    }
    const carrier = typeof body.carrier === 'string' ? body.carrier.trim() : '';
    const trackingCode = typeof body.trackingCode === 'string' ? body.trackingCode.trim() : '';
    if (!carrier)
        fieldErrors.carrier = 'Đơn vị vận chuyển là bắt buộc.';
    if (!trackingCode)
        fieldErrors.trackingCode = 'Mã vận đơn là bắt buộc.';
    if (body.imeis !== undefined && !Array.isArray(body.imeis)) {
        fieldErrors.imeis = 'Danh sách IMEI phải là một mảng.';
    }
    if (Object.keys(fieldErrors).length > 0) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Dữ liệu tạo vận đơn không hợp lệ.', fieldErrors);
    }
    const rawImeis = Array.isArray(body.imeis) ? body.imeis : [];
    const scannedImeis = [];
    const scannedSet = new Set();
    for (const raw of rawImeis) {
        const normalized = normalizeImei(String(raw ?? ''));
        if (scannedSet.has(normalized)) {
            throw new AppError(422, 'IMEI_MISMATCH', `IMEI "${normalized}" bị quét trùng trong danh sách xuất giao.`, { imeis: 'Danh sách IMEI có phần tử trùng lặp.' });
        }
        scannedSet.add(normalized);
        scannedImeis.push(normalized);
    }
    const now = new Date();
    const created = await withTx(async (session) => {
        const order = await Order.findById(body.orderId).session(session);
        if (!order) {
            throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
        }
        if (order.status !== 'paid' && order.status !== 'confirmed_cod') {
            throw new AppError(409, 'ORDER_NOT_READY_TO_SHIP', `Đơn hàng ở trạng thái "${order.status}" chưa đủ điều kiện xuất giao (cần "paid" hoặc "confirmed_cod").`);
        }
        const existingActiveShipment = await Shipment.findOne({
            orderId: order._id,
            status: { $in: ['created', 'in_transit', 'delivered'] },
        }).session(session);
        if (existingActiveShipment) {
            throw new AppError(409, 'SHIPMENT_ALREADY_EXISTS', `Đơn hàng đã có vận đơn đang hoạt động (${existingActiveShipment.code}).`);
        }
        // Collect all serialized device IDs reserved for this order
        const expectedDeviceIds = [];
        for (const item of order.items) {
            if (item.trackingMode === 'serialized') {
                for (const dId of item.deviceIds) {
                    expectedDeviceIds.push(dId);
                }
            }
        }
        const expectedDevices = expectedDeviceIds.length > 0
            ? await Device.find({ _id: { $in: expectedDeviceIds } }).session(session)
            : [];
        if (expectedDevices.length !== expectedDeviceIds.length) {
            throw new AppError(409, 'DEVICE_RESERVATION_CONFLICT', 'Không tìm thấy đầy đủ thiết bị đã giữ chỗ cho đơn hàng.');
        }
        // Strict 100% IMEI match check (T20!)
        if (scannedImeis.length !== expectedDevices.length) {
            throw new AppError(422, 'IMEI_MISMATCH', `Số lượng IMEI quét (${scannedImeis.length}) không khớp với số thiết bị của đơn hàng (${expectedDevices.length}).`, { imeis: 'Số lượng IMEI không khớp với đơn hàng.' });
        }
        const matchedDeviceIds = new Set();
        for (const imei of scannedImeis) {
            const match = expectedDevices.find((dev) => dev.imei === imei || dev.identifiers.includes(`imei:${imei}`));
            if (!match || matchedDeviceIds.has(String(match._id))) {
                throw new AppError(422, 'IMEI_MISMATCH', `IMEI "${imei}" không thuộc danh sách thiết bị đã giữ chỗ cho đơn hàng ${order.code}.`, { imeis: `IMEI "${imei}" không khớp với đơn hàng.` });
            }
            if (match.status !== 'reserved' || String(match.reservedOrderId) !== String(order._id)) {
                throw new AppError(409, 'DEVICE_RESERVATION_CONFLICT', `Thiết bị IMEI "${imei}" không còn ở trạng thái giữ chỗ cho đơn hàng này.`);
            }
            matchedDeviceIds.add(String(match._id));
        }
        // Create Shipment first (so its _id is available as sourceId for device_events)
        const code = genCode('SHP');
        const codAmount = order.paymentMethod === 'cod' ? order.total : toDecimal128(0);
        let shipment;
        try {
            const [inserted] = await Shipment.create([
                {
                    code,
                    orderId: order._id,
                    carrier,
                    trackingCode,
                    status: 'created',
                    imeis: scannedImeis,
                    deviceIds: expectedDeviceIds,
                    codAmount,
                    codSettled: false,
                    createdBy: new mongoose.Types.ObjectId(user._id),
                },
            ], { session });
            shipment = inserted;
        }
        catch (err) {
            const mongoCode = typeof err === 'object' && err !== null && 'code' in err
                ? err.code
                : undefined;
            if (mongoCode === 11000) {
                throw new AppError(409, 'DUPLICATE_TRACKING_CODE', `Mã vận đơn "${trackingCode}" đã tồn tại cho đơn vị vận chuyển "${carrier}".`);
            }
            throw err;
        }
        // Transition each reserved serialized device -> shipped sequentially
        for (const dev of expectedDevices) {
            const updatedDev = await Device.findOneAndUpdate({ _id: dev._id, reservedOrderId: order._id, status: 'reserved' }, {
                $set: { status: 'shipped' },
                $unset: { reservedOrderId: '', reservationExpiresAt: '' },
            }, { new: true, session });
            if (!updatedDev) {
                throw new AppError(409, 'DEVICE_RESERVATION_CONFLICT', `Không thể xuất kho thiết bị ${dev.imei ?? String(dev._id)} vì trạng thái giữ chỗ đã thay đổi.`);
            }
            await DeviceEvent.create([
                {
                    deviceId: dev._id,
                    type: 'ship',
                    occurredAt: now,
                    actorId: new mongoose.Types.ObjectId(user._id),
                    actorName: user.name,
                    sourceType: 'shipment',
                    sourceId: String(shipment._id),
                    sourceCode: shipment.code,
                    fromStatus: 'reserved',
                    toStatus: 'shipped',
                    branchId: order.branchId,
                    locationId: dev.locationId,
                    payload: {
                        orderId: String(order._id),
                        orderCode: order.code,
                        carrier,
                        trackingCode,
                    },
                },
            ], { session });
        }
        // Update Inventory: reserved -qty, shipped +qty per SKU sequentially
        const skuQtyMap = new Map();
        for (const item of order.items) {
            const prev = skuQtyMap.get(item.sku);
            if (prev) {
                prev.qty += item.quantity;
            }
            else {
                skuQtyMap.set(item.sku, {
                    qty: item.quantity,
                    productId: item.productId,
                    trackingMode: item.trackingMode,
                });
            }
        }
        for (const [sku, info] of skuQtyMap.entries()) {
            const invRes = await Inventory.updateOne({ sku, branchId: order.branchId, reserved: { $gte: info.qty } }, { $inc: { reserved: -info.qty, shipped: info.qty } }, { session });
            if (invRes.matchedCount !== 1) {
                throw new AppError(409, 'INVENTORY_INVARIANT_VIOLATION', `Số lượng giữ chỗ (reserved) cho SKU "${sku}" không đủ để xuất giao.`);
            }
            if (info.trackingMode === 'bulk') {
                await InventoryMovement.create([
                    {
                        sku,
                        productId: info.productId,
                        branchId: order.branchId,
                        type: 'ship',
                        bucket: 'reserved',
                        delta: -info.qty,
                        sourceType: 'shipment',
                        sourceId: String(shipment._id),
                        actorId: new mongoose.Types.ObjectId(user._id),
                        occurredAt: now,
                    },
                ], { session });
                await InventoryMovement.create([
                    {
                        sku,
                        productId: info.productId,
                        branchId: order.branchId,
                        type: 'ship',
                        bucket: 'shipped',
                        delta: info.qty,
                        sourceType: 'shipment',
                        sourceId: String(shipment._id),
                        actorId: new mongoose.Types.ObjectId(user._id),
                        occurredAt: now,
                    },
                ], { session });
            }
        }
        order.status = 'shipped';
        await order.save({ session });
        await writeAuditLog({
            actorId: user._id,
            action: 'shipment.create',
            targetType: 'shipment',
            targetId: String(shipment._id),
            requestId,
            changedFields: {
                code: shipment.code,
                orderId: String(order._id),
                carrier,
                trackingCode,
                deviceCount: expectedDevices.length,
            },
        }, session);
        return shipment.toObject();
    });
    return toShipmentDTO(created);
}
export async function processShippingEvent(body, actor, requestId) {
    assertNoDangerousKeys(body, 3);
    const eventId = typeof body.eventId === 'string' ? body.eventId.trim() : '';
    const nextStatus = (body.status ?? body.eventType ?? '');
    const validTargets = [
        'in_transit',
        'delivered',
        'failed',
        'returning',
        'returned',
    ];
    const fieldErrors = {};
    if (!eventId)
        fieldErrors.eventId = 'eventId là bắt buộc để chống xử lý trùng lặp.';
    if (!validTargets.includes(nextStatus)) {
        fieldErrors.status =
            'Trạng thái sự kiện vận chuyển không hợp lệ (in_transit | delivered | failed | returning | returned).';
    }
    if (!body.shipmentId && (!body.carrier || !body.trackingCode)) {
        fieldErrors.trackingCode = 'Cần cung cấp shipmentId hoặc cặp (carrier, trackingCode).';
    }
    if (body.shipmentId && !mongoose.isValidObjectId(body.shipmentId)) {
        fieldErrors.shipmentId = 'shipmentId không hợp lệ.';
    }
    if (Object.keys(fieldErrors).length > 0) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Payload sự kiện vận chuyển không hợp lệ.', fieldErrors);
    }
    let eventTime = new Date();
    if (typeof body.occurredAt === 'string' && body.occurredAt.trim()) {
        const parsed = new Date(body.occurredAt);
        if (Number.isNaN(parsed.getTime())) {
            throw new AppError(422, 'VALIDATION_ERROR', 'occurredAt không phải ngày giờ ISO hợp lệ.', {
                occurredAt: 'Định dạng thời gian không hợp lệ.',
            });
        }
        eventTime = parsed;
    }
    return withTx(async (session) => {
        // 1. Resolve shipment
        let shipment = null;
        if (body.shipmentId) {
            shipment = await Shipment.findById(body.shipmentId).session(session);
        }
        else {
            shipment = await Shipment.findOne({
                carrier: body.carrier.trim(),
                trackingCode: body.trackingCode.trim(),
            }).session(session);
        }
        if (!shipment) {
            throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Không tìm thấy vận đơn tương ứng.');
        }
        const order = await Order.findById(shipment.orderId).session(session);
        if (!order) {
            throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng liên quan đến vận đơn.');
        }
        // 2. Deduplicate via ExternalEvent unique (source, eventId)
        const source = `shipping:${shipment.carrier}`;
        const existingEvent = await ExternalEvent.findOne({ source, eventId }).session(session).lean();
        if (existingEvent) {
            return {
                duplicate: true,
                data: toShipmentDTO(shipment.toObject()),
                orderStatus: order.status,
            };
        }
        // 3. Validate forward-only state machine (reject backward transitions with 409!)
        const prevStatus = shipment.status;
        const allowedNext = ALLOWED_SHIPMENT_TRANSITIONS[prevStatus] ?? [];
        if (!allowedNext.includes(nextStatus)) {
            throw new AppError(409, 'INVALID_SHIPMENT_TRANSITION', `Không thể chuyển trạng thái vận đơn từ "${prevStatus}" sang "${nextStatus}".`);
        }
        // 4. Record ExternalEvent inside transaction
        try {
            await ExternalEvent.create([
                {
                    source,
                    eventId,
                    eventType: nextStatus,
                    payload: {
                        shipmentId: String(shipment._id),
                        trackingCode: shipment.trackingCode,
                        fromStatus: prevStatus,
                        toStatus: nextStatus,
                        occurredAt: eventTime.toISOString(),
                        notes: body.notes,
                    },
                    status: 'processed',
                    processedAt: new Date(),
                },
            ], { session });
        }
        catch (err) {
            const mongoCode = typeof err === 'object' && err !== null && 'code' in err
                ? err.code
                : undefined;
            if (mongoCode === 11000) {
                return {
                    duplicate: true,
                    data: toShipmentDTO(shipment.toObject()),
                    orderStatus: order.status,
                };
            }
            throw err;
        }
        // 5. Execute state-specific domain invariants
        const actorObjId = actor ? new mongoose.Types.ObjectId(actor._id) : undefined;
        const actorName = actor?.name ?? `carrier:${shipment.carrier}`;
        if (nextStatus === 'in_transit') {
            shipment.status = 'in_transit';
        }
        else if (nextStatus === 'delivered') {
            shipment.status = 'delivered';
            shipment.deliveredAt = eventTime;
            // Transition devices shipped -> sold & decrement inventory.shipped
            for (const item of order.items) {
                const invRes = await Inventory.updateOne({ sku: item.sku, branchId: order.branchId, shipped: { $gte: item.quantity } }, { $inc: { shipped: -item.quantity } }, { session });
                if (invRes.matchedCount !== 1) {
                    throw new AppError(409, 'INVENTORY_INVARIANT_VIOLATION', `Số lượng đang giao (shipped) cho SKU "${item.sku}" không đủ để hoàn tất giao hàng.`);
                }
                if (item.trackingMode === 'bulk') {
                    await InventoryMovement.create([
                        {
                            sku: item.sku,
                            productId: item.productId,
                            branchId: order.branchId,
                            type: 'sale',
                            bucket: 'shipped',
                            delta: -item.quantity,
                            sourceType: 'shipment',
                            sourceId: String(shipment._id),
                            actorId: actorObjId,
                            occurredAt: eventTime,
                        },
                    ], { session });
                }
                else {
                    // Calculate calendar-month warranty expiry from order item snapshot!
                    const warrantyExpiresAt = addCalendarMonthsVn(eventTime, item.warrantyMonths);
                    for (const dId of item.deviceIds) {
                        const soldDev = await Device.findOneAndUpdate({ _id: dId, status: 'shipped' }, {
                            $set: {
                                status: 'sold',
                                ownership: 'customer',
                                soldOrderId: order._id,
                                soldAt: eventTime,
                                warrantyExpiresAt,
                            },
                            $unset: {
                                reservedOrderId: '',
                                reservationExpiresAt: '',
                            },
                        }, { new: true, session });
                        if (!soldDev) {
                            throw new AppError(409, 'DEVICE_STATUS_CONFLICT', `Thiết bị ${String(dId)} không ở trạng thái "shipped" khi xác nhận giao hàng.`);
                        }
                        await DeviceEvent.create([
                            {
                                deviceId: soldDev._id,
                                type: 'sale',
                                occurredAt: eventTime,
                                actorId: actorObjId,
                                actorName,
                                sourceType: 'shipment',
                                sourceId: String(shipment._id),
                                sourceCode: shipment.code,
                                fromStatus: 'shipped',
                                toStatus: 'sold',
                                branchId: order.branchId,
                                locationId: soldDev.locationId,
                                amount: item.finalPrice,
                                payload: {
                                    orderId: String(order._id),
                                    orderCode: order.code,
                                    warrantyMonths: item.warrantyMonths,
                                    warrantyExpiresAt: warrantyExpiresAt.toISOString(),
                                },
                            },
                        ], { session });
                    }
                }
            }
            // CRITICAL COD RULE (T21):
            // COD unpaid -> delivered_pending_settlement (NOT completed, NO captured cash!)
            // Paid / non-COD -> completed + fulfilledAt!
            if (order.paymentMethod === 'cod' && !shipment.codSettled) {
                order.status = 'delivered_pending_settlement';
            }
            else {
                order.status = 'completed';
                order.fulfilledAt = eventTime;
            }
            await order.save({ session });
        }
        else if (nextStatus === 'failed' || nextStatus === 'returning') {
            // T22: Failed delivery does NOT return devices to available or increase stock!
            shipment.status = nextStatus;
            order.status = 'returning';
            await order.save({ session });
        }
        else if (nextStatus === 'returned') {
            // Warehouse physical receipt of returned parcel: shipped -> quarantined (NEVER stock!)
            shipment.status = 'returned';
            for (const item of order.items) {
                const invRes = await Inventory.updateOne({ sku: item.sku, branchId: order.branchId, shipped: { $gte: item.quantity } }, { $inc: { shipped: -item.quantity, quarantined: item.quantity } }, { session });
                if (invRes.matchedCount !== 1) {
                    throw new AppError(409, 'INVENTORY_INVARIANT_VIOLATION', `Số lượng đang giao (shipped) cho SKU "${item.sku}" không đủ để nhập hoàn cách ly.`);
                }
                if (item.trackingMode === 'bulk') {
                    await InventoryMovement.create([
                        {
                            sku: item.sku,
                            productId: item.productId,
                            branchId: order.branchId,
                            type: 'return',
                            bucket: 'shipped',
                            delta: -item.quantity,
                            sourceType: 'shipment',
                            sourceId: String(shipment._id),
                            actorId: actorObjId,
                            occurredAt: eventTime,
                        },
                    ], { session });
                    await InventoryMovement.create([
                        {
                            sku: item.sku,
                            productId: item.productId,
                            branchId: order.branchId,
                            type: 'return',
                            bucket: 'quarantined',
                            delta: item.quantity,
                            sourceType: 'shipment',
                            sourceId: String(shipment._id),
                            actorId: actorObjId,
                            occurredAt: eventTime,
                        },
                    ], { session });
                }
                else {
                    for (const dId of item.deviceIds) {
                        const qDev = await Device.findOneAndUpdate({ _id: dId, status: 'shipped' }, {
                            $set: {
                                status: 'quarantined',
                                locationId: DEFAULT_LOCATIONS.QUARANTINE,
                                ownership: 'store',
                            },
                            $unset: {
                                reservedOrderId: '',
                                reservationExpiresAt: '',
                            },
                        }, { new: true, session });
                        if (!qDev) {
                            throw new AppError(409, 'DEVICE_STATUS_CONFLICT', `Thiết bị ${String(dId)} không ở trạng thái "shipped" khi nhận hoàn về kho.`);
                        }
                        await DeviceEvent.create([
                            {
                                deviceId: qDev._id,
                                type: 'delivery_failed',
                                occurredAt: eventTime,
                                actorId: actorObjId,
                                actorName,
                                sourceType: 'shipment',
                                sourceId: String(shipment._id),
                                sourceCode: shipment.code,
                                fromStatus: 'shipped',
                                toStatus: 'quarantined',
                                branchId: order.branchId,
                                locationId: DEFAULT_LOCATIONS.QUARANTINE,
                                payload: {
                                    orderId: String(order._id),
                                    orderCode: order.code,
                                    carrier: shipment.carrier,
                                    trackingCode: shipment.trackingCode,
                                    notes: body.notes,
                                },
                            },
                        ], { session });
                    }
                }
            }
            order.status = 'returning';
            await order.save({ session });
        }
        await shipment.save({ session });
        await writeAuditLog({
            actorId: actor?._id,
            action: `shipment.event.${nextStatus}`,
            targetType: 'shipment',
            targetId: String(shipment._id),
            requestId,
            changedFields: {
                eventId,
                fromStatus: prevStatus,
                toStatus: nextStatus,
                orderStatus: order.status,
            },
        }, session);
        return {
            duplicate: false,
            data: toShipmentDTO(shipment.toObject()),
            orderStatus: order.status,
        };
    });
}
export async function settleShipmentCod(id, body, user, requestId) {
    if (!mongoose.isValidObjectId(id)) {
        throw new AppError(400, 'INVALID_ID', 'ID vận đơn không hợp lệ.');
    }
    assertNoDangerousKeys(body, 2);
    let settledAt = new Date();
    if (typeof body.settledAt === 'string' && body.settledAt.trim()) {
        const parsed = new Date(body.settledAt);
        if (Number.isNaN(parsed.getTime())) {
            throw new AppError(422, 'VALIDATION_ERROR', 'settledAt không hợp lệ.', {
                settledAt: 'Định dạng thời gian không hợp lệ.',
            });
        }
        settledAt = parsed;
    }
    return withTx(async (session) => {
        const shipment = await Shipment.findById(id).session(session);
        if (!shipment) {
            throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Không tìm thấy vận đơn.');
        }
        if (shipment.status !== 'delivered') {
            throw new AppError(409, 'SHIPMENT_NOT_DELIVERED', `Chỉ có thể đối soát COD sau khi vận đơn đã giao thành công (hiện tại: "${shipment.status}").`);
        }
        if (shipment.codSettled) {
            throw new AppError(409, 'COD_ALREADY_SETTLED', 'Tiền COD của vận đơn này đã được đối soát trước đó.');
        }
        const codAmountStr = fromDecimal128(shipment.codAmount);
        if (parseVndBigInt(codAmountStr) <= 0n) {
            throw new AppError(409, 'NO_COD_AMOUNT', 'Vận đơn này không có khoản thu hộ COD.');
        }
        const order = await Order.findById(shipment.orderId).session(session);
        if (!order) {
            throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng liên quan.');
        }
        const providerTxId = typeof body.providerTransactionId === 'string' && body.providerTransactionId.trim()
            ? body.providerTransactionId.trim()
            : `COD-${shipment.code}`;
        const [payment] = await Payment.create([
            {
                orderId: order._id,
                kind: 'capture',
                status: 'succeeded',
                method: 'cod',
                amount: shipment.codAmount,
                currency: 'VND',
                provider: `cod:${shipment.carrier}`,
                providerTransactionId: providerTxId,
                evidenceRef: typeof body.evidenceRef === 'string' && body.evidenceRef.trim()
                    ? body.evidenceRef.trim()
                    : shipment.trackingCode,
                succeededAt: settledAt,
                createdBy: new mongoose.Types.ObjectId(user._id),
            },
        ], { session });
        const newCaptured = addVnd(fromDecimal128(order.financial.capturedAmount), codAmountStr);
        order.financial.capturedAmount = toDecimal128(newCaptured);
        order.status = 'completed';
        order.fulfilledAt = shipment.deliveredAt ?? settledAt;
        await order.save({ session });
        shipment.codSettled = true;
        shipment.codSettledAt = settledAt;
        await shipment.save({ session });
        await writeAuditLog({
            actorId: user._id,
            action: 'shipment.settle_cod',
            targetType: 'shipment',
            targetId: String(shipment._id),
            requestId,
            changedFields: {
                codAmount: codAmountStr,
                paymentId: String(payment._id),
                orderId: String(order._id),
                orderStatus: order.status,
            },
        }, session);
        return {
            shipment: toShipmentDTO(shipment.toObject()),
            paymentId: String(payment._id),
            orderStatus: order.status,
        };
    });
}
