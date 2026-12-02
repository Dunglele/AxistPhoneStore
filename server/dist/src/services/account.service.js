import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { User } from '../models/user.model.js';
import { Category, Customer, Product } from '../models/core.models.js';
import { Device, Inventory, Order, Warranty } from '../models/operations.models.js';
import { AppError, BUSINESS_LIMITS, DEFAULT_BRANCH_ID, hasRolePermission, } from '../contracts/types.js';
import { issueToken } from '../config/session.js';
import { toUserDTO } from './user.service.js';
import { normalizeImei, normalizePhone } from '../utils/sanitize.js';
import { fromDecimal128 } from '../utils/money.js';
import { writeAuditLog } from '../utils/audit.js';
const MAX_SAVED_PRODUCTS = 50;
function validateSelfAddresses(raw) {
    if (!Array.isArray(raw)) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Danh sách địa chỉ không hợp lệ.', {
            addresses: 'addresses phải là một mảng.',
        });
    }
    if (raw.length > BUSINESS_LIMITS.MAX_ADDRESSES_PER_CUSTOMER) {
        throw new AppError(422, 'VALIDATION_ERROR', `Tối đa ${BUSINESS_LIMITS.MAX_ADDRESSES_PER_CUSTOMER} địa chỉ giao hàng.`, { addresses: `Vượt quá giới hạn ${BUSINESS_LIMITS.MAX_ADDRESSES_PER_CUSTOMER} địa chỉ.` });
    }
    const fieldErrors = {};
    const list = [];
    for (let i = 0; i < raw.length; i += 1) {
        const item = raw[i];
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
            fieldErrors[`addresses[${i}]`] = 'Địa chỉ không hợp lệ.';
            continue;
        }
        const a = item;
        const label = typeof a.label === 'string' && a.label.trim() ? a.label.trim().slice(0, 40) : 'Địa chỉ';
        const recipient = typeof a.recipient === 'string' ? a.recipient.trim() : '';
        const phone = typeof a.phone === 'string' ? a.phone.trim() : '';
        const address = typeof a.address === 'string' ? a.address.trim() : '';
        if (!recipient)
            fieldErrors[`addresses[${i}].recipient`] = 'Tên người nhận là bắt buộc.';
        if (!phone)
            fieldErrors[`addresses[${i}].phone`] = 'Số điện thoại nhận hàng là bắt buộc.';
        if (!address)
            fieldErrors[`addresses[${i}].address`] = 'Địa chỉ chi tiết là bắt buộc.';
        list.push({
            label,
            recipient: recipient.slice(0, 120),
            phone: phone.slice(0, 24),
            address: address.slice(0, 300),
            isDefault: Boolean(a.isDefault),
        });
    }
    if (Object.keys(fieldErrors).length > 0) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Vui lòng kiểm tra lại thông tin địa chỉ.', fieldErrors);
    }
    // Normalize so at most one address is marked default (first one if none marked)
    if (list.length > 0) {
        const defaultIdx = list.findIndex((a) => a.isDefault);
        const chosenIdx = defaultIdx >= 0 ? defaultIdx : 0;
        for (let i = 0; i < list.length; i += 1) {
            list[i].isDefault = i === chosenIdx;
        }
    }
    return list;
}
export async function getAccountProfile(user) {
    const userDoc = await User.findById(user._id).lean();
    if (!userDoc) {
        throw new AppError(404, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản.');
    }
    const userDto = toUserDTO(userDoc);
    const customerId = userDoc.customerId;
    const customerDoc = customerId ? await Customer.findById(customerId).lean() : null;
    let totalOrders = 0;
    let activeOrders = 0;
    let completedOrders = 0;
    let totalSpent = '0';
    let warrantyCount = 0;
    if (customerId) {
        const [orderAgg, wCount] = await Promise.all([
            Order.aggregate([
                { $match: { customerId } },
                {
                    $group: {
                        _id: null,
                        totalOrders: { $sum: 1 },
                        activeOrders: {
                            $sum: {
                                $cond: [
                                    {
                                        $in: [
                                            '$status',
                                            ['pending_payment', 'confirmed_cod', 'paid', 'shipped', 'delivered_pending_settlement'],
                                        ],
                                    },
                                    1,
                                    0,
                                ],
                            },
                        },
                        completedOrders: {
                            $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] },
                        },
                        totalSpent: {
                            $sum: {
                                $cond: [{ $ne: ['$status', 'cancelled'] }, '$total', mongoose.Types.Decimal128.fromString('0')],
                            },
                        },
                    },
                },
            ]),
            Warranty.countDocuments({ customerId }),
        ]);
        if (orderAgg[0]) {
            totalOrders = orderAgg[0].totalOrders;
            activeOrders = orderAgg[0].activeOrders;
            completedOrders = orderAgg[0].completedOrders;
            totalSpent = fromDecimal128(orderAgg[0].totalSpent);
        }
        warrantyCount = wCount;
    }
    return {
        user: userDto,
        customer: customerDoc
            ? {
                _id: String(customerDoc._id),
                fullName: customerDoc.fullName,
                phoneNormalized: customerDoc.phoneNormalized,
                emailNormalized: customerDoc.emailNormalized,
                addresses: customerDoc.addresses ?? [],
                createdAt: customerDoc.createdAt instanceof Date ? customerDoc.createdAt.toISOString() : undefined,
            }
            : null,
        stats: {
            totalOrders,
            activeOrders,
            completedOrders,
            totalSpent,
            warrantyCount,
            savedCount: userDto.savedProductIds.length,
        },
    };
}
export async function updateAccountProfile(user, body, requestId) {
    const userDoc = await User.findById(user._id);
    if (!userDoc) {
        throw new AppError(404, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản.');
    }
    const changedFields = {};
    if (typeof body.name === 'string') {
        const trimmed = body.name.trim();
        if (trimmed.length < 2 || trimmed.length > 100) {
            throw new AppError(422, 'VALIDATION_ERROR', 'Họ tên phải từ 2 đến 100 ký tự.', {
                name: 'Họ tên phải từ 2 đến 100 ký tự.',
            });
        }
        userDoc.name = trimmed;
        changedFields.name = trimmed;
    }
    // Ensure a Customer profile exists if updating phone or addresses (also links staff accounts cleanly when they shop)
    const wantsCustomerUpdate = body.phone !== undefined || body.phoneNormalized !== undefined || body.addresses !== undefined;
    let customer = userDoc.customerId ? await Customer.findById(userDoc.customerId) : null;
    if (!customer && (wantsCustomerUpdate || typeof body.name === 'string')) {
        customer = await Customer.findOne({ emailNormalized: userDoc.email });
        if (!customer && wantsCustomerUpdate) {
            customer = new Customer({
                fullName: userDoc.name,
                emailNormalized: userDoc.email,
                addresses: [],
            });
        }
        if (customer) {
            userDoc.customerId = customer._id;
        }
    }
    if (customer) {
        if (typeof body.name === 'string') {
            customer.fullName = userDoc.name;
        }
        const rawPhone = typeof body.phone === 'string'
            ? body.phone
            : typeof body.phoneNormalized === 'string'
                ? body.phoneNormalized
                : undefined;
        if (rawPhone !== undefined) {
            const normalized = rawPhone.trim() ? normalizePhone(rawPhone) : undefined;
            if (normalized && (normalized.length < 9 || normalized.length > 15)) {
                throw new AppError(422, 'VALIDATION_ERROR', 'Số điện thoại phải gồm 9–15 chữ số.', {
                    phone: 'Số điện thoại không hợp lệ.',
                });
            }
            customer.phoneNormalized = normalized;
            changedFields.phoneUpdated = true;
        }
        if (body.addresses !== undefined) {
            customer.addresses = validateSelfAddresses(body.addresses);
            changedFields.addressesCount = customer.addresses.length;
        }
        await customer.save();
    }
    await userDoc.save();
    await writeAuditLog({
        actorId: user._id,
        action: 'auth.profile_update',
        targetType: 'user',
        targetId: String(userDoc._id),
        requestId,
        changedFields,
    });
    return getAccountProfile(toUserDTO(userDoc.toObject()));
}
export async function changeAccountPassword(user, input, requestId) {
    const { currentPassword, newPassword } = input;
    if (!currentPassword || typeof currentPassword !== 'string') {
        throw new AppError(422, 'VALIDATION_ERROR', 'Vui lòng nhập mật khẩu hiện tại.', {
            currentPassword: 'Bắt buộc nhập mật khẩu hiện tại.',
        });
    }
    if (typeof newPassword !== 'string' ||
        newPassword.length < 8 ||
        Buffer.byteLength(newPassword) > 72) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Mật khẩu mới phải từ 8 ký tự trở lên và tối đa 72 byte.', { newPassword: 'Mật khẩu mới tối thiểu 8 ký tự.' });
    }
    if (currentPassword === newPassword) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Mật khẩu mới phải khác mật khẩu hiện tại.', {
            newPassword: 'Vui lòng chọn mật khẩu khác với mật khẩu cũ.',
        });
    }
    const userDoc = await User.findById(user._id).select('+passwordHash');
    if (!userDoc || !userDoc.active) {
        throw new AppError(401, 'UNAUTHORIZED', 'Tài khoản không hợp lệ.');
    }
    const valid = await bcrypt.compare(currentPassword, userDoc.passwordHash);
    if (!valid) {
        throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'Mật khẩu hiện tại không chính xác.', {
            currentPassword: 'Mật khẩu hiện tại không đúng.',
        });
    }
    userDoc.passwordHash = await bcrypt.hash(newPassword, 12);
    userDoc.sessionVersion = (userDoc.sessionVersion || 1) + 1;
    await userDoc.save();
    await writeAuditLog({
        actorId: user._id,
        action: 'auth.change_password',
        targetType: 'user',
        targetId: String(userDoc._id),
        requestId,
        changedFields: { sessionVersion: userDoc.sessionVersion },
    });
    const dto = toUserDTO(userDoc.toObject());
    const token = issueToken(dto._id, dto.sessionVersion);
    return { user: dto, token };
}
export async function logoutAllSessions(user, requestId) {
    const updated = await User.findByIdAndUpdate(user._id, { $inc: { sessionVersion: 1 } }, { returnDocument: 'after' }).lean();
    if (updated) {
        await writeAuditLog({
            actorId: user._id,
            action: 'auth.logout_all',
            targetType: 'user',
            targetId: String(updated._id),
            requestId,
            changedFields: { sessionVersion: updated.sessionVersion },
        });
    }
}
export async function getSavedProducts(user) {
    const userDoc = await User.findById(user._id).select('savedProductIds').lean();
    const ids = userDoc?.savedProductIds ?? [];
    if (ids.length === 0)
        return [];
    const docs = await Product.find({ _id: { $in: ids }, active: true }).lean();
    const catIds = Array.from(new Set(docs.map((d) => String(d.categoryId))));
    const allSkus = docs.flatMap((d) => (d.variants ?? []).map((v) => v.sku));
    const [cats, invs] = await Promise.all([
        Category.find({ _id: { $in: catIds } }).select('_id name').lean(),
        Inventory.find({ sku: { $in: allSkus }, branchId: DEFAULT_BRANCH_ID })
            .select('sku stock')
            .lean(),
    ]);
    const catNameMap = new Map(cats.map((c) => [String(c._id), c.name]));
    const stockBySku = new Map(invs.map((i) => [i.sku, i.stock]));
    const byId = new Map(docs.map((d) => [String(d._id), d]));
    // Keep user's saved order (most recently saved first)
    return [...ids]
        .reverse()
        .map((id) => byId.get(String(id)))
        .filter((d) => Boolean(d))
        .map((doc) => {
        const variants = (doc.variants ?? []).map((v) => ({
            sku: v.sku,
            name: v.name,
            color: v.color,
            colorHex: v.colorHex,
            storageGb: v.storageGb,
            ramGb: v.ramGb,
            conditionGrade: v.conditionGrade,
            price: fromDecimal128(v.price),
            originalPrice: v.originalPrice !== undefined ? fromDecimal128(v.originalPrice) : undefined,
            warrantyMonths: v.warrantyMonths,
            images: Array.isArray(v.images) ? v.images : [],
            active: Boolean(v.active),
        }));
        const availableStock = variants.reduce((sum, v) => sum + (v.active ? (stockBySku.get(v.sku) ?? 0) : 0), 0);
        return {
            _id: String(doc._id),
            name: doc.name,
            slug: doc.slug,
            categoryId: String(doc.categoryId),
            categoryName: catNameMap.get(String(doc.categoryId)),
            brand: doc.brand,
            trackingMode: doc.trackingMode,
            violator: doc.violator,
            tagline: doc.tagline,
            description: doc.description,
            isFeatured: Boolean(doc.isFeatured),
            cardTheme: doc.cardTheme || 'light',
            specifications: doc.specifications ?? {},
            variants,
            minPrice: fromDecimal128(doc.minPrice),
            availableStock,
            active: Boolean(doc.active),
            schemaVersion: Number(doc.schemaVersion ?? 1),
        };
    });
}
export async function addSavedProduct(user, productId) {
    if (!mongoose.isValidObjectId(productId)) {
        throw new AppError(400, 'INVALID_ID', 'Mã sản phẩm không hợp lệ.');
    }
    const exists = await Product.exists({ _id: productId, active: true });
    if (!exists) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm.');
    }
    const current = await User.findById(user._id).select('savedProductIds').lean();
    const currentIds = (current?.savedProductIds ?? []).map((id) => String(id));
    if (!currentIds.includes(productId) && currentIds.length >= MAX_SAVED_PRODUCTS) {
        throw new AppError(422, 'SAVED_LIMIT_REACHED', `Bạn chỉ có thể lưu tối đa ${MAX_SAVED_PRODUCTS} sản phẩm yêu thích.`);
    }
    const updated = await User.findByIdAndUpdate(user._id, { $addToSet: { savedProductIds: new mongoose.Types.ObjectId(productId) } }, { returnDocument: 'after', projection: { savedProductIds: 1 } }).lean();
    return (updated?.savedProductIds ?? []).map((id) => String(id));
}
export async function removeSavedProduct(user, productId) {
    if (!mongoose.isValidObjectId(productId)) {
        throw new AppError(400, 'INVALID_ID', 'Mã sản phẩm không hợp lệ.');
    }
    const updated = await User.findByIdAndUpdate(user._id, { $pull: { savedProductIds: new mongoose.Types.ObjectId(productId) } }, { returnDocument: 'after', projection: { savedProductIds: 1 } }).lean();
    return (updated?.savedProductIds ?? []).map((id) => String(id));
}
export async function lookupMyDeviceWarranty(user, rawImei) {
    let imei;
    try {
        imei = normalizeImei(rawImei);
    }
    catch {
        throw new AppError(422, 'INVALID_IMEI', 'IMEI phải gồm đúng 15 chữ số.', {
            imei: 'IMEI phải gồm đúng 15 chữ số.',
        });
    }
    const device = await Device.findOne({ identifiers: `imei:${imei}` }).lean();
    if (!device) {
        throw new AppError(404, 'DEVICE_NOT_FOUND', 'Không tìm thấy thiết bị với mã IMEI này.');
    }
    const isStaff = hasRolePermission(user.roles, 'warranties:manage', user.canViewCost) ||
        hasRolePermission(user.roles, 'orders:read', user.canViewCost);
    const soldOrder = device.soldOrderId ? await Order.findById(device.soldOrderId).lean() : null;
    const ownsDevice = Boolean(user.customerId && soldOrder?.customerId && String(soldOrder.customerId) === user.customerId);
    if (!isStaff && !ownsDevice) {
        throw new AppError(403, 'FORBIDDEN', 'Bạn chỉ có thể tra cứu bảo hành cho thiết bị thuộc đơn hàng của chính mình.');
    }
    const warranties = await Warranty.find({ deviceId: device._id })
        .sort({ createdAt: -1 })
        .limit(10)
        .lean();
    const orderItem = soldOrder?.items.find((it) => it.sku === device.sku ||
        (Array.isArray(it.deviceIds) && it.deviceIds.some((d) => String(d) === String(device._id))));
    const warrantyExpiresAt = device.warrantyExpiresAt ?? undefined;
    const inWarranty = Boolean(warrantyExpiresAt && warrantyExpiresAt.getTime() >= Date.now());
    return {
        imei: device.imei ?? imei,
        sku: device.sku,
        productName: orderItem?.productName ?? device.sku,
        status: device.status,
        orderCode: soldOrder?.code,
        soldAt: device.soldAt instanceof Date ? device.soldAt.toISOString() : undefined,
        warrantyMonths: orderItem?.warrantyMonths,
        warrantyExpiresAt: warrantyExpiresAt instanceof Date ? warrantyExpiresAt.toISOString() : undefined,
        inWarranty,
        condition: device.condition,
        warrantyTickets: warranties.map((w) => ({
            _id: String(w._id),
            code: w.code,
            status: w.status,
            issueDescription: w.issueDescription,
            diagnosis: w.diagnosis,
            inWarranty: w.inWarranty,
            createdAt: w.createdAt instanceof Date ? w.createdAt.toISOString() : undefined,
        })),
    };
}
