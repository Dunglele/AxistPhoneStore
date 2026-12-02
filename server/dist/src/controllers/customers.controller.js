import mongoose from 'mongoose';
import { Customer } from '../models/core.models.js';
import { Order } from '../models/operations.models.js';
import { AppError, BUSINESS_LIMITS, hasRolePermission } from '../contracts/types.js';
import { assertNoDangerousKeys, escapeRegex, normalizeEmail, normalizePhone, } from '../utils/sanitize.js';
import { fromDecimal128 } from '../utils/money.js';
import { writeAuditLog } from '../utils/audit.js';
function parsePagination(query) {
    const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(query.limit ?? '20'), 10) || 20));
    return { page, limit, skip: (page - 1) * limit };
}
function validateAddresses(raw) {
    if (raw === undefined)
        return [];
    if (!Array.isArray(raw)) {
        throw new AppError(422, 'VALIDATION_ERROR', 'addresses phải là một mảng.', {
            addresses: 'addresses phải là mảng.',
        });
    }
    if (raw.length > BUSINESS_LIMITS.MAX_ADDRESSES_PER_CUSTOMER) {
        throw new AppError(422, 'VALIDATION_ERROR', `Tối đa ${BUSINESS_LIMITS.MAX_ADDRESSES_PER_CUSTOMER} địa chỉ cho mỗi khách hàng.`, { addresses: `Vượt quá giới hạn ${BUSINESS_LIMITS.MAX_ADDRESSES_PER_CUSTOMER} địa chỉ.` });
    }
    const fieldErrors = {};
    const result = [];
    for (let i = 0; i < raw.length; i += 1) {
        const item = raw[i];
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
            fieldErrors[`addresses[${i}]`] = 'Địa chỉ không hợp lệ.';
            continue;
        }
        const a = item;
        const label = typeof a.label === 'string' && a.label.trim() ? a.label.trim() : 'Địa chỉ';
        const recipient = typeof a.recipient === 'string' ? a.recipient.trim() : '';
        const phone = typeof a.phone === 'string' ? a.phone.trim() : '';
        const address = typeof a.address === 'string' ? a.address.trim() : '';
        if (!recipient)
            fieldErrors[`addresses[${i}].recipient`] = 'Tên người nhận là bắt buộc.';
        if (!phone)
            fieldErrors[`addresses[${i}].phone`] = 'Số điện thoại nhận hàng là bắt buộc.';
        if (!address)
            fieldErrors[`addresses[${i}].address`] = 'Địa chỉ chi tiết là bắt buộc.';
        result.push({
            label,
            recipient,
            phone,
            address,
            isDefault: Boolean(a.isDefault),
        });
    }
    if (Object.keys(fieldErrors).length > 0) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Danh sách địa chỉ không hợp lệ.', fieldErrors);
    }
    return result;
}
function toCustomerDTO(doc, stats) {
    return {
        _id: String(doc._id),
        fullName: doc.fullName,
        phoneNormalized: doc.phoneNormalized,
        emailNormalized: doc.emailNormalized,
        addresses: doc.addresses ?? [],
        notes: doc.notes,
        orderCount: stats?.orderCount ?? 0,
        totalSpent: stats?.totalSpent ?? '0',
        createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : undefined,
    };
}
export async function listCustomers(req, res, next) {
    try {
        assertNoDangerousKeys(req.query, 2);
        const { page, limit, skip } = parsePagination(req.query);
        const filter = {};
        if (typeof req.query.q === 'string' && req.query.q.trim()) {
            const rx = new RegExp(escapeRegex(req.query.q.trim()), 'i');
            filter.$or = [{ fullName: rx }, { phoneNormalized: rx }, { emailNormalized: rx }];
        }
        const [docs, total] = await Promise.all([
            Customer.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
            Customer.countDocuments(filter),
        ]);
        const customerIds = docs.map((d) => d._id);
        const orderStats = await Order.aggregate([
            { $match: { customerId: { $in: customerIds }, status: { $ne: 'cancelled' } } },
            {
                $group: {
                    _id: '$customerId',
                    orderCount: { $sum: 1 },
                    totalSpent: { $sum: '$total' },
                },
            },
        ]);
        const statsMap = new Map(orderStats.map((s) => [
            String(s._id),
            { orderCount: s.orderCount, totalSpent: fromDecimal128(s.totalSpent) },
        ]));
        res.status(200).json({
            data: docs.map((d) => toCustomerDTO(d, statsMap.get(String(d._id)))),
            pageInfo: {
                page,
                limit,
                total,
                hasNext: skip + docs.length < total,
                nextCursor: null,
            },
        });
    }
    catch (err) {
        next(err);
    }
}
export async function getCustomer(req, res, next) {
    try {
        const id = String(req.params.id);
        if (!mongoose.isValidObjectId(id)) {
            throw new AppError(400, 'INVALID_ID', 'ID khách hàng không hợp lệ.');
        }
        const user = req.user;
        const canReadAny = hasRolePermission(user.roles, 'customers:read', user.canViewCost);
        const isOwner = Boolean(user.customerId && user.customerId === id);
        if (!canReadAny && !isOwner) {
            throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem thông tin khách hàng này.');
        }
        const customer = await Customer.findById(id).lean();
        if (!customer) {
            throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Không tìm thấy khách hàng.');
        }
        const [stats] = await Order.aggregate([
            { $match: { customerId: customer._id, status: { $ne: 'cancelled' } } },
            { $group: { _id: '$customerId', orderCount: { $sum: 1 }, totalSpent: { $sum: '$total' } } },
        ]);
        res.status(200).json({
            data: toCustomerDTO(customer, stats
                ? { orderCount: stats.orderCount, totalSpent: fromDecimal128(stats.totalSpent) }
                : undefined),
        });
    }
    catch (err) {
        next(err);
    }
}
export async function createCustomer(req, res, next) {
    try {
        assertNoDangerousKeys(req.body ?? {}, 3);
        const body = (req.body ?? {});
        const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
        if (!fullName || fullName.length > 120) {
            throw new AppError(422, 'VALIDATION_ERROR', 'Họ tên khách hàng là bắt buộc.', {
                fullName: 'Họ tên khách hàng phải từ 1 đến 120 ký tự.',
            });
        }
        const rawPhone = typeof body.phone === 'string' && body.phone.trim()
            ? body.phone
            : typeof body.phoneNormalized === 'string' && body.phoneNormalized.trim()
                ? body.phoneNormalized
                : undefined;
        const phoneNormalized = rawPhone ? normalizePhone(rawPhone) : undefined;
        const rawEmail = typeof body.email === 'string' && body.email.trim()
            ? body.email
            : typeof body.emailNormalized === 'string' && body.emailNormalized.trim()
                ? body.emailNormalized
                : undefined;
        let emailNormalized;
        if (rawEmail) {
            emailNormalized = normalizeEmail(rawEmail);
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalized)) {
                throw new AppError(422, 'VALIDATION_ERROR', 'Email khách hàng không hợp lệ.', {
                    email: 'Email không hợp lệ.',
                });
            }
        }
        const addresses = validateAddresses(body.addresses);
        const created = await Customer.create({
            fullName,
            phoneNormalized,
            emailNormalized,
            addresses,
            notes: typeof body.notes === 'string' ? body.notes.trim() : undefined,
        });
        await writeAuditLog({
            actorId: req.user?._id,
            action: 'customer.create',
            targetType: 'customer',
            targetId: String(created._id),
            requestId: req.requestId,
            changedFields: { fullName: created.fullName, phoneNormalized, emailNormalized },
        });
        res.status(201).json({
            data: toCustomerDTO(created.toObject()),
        });
    }
    catch (err) {
        next(err);
    }
}
export async function updateCustomer(req, res, next) {
    try {
        assertNoDangerousKeys(req.body ?? {}, 3);
        const id = String(req.params.id);
        if (!mongoose.isValidObjectId(id)) {
            throw new AppError(400, 'INVALID_ID', 'ID khách hàng không hợp lệ.');
        }
        const user = req.user;
        const canWriteAny = hasRolePermission(user.roles, 'customers:write', user.canViewCost);
        const isOwner = Boolean(user.customerId && user.customerId === id);
        if (!canWriteAny && !isOwner) {
            throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền cập nhật hồ sơ khách hàng này.');
        }
        const customer = await Customer.findById(id);
        if (!customer) {
            throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Không tìm thấy khách hàng.');
        }
        const body = (req.body ?? {});
        const changed = {};
        if (typeof body.fullName === 'string') {
            const trimmed = body.fullName.trim();
            if (!trimmed || trimmed.length > 120) {
                throw new AppError(422, 'VALIDATION_ERROR', 'Họ tên khách hàng không hợp lệ.', {
                    fullName: 'Họ tên phải từ 1 đến 120 ký tự.',
                });
            }
            customer.fullName = trimmed;
            changed.fullName = trimmed;
        }
        const rawPhone = typeof body.phone === 'string'
            ? body.phone
            : typeof body.phoneNormalized === 'string'
                ? body.phoneNormalized
                : undefined;
        if (rawPhone !== undefined) {
            customer.phoneNormalized = rawPhone.trim() ? normalizePhone(rawPhone) : undefined;
            changed.phoneNormalized = customer.phoneNormalized;
        }
        const rawEmail = typeof body.email === 'string'
            ? body.email
            : typeof body.emailNormalized === 'string'
                ? body.emailNormalized
                : undefined;
        if (rawEmail !== undefined) {
            if (rawEmail.trim()) {
                const em = normalizeEmail(rawEmail);
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
                    throw new AppError(422, 'VALIDATION_ERROR', 'Email không hợp lệ.', {
                        email: 'Email không hợp lệ.',
                    });
                }
                customer.emailNormalized = em;
            }
            else {
                customer.emailNormalized = undefined;
            }
            changed.emailNormalized = customer.emailNormalized;
        }
        if (body.addresses !== undefined) {
            customer.addresses = validateAddresses(body.addresses);
            changed.addressesCount = customer.addresses.length;
        }
        if (typeof body.notes === 'string' && canWriteAny) {
            customer.notes = body.notes.trim();
            changed.notes = customer.notes;
        }
        await customer.save();
        await writeAuditLog({
            actorId: user._id,
            action: 'customer.update',
            targetType: 'customer',
            targetId: String(customer._id),
            requestId: req.requestId,
            changedFields: changed,
        });
        res.status(200).json({
            data: toCustomerDTO(customer.toObject()),
        });
    }
    catch (err) {
        next(err);
    }
}
