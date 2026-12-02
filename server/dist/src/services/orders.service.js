import mongoose from 'mongoose';
import { AppError, BUSINESS_LIMITS, DEFAULT_BRANCH_ID, hasRolePermission, } from '../contracts/types.js';
import { Customer, Outbox, Product } from '../models/core.models.js';
import { Device, DeviceEvent, Inventory, InventoryMovement, Order, Promotion, ShiftClosing, } from '../models/operations.models.js';
import { writeAuditLog } from '../utils/audit.js';
import { generateDocCode } from '../utils/codeGen.js';
import { checkIdempotency, hashPayload, saveIdempotency, } from '../utils/idempotency.js';
import { fromDecimal128, parseVndBigInt, toDecimal128 } from '../utils/money.js';
import { assertNoDangerousKeys, escapeRegex, normalizeImei, normalizeSku, } from '../utils/sanitize.js';
import { addCalendarMonths, runInTransaction } from '../utils/transaction.js';
const RESERVATION_TTL_MINUTES = 15;
const COD_RESERVATION_TTL_DAYS = 7;
const VALID_PAYMENT_METHODS = ['cash', 'transfer', 'cod', 'card'];
const CANCELLABLE_ORDER_STATUSES = [
    'pending_payment',
    'confirmed_cod',
    'paid',
];
function getUserRoles(user) {
    return Array.isArray(user.roles) && user.roles.length > 0 ? user.roles : [user.role];
}
function userHasPermission(user, permission) {
    return hasRolePermission(getUserRoles(user), permission, Boolean(user.canViewCost));
}
function isValidObjectId(id) {
    return typeof id === 'string' && mongoose.Types.ObjectId.isValid(id);
}
function computeAllowedActions(status, channel) {
    const actions = [];
    if (status === 'pending_payment') {
        actions.push('capture_payment', 'cancel');
    }
    else if (status === 'confirmed_cod') {
        actions.push('capture_payment', 'ship', 'cancel');
    }
    else if (status === 'paid') {
        if (channel === 'store') {
            actions.push('handover', 'cancel');
        }
        else {
            actions.push('ship', 'handover', 'cancel');
        }
    }
    else if (status === 'completed') {
        actions.push('return', 'warranty');
    }
    return actions;
}
export function toOrderDTO(doc, includeCost) {
    const rawItems = doc.items ?? [];
    const items = rawItems.map((item) => {
        const mapped = {
            sku: item.sku,
            productId: String(item.productId),
            productName: item.productName,
            trackingMode: item.trackingMode,
            deviceIds: Array.isArray(item.deviceIds) ? item.deviceIds.map((id) => String(id)) : [],
            imeis: Array.isArray(item.imeis) ? item.imeis : [],
            quantity: item.quantity,
            unitPrice: fromDecimal128(item.unitPrice),
            discount: fromDecimal128(item.discount),
            finalPrice: fromDecimal128(item.finalPrice),
            warrantyMonths: item.warrantyMonths,
            promotionId: item.promotionId ? String(item.promotionId) : undefined,
        };
        if (includeCost) {
            mapped.unitCosts = Array.isArray(item.unitCosts)
                ? item.unitCosts.map((c) => fromDecimal128(c))
                : [];
        }
        return mapped;
    });
    const financial = doc.financial ?? {};
    const status = doc.status;
    const channel = doc.channel;
    return {
        _id: String(doc._id),
        code: doc.code,
        channel,
        branchId: doc.branchId,
        customerId: doc.customerId ? String(doc.customerId) : undefined,
        customerName: doc.customerName,
        customerPhone: doc.customerPhone,
        status,
        currency: 'VND',
        items,
        subtotal: fromDecimal128(doc.subtotal),
        discountTotal: fromDecimal128(doc.discountTotal),
        deliveryFee: fromDecimal128(doc.deliveryFee),
        total: fromDecimal128(doc.total),
        paymentMethod: doc.paymentMethod,
        financial: {
            capturedAmount: fromDecimal128(financial.capturedAmount),
            refundedAmount: fromDecimal128(financial.refundedAmount),
            refundReserved: fromDecimal128(financial.refundReserved),
        },
        shippingAddress: doc.shippingAddress,
        reservationExpiresAt: doc.reservationExpiresAt instanceof Date
            ? doc.reservationExpiresAt.toISOString()
            : undefined,
        fulfilledAt: doc.fulfilledAt instanceof Date ? doc.fulfilledAt.toISOString() : undefined,
        shiftId: doc.shiftId ? String(doc.shiftId) : undefined,
        tradeInId: doc.tradeInId ? String(doc.tradeInId) : undefined,
        returnId: doc.returnId ? String(doc.returnId) : undefined,
        promotionId: doc.promotionId ? String(doc.promotionId) : undefined,
        promotionCode: doc.promotionCode,
        notes: doc.notes,
        allowedActions: computeAllowedActions(status, channel),
        createdBy: doc.createdBy ? String(doc.createdBy) : undefined,
        createdAt: doc.createdAt instanceof Date
            ? doc.createdAt.toISOString()
            : new Date().toISOString(),
        updatedAt: doc.updatedAt instanceof Date
            ? doc.updatedAt.toISOString()
            : new Date().toISOString(),
    };
}
export async function listOrders(query, user) {
    const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(query.limit ?? '20'), 10) || 20));
    const skip = (page - 1) * limit;
    const filter = {};
    if (typeof query.status === 'string' && query.status.trim()) {
        filter.status = query.status.trim();
    }
    if (query.channel === 'store' || query.channel === 'online') {
        filter.channel = query.channel;
    }
    if (typeof query.code === 'string' && query.code.trim()) {
        filter.code = query.code.trim().toUpperCase();
    }
    if (isValidObjectId(query.customerId)) {
        filter.customerId = new mongoose.Types.ObjectId(query.customerId);
    }
    if (typeof query.branchId === 'string' && query.branchId.trim()) {
        filter.branchId = query.branchId.trim().toUpperCase();
    }
    if (typeof query.q === 'string' && query.q.trim()) {
        const regex = new RegExp(escapeRegex(query.q.trim()), 'i');
        filter.$or = [
            { code: regex },
            { customerName: regex },
            { customerPhone: regex },
            { 'items.sku': regex },
            { 'items.imeis': regex },
        ];
    }
    const includeCost = userHasPermission(user, 'reports:cost');
    const [docs, total] = await Promise.all([
        Order.find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
        Order.countDocuments(filter),
    ]);
    return {
        data: docs.map((d) => toOrderDTO(d, includeCost)),
        pageInfo: {
            page,
            limit,
            total,
            hasNext: skip + docs.length < total,
        },
    };
}
export async function listMyOrders(query, user) {
    const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(query.limit ?? '20'), 10) || 20));
    const skip = (page - 1) * limit;
    if (!user.customerId || !isValidObjectId(user.customerId)) {
        return {
            data: [],
            pageInfo: { page, limit, total: 0, hasNext: false },
        };
    }
    const filter = {
        customerId: new mongoose.Types.ObjectId(user.customerId),
    };
    if (typeof query.status === 'string' && query.status.trim()) {
        filter.status = query.status.trim();
    }
    const [docs, total] = await Promise.all([
        Order.find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
        Order.countDocuments(filter),
    ]);
    return {
        // Strictly strip unitCosts for customer-facing orders
        data: docs.map((d) => toOrderDTO(d, false)),
        pageInfo: {
            page,
            limit,
            total,
            hasNext: skip + docs.length < total,
        },
    };
}
export async function getOrderById(id, user) {
    if (!isValidObjectId(id)) {
        throw new AppError(400, 'INVALID_ID', 'Mã đơn hàng không hợp lệ.');
    }
    const doc = await Order.findById(id).lean();
    if (!doc) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
    }
    const canReadAll = userHasPermission(user, 'orders:read') || userHasPermission(user, 'payments:capture');
    const isOwner = Boolean(user.customerId && doc.customerId && String(doc.customerId) === String(user.customerId));
    if (!canReadAll && !isOwner) {
        throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập đơn hàng này.');
    }
    const includeCost = canReadAll && userHasPermission(user, 'reports:cost');
    return toOrderDTO(doc, includeCost);
}
export async function createOrder(input, user, idempotencyKey, requestId) {
    assertNoDangerousKeys(input, 5);
    const canSellPos = userHasPermission(user, 'pos:sell');
    const requestedChannel = input.channel === 'store' || input.channel === 'online'
        ? input.channel
        : canSellPos
            ? 'store'
            : 'online';
    if (requestedChannel === 'store' && !canSellPos) {
        throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền bán hàng tại quầy (pos:sell).');
    }
    // Mandatory Idempotency-Key for online checkout (T12, T13)
    if (requestedChannel === 'online' && !idempotencyKey) {
        throw new AppError(422, 'IDEMPOTENCY_KEY_REQUIRED', 'Đặt hàng trực tuyến bắt buộc phải gửi kèm header Idempotency-Key.', { idempotencyKey: 'Thiếu header Idempotency-Key.' });
    }
    const actorScope = `user:${user._id}`;
    const operation = 'order:create';
    const payloadHash = hashPayload(input);
    // Fast-path idempotency check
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
    if (!Array.isArray(input.items) || input.items.length === 0) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Đơn hàng phải có ít nhất 1 sản phẩm.', {
            items: 'Giỏ hàng đang trống.',
        });
    }
    if (input.items.length > 50) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Đơn hàng tối đa 50 dòng sản phẩm.', {
            items: 'Vượt quá 50 dòng sản phẩm.',
        });
    }
    const branchId = typeof input.branchId === 'string' && input.branchId.trim()
        ? input.branchId.trim().toUpperCase()
        : DEFAULT_BRANCH_ID;
    const paymentMethod = input.paymentMethod && VALID_PAYMENT_METHODS.includes(input.paymentMethod)
        ? input.paymentMethod
        : requestedChannel === 'store'
            ? 'cash'
            : 'transfer';
    if (requestedChannel === 'online') {
        if (!input.shippingAddress ||
            !input.shippingAddress.recipient?.trim() ||
            !input.shippingAddress.phone?.trim() ||
            !input.shippingAddress.address?.trim()) {
            throw new AppError(422, 'SHIPPING_ADDRESS_REQUIRED', 'Đơn hàng trực tuyến cần đầy đủ thông tin người nhận, số điện thoại và địa chỉ giao hàng.', { shippingAddress: 'Thiếu thông tin giao hàng.' });
        }
    }
    // Resolve customer profile & ownership
    let customerObjId;
    let customerName = typeof input.customerName === 'string' && input.customerName.trim()
        ? input.customerName.trim()
        : requestedChannel === 'store'
            ? 'Khách lẻ tại quầy'
            : user.name;
    let customerPhone = typeof input.customerPhone === 'string' && input.customerPhone.trim()
        ? input.customerPhone.trim()
        : input.shippingAddress?.phone?.trim();
    const isStaff = canSellPos || userHasPermission(user, 'orders:read');
    if (!isStaff) {
        // Non-staff customer: strictly bind order to own customerId
        if (user.customerId && isValidObjectId(user.customerId)) {
            customerObjId = new mongoose.Types.ObjectId(user.customerId);
            const cust = await Customer.findById(customerObjId).lean();
            if (cust) {
                customerName = cust.fullName;
                if (!customerPhone)
                    customerPhone = cust.phoneNormalized;
            }
        }
    }
    else if (input.customerId) {
        if (!isValidObjectId(input.customerId)) {
            throw new AppError(422, 'VALIDATION_ERROR', 'Mã khách hàng không hợp lệ.', {
                customerId: 'Mã khách hàng không hợp lệ.',
            });
        }
        const cust = await Customer.findById(input.customerId).lean();
        if (!cust) {
            throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Không tìm thấy hồ sơ khách hàng.');
        }
        customerObjId = cust._id;
        customerName = cust.fullName;
        if (!customerPhone)
            customerPhone = cust.phoneNormalized;
    }
    // Check shift for store channel (reject explicitly closed shift; attach active shift if open)
    let resolvedShiftId;
    if (requestedChannel === 'store') {
        if (input.shiftId) {
            if (!isValidObjectId(input.shiftId)) {
                throw new AppError(422, 'INVALID_SHIFT', 'Mã ca bán hàng không hợp lệ.', {
                    shiftId: 'Mã ca bán hàng không hợp lệ.',
                });
            }
            const shift = await ShiftClosing.findById(input.shiftId).lean();
            if (!shift || shift.status !== 'open') {
                throw new AppError(409, 'SHIFT_NOT_OPEN', 'Ca bán hàng được chọn không còn mở. Vui lòng mở ca mới trước khi bán hàng tại quầy.');
            }
            resolvedShiftId = shift._id;
        }
        else {
            const ownShift = await ShiftClosing.findOne({
                cashierId: new mongoose.Types.ObjectId(user._id),
                branchId,
                status: 'open',
            })
                .sort({ openedAt: -1 })
                .lean();
            if (ownShift) {
                resolvedShiftId = ownShift._id;
            }
            else {
                const branchShift = await ShiftClosing.findOne({
                    branchId,
                    status: 'open',
                })
                    .sort({ openedAt: -1 })
                    .lean();
                if (branchShift) {
                    resolvedShiftId = branchShift._id;
                }
            }
        }
    }
    // Merge/validate requested lines by SKU and fetch authoritative prices from products.variants[]
    const fieldErrors = {};
    const mergedLines = new Map();
    const seenRequestedDeviceIds = new Set();
    for (let i = 0; i < input.items.length; i += 1) {
        const raw = input.items[i];
        if (!raw || typeof raw !== 'object') {
            fieldErrors[`items[${i}]`] = 'Dòng sản phẩm không hợp lệ.';
            continue;
        }
        let sku;
        try {
            sku = normalizeSku(raw.sku);
        }
        catch {
            fieldErrors[`items[${i}].sku`] = 'Mã SKU không hợp lệ.';
            continue;
        }
        const qty = Number(raw.quantity);
        if (!Number.isInteger(qty) || qty < 1) {
            fieldErrors[`items[${i}].quantity`] = 'Số lượng phải là số nguyên dương (>= 1).';
            continue;
        }
        const devIds = [];
        if (Array.isArray(raw.deviceIds)) {
            for (const id of raw.deviceIds) {
                if (!isValidObjectId(id)) {
                    fieldErrors[`items[${i}].deviceIds`] = 'Danh sách deviceId chứa mã không hợp lệ.';
                    break;
                }
                if (seenRequestedDeviceIds.has(id)) {
                    fieldErrors[`items[${i}].deviceIds`] = 'Một thiết bị không được xuất hiện hai lần trong cùng đơn hàng.';
                    break;
                }
                seenRequestedDeviceIds.add(id);
                devIds.push(id);
            }
            if (devIds.length > 0 && devIds.length !== qty) {
                fieldErrors[`items[${i}].deviceIds`] = `Số lượng deviceIds (${devIds.length}) phải khớp với quantity (${qty}).`;
            }
        }
        const imeis = [];
        if (Array.isArray(raw.imeis) && devIds.length === 0) {
            for (const rawImei of raw.imeis) {
                try {
                    imeis.push(normalizeImei(rawImei));
                }
                catch {
                    fieldErrors[`items[${i}].imeis`] = `IMEI "${String(rawImei)}" không hợp lệ.`;
                    break;
                }
            }
            if (imeis.length > 0 && imeis.length !== qty) {
                fieldErrors[`items[${i}].imeis`] = `Số lượng IMEI (${imeis.length}) phải khớp với quantity (${qty}).`;
            }
        }
        let expectedUnitPrice;
        if (raw.expectedUnitPrice !== undefined) {
            expectedUnitPrice = parseVndBigInt(raw.expectedUnitPrice, {
                field: `items[${i}].expectedUnitPrice`,
            });
        }
        const existing = mergedLines.get(sku);
        if (existing) {
            existing.quantity += qty;
            existing.requestedDeviceIds.push(...devIds);
            existing.requestedImeis.push(...imeis);
        }
        else {
            mergedLines.set(sku, {
                sku,
                quantity: qty,
                requestedDeviceIds: devIds,
                requestedImeis: imeis,
                expectedUnitPrice,
            });
        }
    }
    if (Object.keys(fieldErrors).length > 0) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Thông tin giỏ hàng không hợp lệ.', fieldErrors);
    }
    const allSkus = Array.from(mergedLines.keys()).sort();
    const products = await Product.find({
        active: true,
        'variants.sku': { $in: allSkus },
    })
        .select('_id name trackingMode active variants')
        .lean();
    const variantCatalogMap = new Map();
    for (const prod of products) {
        for (const v of prod.variants) {
            variantCatalogMap.set(v.sku, {
                productId: prod._id,
                productName: prod.name,
                trackingMode: prod.trackingMode,
                priceBigInt: parseVndBigInt(fromDecimal128(v.price)),
                warrantyMonths: Number(v.warrantyMonths ?? 12),
                active: Boolean(prod.active && v.active),
            });
        }
    }
    // Build authoritative prepared lines (NEVER trusting client unitPrice — T11!)
    const preparedLines = [];
    let totalSerializedCount = 0;
    let subtotalBigInt = 0n;
    for (const sku of allSkus) {
        const reqLine = mergedLines.get(sku);
        const cat = variantCatalogMap.get(sku);
        if (!cat || !cat.active) {
            throw new AppError(422, 'SKU_UNAVAILABLE', `SKU "${sku}" không tồn tại hoặc đã ngừng kinh doanh.`, { items: `SKU "${sku}" không khả dụng.` });
        }
        if (reqLine.expectedUnitPrice !== undefined &&
            reqLine.expectedUnitPrice !== cat.priceBigInt) {
            throw new AppError(409, 'PRICE_CHANGED', `Giá bán của SKU "${sku}" đã thay đổi trên hệ thống (${cat.priceBigInt.toString()}đ). Vui lòng xác nhận lại giá mới.`);
        }
        if (cat.trackingMode === 'serialized') {
            totalSerializedCount += reqLine.quantity;
            if (totalSerializedCount > BUSINESS_LIMITS.MAX_SERIALIZED_DEVICES_PER_ORDER) {
                throw new AppError(422, 'ORDER_DEVICE_LIMIT_EXCEEDED', `Một đơn hàng chỉ được mua tối đa ${BUSINESS_LIMITS.MAX_SERIALIZED_DEVICES_PER_ORDER} thiết bị theo IMEI/Serial.`, {
                    items: `Vượt quá giới hạn ${BUSINESS_LIMITS.MAX_SERIALIZED_DEVICES_PER_ORDER} thiết bị/đơn.`,
                });
            }
        }
        subtotalBigInt += cat.priceBigInt * BigInt(reqLine.quantity);
        preparedLines.push({
            sku,
            productId: cat.productId,
            productName: cat.productName,
            trackingMode: cat.trackingMode,
            quantity: reqLine.quantity,
            unitPriceBigInt: cat.priceBigInt,
            warrantyMonths: cat.warrantyMonths,
            requestedDeviceIds: reqLine.requestedDeviceIds,
            requestedImeis: reqLine.requestedImeis,
        });
    }
    // Validate optional promotion before entering transaction (quota atomically checked inside tx!)
    const promoCode = typeof input.promotionCode === 'string' && input.promotionCode.trim()
        ? input.promotionCode.trim().toUpperCase()
        : undefined;
    let promoDoc = null;
    if (promoCode) {
        const nowCheck = new Date();
        const foundPromo = await Promotion.findOne({ code: promoCode }).lean();
        if (!foundPromo || !foundPromo.active) {
            throw new AppError(422, 'PROMO_INVALID', `Mã khuyến mãi "${promoCode}" không hợp lệ hoặc đã ngừng áp dụng.`, {
                promotionCode: 'Mã khuyến mãi không khả dụng.',
            });
        }
        if (nowCheck < foundPromo.startAt || nowCheck > foundPromo.endAt) {
            throw new AppError(422, 'PROMO_EXPIRED', `Mã khuyến mãi "${promoCode}" ngoài thời gian áp dụng.`, {
                promotionCode: 'Mã khuyến mãi đã hết hạn hoặc chưa bắt đầu.',
            });
        }
        const minOrder = foundPromo.minOrderTotal
            ? parseVndBigInt(fromDecimal128(foundPromo.minOrderTotal))
            : undefined;
        if (minOrder !== undefined && subtotalBigInt < minOrder) {
            throw new AppError(422, 'PROMO_MIN_TOTAL_NOT_MET', `Đơn hàng chưa đạt giá trị tối thiểu (${minOrder.toString()}đ) để áp dụng mã "${promoCode}".`, { promotionCode: 'Chưa đạt giá trị tối thiểu.' });
        }
        const applicableSkus = Array.isArray(foundPromo.applicableSkus) && foundPromo.applicableSkus.length > 0
            ? foundPromo.applicableSkus.map((s) => s.toUpperCase())
            : undefined;
        if (applicableSkus) {
            const hasMatchingSku = preparedLines.some((l) => applicableSkus.includes(l.sku));
            if (!hasMatchingSku) {
                throw new AppError(422, 'PROMO_SKU_NOT_APPLICABLE', `Mã khuyến mãi "${promoCode}" không áp dụng cho các SKU trong giỏ hàng.`, { promotionCode: 'Mã khuyến mãi không áp dụng cho sản phẩm đã chọn.' });
            }
        }
        promoDoc = {
            _id: foundPromo._id,
            code: foundPromo.code,
            type: foundPromo.type,
            value: parseVndBigInt(fromDecimal128(foundPromo.value)),
            maxDiscount: foundPromo.maxDiscount
                ? parseVndBigInt(fromDecimal128(foundPromo.maxDiscount))
                : undefined,
            minOrderTotal: minOrder,
            applicableSkus,
        };
    }
    // Compute exact BigInt VND discount
    let discountTotalBigInt = 0n;
    if (promoDoc) {
        let eligibleSubtotal = subtotalBigInt;
        if (promoDoc.applicableSkus) {
            eligibleSubtotal = 0n;
            for (const line of preparedLines) {
                if (promoDoc.applicableSkus.includes(line.sku)) {
                    eligibleSubtotal += line.unitPriceBigInt * BigInt(line.quantity);
                }
            }
        }
        if (promoDoc.type === 'fixed') {
            discountTotalBigInt = promoDoc.value > eligibleSubtotal ? eligibleSubtotal : promoDoc.value;
        }
        else {
            // Percent discount using pure BigInt integer arithmetic
            discountTotalBigInt = (eligibleSubtotal * promoDoc.value) / 100n;
            if (promoDoc.maxDiscount !== undefined && discountTotalBigInt > promoDoc.maxDiscount) {
                discountTotalBigInt = promoDoc.maxDiscount;
            }
            if (discountTotalBigInt > eligibleSubtotal) {
                discountTotalBigInt = eligibleSubtotal;
            }
        }
    }
    const deliveryFeeBigInt = 0n;
    const totalBigInt = subtotalBigInt - discountTotalBigInt + deliveryFeeBigInt;
    // Pre-generate Order ID & code BEFORE transaction so retries remain deterministic
    const orderId = new mongoose.Types.ObjectId();
    const orderCode = generateDocCode(requestedChannel === 'store' ? 'POS' : 'ONL');
    const actorObjId = new mongoose.Types.ObjectId(user._id);
    const includeCost = isStaff && userHasPermission(user, 'reports:cost');
    return runInTransaction(async (session) => {
        // 1. Re-check idempotency inside transaction
        if (idempotencyKey) {
            const idem = await checkIdempotency({ actorScope, operation, key: idempotencyKey, payloadHash }, session);
            if (idem.hit) {
                return { statusCode: idem.statusCode ?? 201, data: idem.response };
            }
        }
        const now = new Date();
        const isCodOnline = requestedChannel === 'online' && paymentMethod === 'cod';
        const orderStatus = isCodOnline ? 'confirmed_cod' : 'pending_payment';
        const reservationExpiresAt = isCodOnline
            ? new Date(now.getTime() + COD_RESERVATION_TTL_DAYS * 24 * 3600_000)
            : new Date(now.getTime() + RESERVATION_TTL_MINUTES * 60_000);
        // 2. Atomically reserve promotion quota inside transaction (T15!)
        if (promoDoc) {
            const promoResult = await Promotion.updateOne({
                _id: promoDoc._id,
                active: true,
                startAt: { $lte: now },
                endAt: { $gte: now },
                $expr: { $lt: [{ $add: ['$reservedCount', '$usedCount'] }, '$quota'] },
            }, { $inc: { reservedCount: 1 } }, { session });
            if (promoResult.matchedCount !== 1) {
                throw new AppError(409, 'PROMO_QUOTA_EXCEEDED', `Mã khuyến mãi "${promoDoc.code}" đã hết lượt sử dụng.`);
            }
        }
        // 3. Sequentially reserve inventory & devices per SKU (deterministic order prevents deadlocks)
        const orderItems = [];
        const claimedDeviceIds = new Set();
        let remainingDiscountToAllocate = discountTotalBigInt;
        for (let idx = 0; idx < preparedLines.length; idx += 1) {
            const line = preparedLines[idx];
            // Atomic conditional inventory update (T09, T10, N04!)
            const invUpdate = await Inventory.updateOne({ sku: line.sku, branchId, stock: { $gte: line.quantity } }, { $inc: { stock: -line.quantity, reserved: line.quantity } }, { session });
            if (invUpdate.matchedCount !== 1) {
                throw new AppError(409, 'OUT_OF_STOCK', `Sản phẩm SKU "${line.sku}" không đủ tồn khả dụng để giữ hàng (cần ${line.quantity}).`);
            }
            const lineDeviceIds = [];
            const lineImeis = [];
            const lineUnitCosts = [];
            if (line.trackingMode === 'serialized') {
                for (let u = 0; u < line.quantity; u += 1) {
                    const deviceFilter = {
                        sku: line.sku,
                        branchId,
                        status: 'available',
                        ownership: 'store',
                    };
                    if (line.requestedDeviceIds[u]) {
                        deviceFilter._id = new mongoose.Types.ObjectId(line.requestedDeviceIds[u]);
                    }
                    else if (line.requestedImeis[u]) {
                        deviceFilter.imei = line.requestedImeis[u];
                    }
                    const reservedDevice = await Device.findOneAndUpdate(deviceFilter, {
                        $set: {
                            status: 'reserved',
                            reservedOrderId: orderId,
                            reservationExpiresAt,
                        },
                    }, {
                        session,
                        sort: { _id: 1 },
                        returnDocument: 'after',
                    });
                    if (!reservedDevice) {
                        throw new AppError(409, 'OUT_OF_STOCK', `Thiết bị SKU "${line.sku}" không còn khả dụng hoặc đã được đơn hàng khác giữ trước.`);
                    }
                    const devIdStr = String(reservedDevice._id);
                    if (claimedDeviceIds.has(devIdStr)) {
                        throw new AppError(409, 'DUPLICATE_DEVICE_IN_ORDER', 'Thiết bị bị trùng lặp trong cùng đơn hàng.');
                    }
                    claimedDeviceIds.add(devIdStr);
                    lineDeviceIds.push(reservedDevice._id);
                    if (reservedDevice.imei) {
                        lineImeis.push(reservedDevice.imei);
                    }
                    lineUnitCosts.push(reservedDevice.currentCost);
                    await DeviceEvent.create([
                        {
                            deviceId: reservedDevice._id,
                            type: 'reserve',
                            occurredAt: now,
                            actorId: actorObjId,
                            actorName: user.name,
                            sourceType: 'order',
                            sourceId: String(orderId),
                            sourceCode: orderCode,
                            fromStatus: 'available',
                            toStatus: 'reserved',
                            branchId,
                            locationId: reservedDevice.locationId,
                            amount: toDecimal128(line.unitPriceBigInt),
                            payload: {
                                orderId: String(orderId),
                                orderCode,
                                channel: requestedChannel,
                                reservationExpiresAt: reservationExpiresAt.toISOString(),
                            },
                        },
                    ], { session });
                }
            }
            else {
                await InventoryMovement.create([
                    {
                        sku: line.sku,
                        productId: line.productId,
                        branchId,
                        type: 'reserve',
                        bucket: 'reserved',
                        delta: line.quantity,
                        sourceType: 'order',
                        sourceId: String(orderId),
                        actorId: actorObjId,
                        notes: `Giữ hàng cho đơn ${orderCode}`,
                        occurredAt: now,
                    },
                ], { session });
            }
            const lineSubtotal = line.unitPriceBigInt * BigInt(line.quantity);
            let lineDiscount = 0n;
            if (remainingDiscountToAllocate > 0n) {
                const isEligible = !promoDoc?.applicableSkus || promoDoc.applicableSkus.includes(line.sku);
                if (isEligible) {
                    lineDiscount =
                        remainingDiscountToAllocate > lineSubtotal
                            ? lineSubtotal
                            : remainingDiscountToAllocate;
                    remainingDiscountToAllocate -= lineDiscount;
                }
            }
            const lineFinalPrice = lineSubtotal - lineDiscount;
            orderItems.push({
                sku: line.sku,
                productId: line.productId,
                productName: line.productName,
                trackingMode: line.trackingMode,
                deviceIds: lineDeviceIds,
                imeis: lineImeis,
                quantity: line.quantity,
                unitPrice: toDecimal128(line.unitPriceBigInt),
                discount: toDecimal128(lineDiscount),
                finalPrice: toDecimal128(lineFinalPrice),
                unitCosts: lineUnitCosts,
                warrantyMonths: line.warrantyMonths,
                ...(promoDoc ? { promotionId: promoDoc._id } : {}),
            });
        }
        // 4. Create Order document
        const [createdOrder] = await Order.create([
            {
                _id: orderId,
                code: orderCode,
                channel: requestedChannel,
                branchId,
                ...(customerObjId ? { customerId: customerObjId } : {}),
                customerName,
                ...(customerPhone ? { customerPhone } : {}),
                status: orderStatus,
                currency: 'VND',
                items: orderItems,
                subtotal: toDecimal128(subtotalBigInt),
                discountTotal: toDecimal128(discountTotalBigInt),
                deliveryFee: toDecimal128(deliveryFeeBigInt),
                total: toDecimal128(totalBigInt),
                paymentMethod,
                financial: {
                    capturedAmount: toDecimal128(0),
                    refundedAmount: toDecimal128(0),
                    refundReserved: toDecimal128(0),
                },
                ...(input.shippingAddress ? { shippingAddress: input.shippingAddress } : {}),
                reservationExpiresAt,
                ...(resolvedShiftId ? { shiftId: resolvedShiftId } : {}),
                ...(promoDoc ? { promotionId: promoDoc._id, promotionCode: promoDoc.code } : {}),
                ...(typeof input.notes === 'string' && input.notes.trim()
                    ? { notes: input.notes.trim() }
                    : {}),
                createdBy: actorObjId,
            },
        ], { session });
        // 5. Commit Outbox event inside same transaction (NEVER call external gateways in tx!)
        await Outbox.create([
            {
                eventKey: `order.created:${String(orderId)}`,
                topic: 'order.created',
                payload: {
                    orderId: String(orderId),
                    orderCode,
                    channel: requestedChannel,
                    status: orderStatus,
                    total: totalBigInt.toString(),
                    paymentMethod,
                },
                status: 'pending',
                attempts: 0,
                maxAttempts: 5,
                nextAttemptAt: now,
            },
        ], { session });
        const dto = toOrderDTO(createdOrder.toObject(), includeCost);
        // 6. Write AuditLog & IdempotencyKey in same session
        await writeAuditLog({
            actorId: user._id,
            action: 'order.created',
            targetType: 'order',
            targetId: String(orderId),
            requestId,
            changedFields: {
                code: orderCode,
                channel: requestedChannel,
                status: orderStatus,
                total: totalBigInt.toString(),
                itemCount: orderItems.length,
            },
        }, session);
        if (idempotencyKey) {
            await saveIdempotency({
                actorScope,
                operation,
                key: idempotencyKey,
                payloadHash,
                statusCode: 201,
                response: dto,
            }, session);
        }
        return { statusCode: 201, data: dto };
    });
}
export async function handoverOrder(orderId, user, idempotencyKey, requestId) {
    if (!isValidObjectId(orderId)) {
        throw new AppError(400, 'INVALID_ID', 'Mã đơn hàng không hợp lệ.');
    }
    const actorScope = `user:${user._id}`;
    const operation = `order:handover:${orderId}`;
    const payloadHash = hashPayload({ orderId });
    if (idempotencyKey) {
        const idem = await checkIdempotency({
            actorScope,
            operation,
            key: idempotencyKey,
            payloadHash,
        });
        if (idem.hit) {
            return { statusCode: idem.statusCode ?? 200, data: idem.response };
        }
    }
    const actorObjId = new mongoose.Types.ObjectId(user._id);
    const includeCost = userHasPermission(user, 'reports:cost');
    return runInTransaction(async (session) => {
        if (idempotencyKey) {
            const idem = await checkIdempotency({ actorScope, operation, key: idempotencyKey, payloadHash }, session);
            if (idem.hit) {
                return { statusCode: idem.statusCode ?? 200, data: idem.response };
            }
        }
        const order = await Order.findById(orderId).session(session);
        if (!order) {
            throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
        }
        if (order.status !== 'paid') {
            throw new AppError(409, 'ORDER_NOT_PAID', `Chỉ có thể bàn giao đơn hàng ở trạng thái đã thanh toán (paid). Trạng thái hiện tại: ${order.status}.`);
        }
        const now = new Date();
        const sortedItems = [...order.items].sort((a, b) => a.sku.localeCompare(b.sku));
        for (const item of sortedItems) {
            const warrantyExpiresAt = addCalendarMonths(now, Number(item.warrantyMonths ?? 12));
            if (item.trackingMode === 'serialized') {
                for (const devId of item.deviceIds) {
                    const soldDevice = await Device.findOneAndUpdate({
                        _id: devId,
                        reservedOrderId: order._id,
                        status: 'reserved',
                    }, {
                        $set: {
                            status: 'sold',
                            ownership: 'customer',
                            soldOrderId: order._id,
                            soldAt: now,
                            warrantyExpiresAt,
                        },
                        $unset: {
                            reservedOrderId: '',
                            reservationExpiresAt: '',
                        },
                    }, { session, returnDocument: 'after' });
                    if (!soldDevice) {
                        throw new AppError(409, 'DEVICE_RESERVATION_MISMATCH', `Thiết bị ${String(devId)} không còn ở trạng thái giữ chỗ cho đơn hàng ${order.code}.`);
                    }
                    await DeviceEvent.create([
                        {
                            deviceId: soldDevice._id,
                            type: 'sale',
                            occurredAt: now,
                            actorId: actorObjId,
                            actorName: user.name,
                            sourceType: 'order_handover',
                            sourceId: String(order._id),
                            sourceCode: order.code,
                            fromStatus: 'reserved',
                            toStatus: 'sold',
                            branchId: order.branchId,
                            locationId: soldDevice.locationId,
                            amount: item.unitPrice,
                            payload: {
                                orderId: String(order._id),
                                orderCode: order.code,
                                warrantyMonths: item.warrantyMonths,
                                warrantyExpiresAt: warrantyExpiresAt.toISOString(),
                            },
                        },
                    ], { session });
                }
                // Decrement reserved bucket ONLY (NEVER decrement stock a second time!)
                const invUpdate = await Inventory.updateOne({ sku: item.sku, branchId: order.branchId, reserved: { $gte: item.quantity } }, { $inc: { reserved: -item.quantity } }, { session });
                if (invUpdate.matchedCount !== 1) {
                    throw new AppError(409, 'INVENTORY_INVARIANT_VIOLATION', `Không thể xuất kho bàn giao cho SKU "${item.sku}" do số lượng giữ chỗ không khớp.`);
                }
            }
            else {
                const invUpdate = await Inventory.updateOne({ sku: item.sku, branchId: order.branchId, reserved: { $gte: item.quantity } }, { $inc: { reserved: -item.quantity } }, { session });
                if (invUpdate.matchedCount !== 1) {
                    throw new AppError(409, 'INVENTORY_INVARIANT_VIOLATION', `Không thể xuất kho bàn giao cho SKU "${item.sku}" do số lượng giữ chỗ không khớp.`);
                }
                await InventoryMovement.create([
                    {
                        sku: item.sku,
                        productId: item.productId,
                        branchId: order.branchId,
                        type: 'sale',
                        bucket: 'reserved',
                        delta: -item.quantity,
                        sourceType: 'order_handover',
                        sourceId: String(order._id),
                        actorId: actorObjId,
                        notes: `Bàn giao đơn hàng ${order.code}`,
                        occurredAt: now,
                    },
                ], { session });
            }
        }
        // Conditionally mark order completed
        const completedOrder = await Order.findOneAndUpdate({ _id: order._id, status: 'paid' }, { $set: { status: 'completed', fulfilledAt: now } }, { session, returnDocument: 'after' });
        if (!completedOrder) {
            throw new AppError(409, 'ORDER_STATUS_CHANGED', 'Trạng thái đơn hàng đã thay đổi trước khi hoàn tất bàn giao.');
        }
        // Finalize promotion quota: reservedCount -> usedCount
        if (order.promotionId) {
            await Promotion.updateOne({ _id: order.promotionId, reservedCount: { $gte: 1 } }, { $inc: { reservedCount: -1, usedCount: 1 } }, { session });
        }
        const dto = toOrderDTO(completedOrder.toObject(), includeCost);
        await writeAuditLog({
            actorId: user._id,
            action: 'order.handed_over',
            targetType: 'order',
            targetId: String(order._id),
            requestId,
            changedFields: {
                code: order.code,
                status: 'completed',
                fulfilledAt: now.toISOString(),
            },
        }, session);
        if (idempotencyKey) {
            await saveIdempotency({
                actorScope,
                operation,
                key: idempotencyKey,
                payloadHash,
                statusCode: 200,
                response: dto,
            }, session);
        }
        return { statusCode: 200, data: dto };
    });
}
export async function cancelOrder(orderId, input, user, idempotencyKey, requestId) {
    if (!isValidObjectId(orderId)) {
        throw new AppError(400, 'INVALID_ID', 'Mã đơn hàng không hợp lệ.');
    }
    const reason = typeof input?.reason === 'string' && input.reason.trim()
        ? input.reason.trim()
        : 'Hủy đơn hàng theo yêu cầu';
    const actorScope = `user:${user._id}`;
    const operation = `order:cancel:${orderId}`;
    const payloadHash = hashPayload({ orderId, reason });
    if (idempotencyKey) {
        const idem = await checkIdempotency({
            actorScope,
            operation,
            key: idempotencyKey,
            payloadHash,
        });
        if (idem.hit) {
            return { statusCode: idem.statusCode ?? 200, data: idem.response };
        }
    }
    const canStaffCancel = userHasPermission(user, 'orders:cancel');
    const includeCost = canStaffCancel && userHasPermission(user, 'reports:cost');
    const actorObjId = new mongoose.Types.ObjectId(user._id);
    return runInTransaction(async (session) => {
        if (idempotencyKey) {
            const idem = await checkIdempotency({ actorScope, operation, key: idempotencyKey, payloadHash }, session);
            if (idem.hit) {
                return { statusCode: idem.statusCode ?? 200, data: idem.response };
            }
        }
        const order = await Order.findById(orderId).session(session);
        if (!order) {
            throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
        }
        // Authorization check: staff with orders:cancel OR owner of an online order
        const isOnlineOwner = Boolean(order.channel === 'online' &&
            user.customerId &&
            order.customerId &&
            String(order.customerId) === String(user.customerId));
        if (!canStaffCancel && !isOnlineOwner) {
            throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền hủy đơn hàng này.');
        }
        // Reject 409 for shipped, delivered_pending_settlement, completed, returning, or already cancelled (T23!)
        if (!CANCELLABLE_ORDER_STATUSES.includes(order.status)) {
            throw new AppError(409, 'ORDER_CANNOT_BE_CANCELLED', `Không thể hủy đơn hàng ở trạng thái "${order.status}".`);
        }
        const now = new Date();
        const updatedNotes = order.notes ? `${order.notes} | Hủy: ${reason}` : `Hủy: ${reason}`;
        const cancelledOrder = await Order.findOneAndUpdate({
            _id: order._id,
            status: { $in: [...CANCELLABLE_ORDER_STATUSES] },
        }, {
            $set: {
                status: 'cancelled',
                notes: updatedNotes,
            },
        }, { session, returnDocument: 'after' });
        if (!cancelledOrder) {
            throw new AppError(409, 'ORDER_CANNOT_BE_CANCELLED', 'Đơn hàng đã thay đổi trạng thái và không thể hủy.');
        }
        // Release ONLY devices still reserved for this exact order
        const sortedItems = [...order.items].sort((a, b) => a.sku.localeCompare(b.sku));
        for (const item of sortedItems) {
            if (item.trackingMode === 'serialized') {
                let releasedCount = 0;
                for (const devId of item.deviceIds) {
                    const released = await Device.findOneAndUpdate({
                        _id: devId,
                        reservedOrderId: order._id,
                        status: 'reserved',
                    }, {
                        $set: { status: 'available' },
                        $unset: { reservedOrderId: '', reservationExpiresAt: '' },
                    }, { session, returnDocument: 'after' });
                    if (released) {
                        releasedCount += 1;
                        await DeviceEvent.create([
                            {
                                deviceId: released._id,
                                type: 'release',
                                occurredAt: now,
                                actorId: actorObjId,
                                actorName: user.name,
                                sourceType: 'order_cancel',
                                sourceId: String(order._id),
                                sourceCode: order.code,
                                fromStatus: 'reserved',
                                toStatus: 'available',
                                branchId: order.branchId,
                                locationId: released.locationId,
                                payload: {
                                    orderId: String(order._id),
                                    orderCode: order.code,
                                    reason,
                                },
                            },
                        ], { session });
                    }
                }
                if (releasedCount > 0) {
                    await Inventory.updateOne({ sku: item.sku, branchId: order.branchId, reserved: { $gte: releasedCount } }, { $inc: { reserved: -releasedCount, stock: releasedCount } }, { session });
                }
            }
            else {
                const invUpdate = await Inventory.updateOne({ sku: item.sku, branchId: order.branchId, reserved: { $gte: item.quantity } }, { $inc: { reserved: -item.quantity, stock: item.quantity } }, { session });
                if (invUpdate.matchedCount === 1) {
                    await InventoryMovement.create([
                        {
                            sku: item.sku,
                            productId: item.productId,
                            branchId: order.branchId,
                            type: 'release',
                            bucket: 'stock',
                            delta: item.quantity,
                            sourceType: 'order_cancel',
                            sourceId: String(order._id),
                            actorId: actorObjId,
                            notes: `Hoàn tồn do hủy đơn ${order.code}: ${reason}`,
                            occurredAt: now,
                        },
                    ], { session });
                }
            }
        }
        // Release reserved promotion slot
        if (order.promotionId) {
            await Promotion.updateOne({ _id: order.promotionId, reservedCount: { $gte: 1 } }, { $inc: { reservedCount: -1 } }, { session });
        }
        // If money was already captured, enqueue refund reconciliation outbox event
        const capturedBigInt = parseVndBigInt(fromDecimal128(order.financial.capturedAmount));
        if (capturedBigInt > 0n) {
            await Outbox.create([
                {
                    eventKey: `refund.requested:${String(order._id)}`,
                    topic: 'refund.requested',
                    payload: {
                        orderId: String(order._id),
                        orderCode: order.code,
                        capturedAmount: capturedBigInt.toString(),
                        reason,
                        cancelledBy: user._id,
                    },
                    status: 'pending',
                    attempts: 0,
                    maxAttempts: 5,
                    nextAttemptAt: now,
                },
            ], { session });
        }
        const dto = toOrderDTO(cancelledOrder.toObject(), includeCost);
        await writeAuditLog({
            actorId: user._id,
            action: 'order.cancelled',
            targetType: 'order',
            targetId: String(order._id),
            requestId,
            changedFields: {
                code: order.code,
                previousStatus: order.status,
                status: 'cancelled',
                reason,
                refundReconciliationEnqueued: capturedBigInt > 0n,
            },
        }, session);
        if (idempotencyKey) {
            await saveIdempotency({
                actorScope,
                operation,
                key: idempotencyKey,
                payloadHash,
                statusCode: 200,
                response: dto,
            }, session);
        }
        return { statusCode: 200, data: dto };
    });
}
