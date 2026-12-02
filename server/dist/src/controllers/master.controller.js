import mongoose from 'mongoose';
import { Branch, Location, Supplier } from '../models/core.models.js';
import { AppError } from '../contracts/types.js';
import { assertNoDangerousKeys, escapeRegex, slugify } from '../utils/sanitize.js';
import { writeAuditLog } from '../utils/audit.js';
function parsePagination(query) {
    const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(query.limit ?? '50'), 10) || 50));
    return { page, limit, skip: (page - 1) * limit };
}
export async function listBranches(req, res, next) {
    try {
        assertNoDangerousKeys(req.query, 2);
        const filter = {};
        if (req.query.active !== 'all')
            filter.active = true;
        const docs = await Branch.find(filter).sort({ code: 1 }).lean();
        res.status(200).json({
            data: docs.map((b) => ({
                _id: String(b._id),
                code: b.code,
                name: b.name,
                address: b.address,
                phone: b.phone,
                active: b.active,
            })),
            pageInfo: { page: 1, limit: docs.length || 20, total: docs.length, hasNext: false, nextCursor: null },
        });
    }
    catch (err) {
        next(err);
    }
}
export async function listLocations(req, res, next) {
    try {
        assertNoDangerousKeys(req.query, 2);
        const filter = {};
        if (req.query.active !== 'all')
            filter.active = true;
        if (typeof req.query.branchId === 'string' && req.query.branchId.trim()) {
            filter.branchId = req.query.branchId.trim().toUpperCase();
        }
        const docs = await Location.find(filter).sort({ branchId: 1, code: 1 }).lean();
        res.status(200).json({
            data: docs.map((l) => ({
                _id: String(l._id),
                code: l.code,
                branchId: l.branchId,
                name: l.name,
                kind: l.kind,
                active: l.active,
            })),
            pageInfo: { page: 1, limit: docs.length || 20, total: docs.length, hasNext: false, nextCursor: null },
        });
    }
    catch (err) {
        next(err);
    }
}
export async function listSuppliers(req, res, next) {
    try {
        assertNoDangerousKeys(req.query, 2);
        const { page, limit, skip } = parsePagination(req.query);
        const filter = {};
        if (req.query.active === 'true')
            filter.active = true;
        else if (req.query.active === 'false')
            filter.active = false;
        if (typeof req.query.q === 'string' && req.query.q.trim()) {
            const rx = new RegExp(escapeRegex(req.query.q.trim()), 'i');
            filter.$or = [{ code: rx }, { name: rx }, { contactName: rx }, { phone: rx }];
        }
        const [docs, total] = await Promise.all([
            Supplier.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
            Supplier.countDocuments(filter),
        ]);
        res.status(200).json({
            data: docs.map((s) => ({
                _id: String(s._id),
                code: s.code,
                name: s.name,
                contactName: s.contactName,
                phone: s.phone,
                email: s.email,
                address: s.address,
                paymentTerms: s.paymentTerms,
                active: s.active,
            })),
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
export async function createSupplier(req, res, next) {
    try {
        assertNoDangerousKeys(req.body ?? {}, 2);
        const body = (req.body ?? {});
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        if (!name || name.length > 150) {
            throw new AppError(422, 'VALIDATION_ERROR', 'Tên nhà cung cấp là bắt buộc.', {
                name: 'Tên nhà cung cấp phải từ 1 đến 150 ký tự.',
            });
        }
        const code = typeof body.code === 'string' && body.code.trim()
            ? body.code.trim().toUpperCase()
            : `SUP-${slugify(name).toUpperCase().slice(0, 20)}`;
        if (!/^[A-Z0-9][A-Z0-9_-]{1,63}$/.test(code)) {
            throw new AppError(422, 'VALIDATION_ERROR', 'Mã nhà cung cấp không hợp lệ.', {
                code: 'Mã chỉ gồm chữ in hoa, số, "-" hoặc "_".',
            });
        }
        const created = await Supplier.create({
            code,
            name,
            contactName: typeof body.contactName === 'string' ? body.contactName.trim() : undefined,
            phone: typeof body.phone === 'string' ? body.phone.trim() : undefined,
            email: typeof body.email === 'string' ? body.email.trim().toLowerCase() : undefined,
            address: typeof body.address === 'string' ? body.address.trim() : undefined,
            paymentTerms: typeof body.paymentTerms === 'string' ? body.paymentTerms.trim() : undefined,
            active: body.active !== false,
        });
        await writeAuditLog({
            actorId: req.user?._id,
            action: 'supplier.create',
            targetType: 'supplier',
            targetId: String(created._id),
            requestId: req.requestId,
            changedFields: { code: created.code, name: created.name },
        });
        res.status(201).json({
            data: {
                _id: String(created._id),
                code: created.code,
                name: created.name,
                contactName: created.contactName,
                phone: created.phone,
                email: created.email,
                address: created.address,
                paymentTerms: created.paymentTerms,
                active: created.active,
            },
        });
    }
    catch (err) {
        next(err);
    }
}
export async function updateSupplier(req, res, next) {
    try {
        assertNoDangerousKeys(req.body ?? {}, 2);
        const id = String(req.params.id);
        if (!mongoose.isValidObjectId(id)) {
            throw new AppError(400, 'INVALID_ID', 'ID nhà cung cấp không hợp lệ.');
        }
        const supplier = await Supplier.findById(id);
        if (!supplier) {
            throw new AppError(404, 'SUPPLIER_NOT_FOUND', 'Không tìm thấy nhà cung cấp.');
        }
        const body = (req.body ?? {});
        const changed = {};
        if (typeof body.name === 'string' && body.name.trim()) {
            supplier.name = body.name.trim();
            changed.name = supplier.name;
        }
        if (typeof body.contactName === 'string') {
            supplier.contactName = body.contactName.trim();
            changed.contactName = supplier.contactName;
        }
        if (typeof body.phone === 'string') {
            supplier.phone = body.phone.trim();
            changed.phone = supplier.phone;
        }
        if (typeof body.email === 'string') {
            supplier.email = body.email.trim().toLowerCase();
            changed.email = supplier.email;
        }
        if (typeof body.address === 'string') {
            supplier.address = body.address.trim();
            changed.address = supplier.address;
        }
        if (typeof body.paymentTerms === 'string') {
            supplier.paymentTerms = body.paymentTerms.trim();
            changed.paymentTerms = supplier.paymentTerms;
        }
        if (typeof body.active === 'boolean') {
            supplier.active = body.active;
            changed.active = supplier.active;
        }
        await supplier.save();
        await writeAuditLog({
            actorId: req.user?._id,
            action: 'supplier.update',
            targetType: 'supplier',
            targetId: String(supplier._id),
            requestId: req.requestId,
            changedFields: changed,
        });
        res.status(200).json({
            data: {
                _id: String(supplier._id),
                code: supplier.code,
                name: supplier.name,
                contactName: supplier.contactName,
                phone: supplier.phone,
                email: supplier.email,
                address: supplier.address,
                paymentTerms: supplier.paymentTerms,
                active: supplier.active,
            },
        });
    }
    catch (err) {
        next(err);
    }
}
