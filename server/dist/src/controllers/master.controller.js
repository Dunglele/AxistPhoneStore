import mongoose from 'mongoose';
import { AuditLog, Branch, Location, StoreSetting, Supplier } from '../models/core.models.js';
import { User } from '../models/user.model.js';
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
export async function listAuditLogs(req, res, next) {
    try {
        assertNoDangerousKeys(req.query, 2);
        const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
        const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit ?? '30'), 10) || 30));
        const skip = (page - 1) * limit;
        const filter = {};
        if (typeof req.query.targetType === 'string' && req.query.targetType.trim()) {
            filter.targetType = req.query.targetType.trim();
        }
        if (typeof req.query.action === 'string' && req.query.action.trim()) {
            filter.action = new RegExp(escapeRegex(req.query.action.trim()), 'i');
        }
        if (typeof req.query.q === 'string' && req.query.q.trim()) {
            const rx = new RegExp(escapeRegex(req.query.q.trim()), 'i');
            filter.$or = [{ action: rx }, { targetType: rx }, { targetId: rx }, { requestId: rx }];
        }
        const [docs, total] = await Promise.all([
            AuditLog.find(filter).sort({ occurredAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
            AuditLog.countDocuments(filter),
        ]);
        const actorIds = Array.from(new Set(docs.map((d) => (d.actorId ? String(d.actorId) : '')).filter(Boolean)));
        const users = actorIds.length
            ? await User.find({ _id: { $in: actorIds } }).select('_id name email role').lean()
            : [];
        const userMap = new Map(users.map((u) => [String(u._id), u]));
        res.status(200).json({
            data: docs.map((d) => {
                const actor = d.actorId ? userMap.get(String(d.actorId)) : undefined;
                return {
                    _id: String(d._id),
                    actorId: d.actorId ? String(d.actorId) : undefined,
                    actorName: actor?.name ?? 'Hệ thống',
                    actorEmail: actor?.email,
                    actorRole: actor?.role,
                    action: d.action,
                    targetType: d.targetType,
                    targetId: d.targetId,
                    requestId: d.requestId,
                    changedFields: d.changedFields ?? {},
                    createdAt: d.occurredAt instanceof Date ? d.occurredAt.toISOString() : undefined,
                };
            }),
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
const DEFAULT_HERO_CAROUSEL = {
    mode: 'random',
    images: [],
    imageOpacity: 0.34,
    scrimOpacity: 0.72,
    autoplayMs: 5500,
    heroTitle: 'Cửa Hàng',
    heroSubtitle: 'Cách tốt nhất để chọn mua smartphone chính hãng, minh bạch từng IMEI.',
};
function isValidImageSource(value) {
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > 2_000_000)
        return false;
    if (trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('/')) {
        return true;
    }
    if (/^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
        return true;
    }
    return false;
}
export async function getHeroCarouselConfig(_req, res, next) {
    try {
        const doc = await StoreSetting.findOne({ key: 'hero_carousel' }).lean();
        const cfg = doc?.heroCarousel;
        res.status(200).json({
            data: {
                mode: cfg?.mode === 'custom' ? 'custom' : 'random',
                images: Array.isArray(cfg?.images) ? cfg.images : DEFAULT_HERO_CAROUSEL.images,
                imageOpacity: typeof cfg?.imageOpacity === 'number'
                    ? cfg.imageOpacity
                    : DEFAULT_HERO_CAROUSEL.imageOpacity,
                scrimOpacity: typeof cfg?.scrimOpacity === 'number'
                    ? cfg.scrimOpacity
                    : DEFAULT_HERO_CAROUSEL.scrimOpacity,
                autoplayMs: typeof cfg?.autoplayMs === 'number'
                    ? cfg.autoplayMs
                    : DEFAULT_HERO_CAROUSEL.autoplayMs,
                heroTitle: typeof cfg?.heroTitle === 'string' && cfg.heroTitle.trim()
                    ? cfg.heroTitle.trim()
                    : DEFAULT_HERO_CAROUSEL.heroTitle,
                heroSubtitle: typeof cfg?.heroSubtitle === 'string' && cfg.heroSubtitle.trim()
                    ? cfg.heroSubtitle.trim()
                    : DEFAULT_HERO_CAROUSEL.heroSubtitle,
                updatedAt: doc?.updatedAt instanceof Date ? doc.updatedAt.toISOString() : undefined,
            },
        });
    }
    catch (err) {
        next(err);
    }
}
export async function updateHeroCarouselConfig(req, res, next) {
    try {
        assertNoDangerousKeys(req.body ?? {}, 3);
        const body = (req.body ?? {});
        const fieldErrors = {};
        const modeRaw = body.mode;
        const mode = modeRaw === 'custom' ? 'custom' : 'random';
        if (modeRaw !== undefined && modeRaw !== 'random' && modeRaw !== 'custom') {
            fieldErrors.mode = 'Chế độ ảnh chỉ chấp nhận "random" hoặc "custom".';
        }
        const imagesRaw = body.images;
        let images = [];
        if (imagesRaw !== undefined) {
            if (!Array.isArray(imagesRaw)) {
                fieldErrors.images = 'Danh sách ảnh phải là mảng.';
            }
            else if (imagesRaw.length > 10) {
                fieldErrors.images = 'Tối đa 10 ảnh trong carousel Hero.';
            }
            else {
                const cleaned = [];
                for (const item of imagesRaw) {
                    if (typeof item !== 'string' || !isValidImageSource(item)) {
                        fieldErrors.images =
                            'Mỗi ảnh phải là đường dẫn http(s)://, đường dẫn nội bộ hoặc ảnh tải lên hợp lệ.';
                        break;
                    }
                    const trimmed = item.trim();
                    if (!cleaned.includes(trimmed)) {
                        cleaned.push(trimmed);
                    }
                }
                images = cleaned;
            }
        }
        if (mode === 'custom' && images.length === 0 && !fieldErrors.images) {
            fieldErrors.images = 'Vui lòng thêm ít nhất 1 ảnh khi bật chế độ ảnh tùy chỉnh.';
        }
        const imageOpacity = Number(body.imageOpacity ?? DEFAULT_HERO_CAROUSEL.imageOpacity);
        if (!Number.isFinite(imageOpacity) || imageOpacity < 0.05 || imageOpacity > 1) {
            fieldErrors.imageOpacity = 'Độ rõ ảnh nền phải từ 5% (0.05) đến 100% (1.0).';
        }
        const scrimOpacity = Number(body.scrimOpacity ?? DEFAULT_HERO_CAROUSEL.scrimOpacity);
        if (!Number.isFinite(scrimOpacity) || scrimOpacity < 0 || scrimOpacity > 0.95) {
            fieldErrors.scrimOpacity = 'Độ che phủ lớp mờ chữ phải từ 0% (0.0) đến 95% (0.95).';
        }
        const autoplayMs = Math.round(Number(body.autoplayMs ?? DEFAULT_HERO_CAROUSEL.autoplayMs));
        if (!Number.isFinite(autoplayMs) || autoplayMs < 2500 || autoplayMs > 15000) {
            fieldErrors.autoplayMs = 'Thời gian chuyển slide phải từ 2.500ms đến 15.000ms.';
        }
        const heroTitle = body.heroTitle === undefined
            ? DEFAULT_HERO_CAROUSEL.heroTitle
            : typeof body.heroTitle === 'string'
                ? body.heroTitle.trim()
                : '';
        if (!heroTitle || heroTitle.length > 80) {
            fieldErrors.heroTitle = 'Tiêu đề chính Hero phải từ 1 đến 80 ký tự.';
        }
        const heroSubtitle = body.heroSubtitle === undefined
            ? DEFAULT_HERO_CAROUSEL.heroSubtitle
            : typeof body.heroSubtitle === 'string'
                ? body.heroSubtitle.trim()
                : '';
        if (!heroSubtitle || heroSubtitle.length > 220) {
            fieldErrors.heroSubtitle = 'Mô tả phụ Hero phải từ 1 đến 220 ký tự.';
        }
        if (Object.keys(fieldErrors).length > 0) {
            throw new AppError(422, 'VALIDATION_ERROR', 'Cấu hình Hero Carousel không hợp lệ.', fieldErrors);
        }
        const normalized = {
            mode,
            images,
            imageOpacity: Math.round(imageOpacity * 100) / 100,
            scrimOpacity: Math.round(scrimOpacity * 100) / 100,
            autoplayMs,
            heroTitle,
            heroSubtitle,
        };
        const updated = await StoreSetting.findOneAndUpdate({ key: 'hero_carousel' }, {
            $set: {
                key: 'hero_carousel',
                heroCarousel: normalized,
                updatedBy: req.user?._id,
            },
        }, { upsert: true, returnDocument: 'after' }).lean();
        await writeAuditLog({
            actorId: req.user?._id,
            action: 'storefront.hero.update',
            targetType: 'store_setting',
            targetId: 'hero_carousel',
            requestId: req.requestId,
            changedFields: {
                mode: normalized.mode,
                imageCount: normalized.images.length,
                imageOpacity: normalized.imageOpacity,
                scrimOpacity: normalized.scrimOpacity,
                autoplayMs: normalized.autoplayMs,
                heroTitle: normalized.heroTitle,
                heroSubtitle: normalized.heroSubtitle,
            },
        });
        res.status(200).json({
            data: {
                ...normalized,
                updatedAt: updated?.updatedAt instanceof Date ? updated.updatedAt.toISOString() : undefined,
            },
        });
    }
    catch (err) {
        next(err);
    }
}
