import mongoose from 'mongoose';
import { Category, Product } from '../models/core.models.js';
import { AppError, BUSINESS_LIMITS } from '../contracts/types.js';
import { assertNoDangerousKeys, escapeRegex, slugify, validateAttributeKey, } from '../utils/sanitize.js';
import { writeAuditLog } from '../utils/audit.js';
const VALID_ATTR_TYPES = ['string', 'number', 'boolean', 'enum', 'array'];
const VALID_TRACKING_MODES = ['serialized', 'bulk'];
function parsePagination(query) {
    const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(query.limit ?? '20'), 10) || 20));
    return { page, limit, skip: (page - 1) * limit };
}
function toCategoryDTO(doc) {
    return {
        _id: String(doc._id),
        code: doc.code,
        name: doc.name,
        slug: doc.slug,
        description: doc.description,
        iconUrl: doc.iconUrl,
        trackingMode: doc.trackingMode,
        attributes: doc.attributes ?? [],
        active: Boolean(doc.active),
        schemaVersion: Number(doc.schemaVersion ?? 1),
        createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : undefined,
        updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : undefined,
    };
}
function validateAttributesList(raw) {
    if (raw === undefined)
        return [];
    if (!Array.isArray(raw)) {
        throw new AppError(422, 'VALIDATION_ERROR', 'attributes phải là một mảng.', {
            attributes: 'attributes phải là mảng.',
        });
    }
    if (raw.length > BUSINESS_LIMITS.MAX_ATTRIBUTES_PER_CATEGORY) {
        throw new AppError(422, 'VALIDATION_ERROR', `Tối đa ${BUSINESS_LIMITS.MAX_ATTRIBUTES_PER_CATEGORY} thuộc tính cho mỗi danh mục.`, { attributes: `Vượt quá giới hạn ${BUSINESS_LIMITS.MAX_ATTRIBUTES_PER_CATEGORY} thuộc tính.` });
    }
    const seenKeys = new Set();
    const fieldErrors = {};
    const result = [];
    for (let i = 0; i < raw.length; i += 1) {
        const item = raw[i];
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
            fieldErrors[`attributes[${i}]`] = 'Định nghĩa thuộc tính không hợp lệ.';
            continue;
        }
        const obj = item;
        let key;
        try {
            key = validateAttributeKey(String(obj.key ?? ''));
        }
        catch {
            fieldErrors[`attributes[${i}].key`] = 'Mã thuộc tính không hợp lệ.';
            continue;
        }
        if (seenKeys.has(key)) {
            fieldErrors[`attributes[${i}].key`] = `Mã thuộc tính "${key}" bị trùng trong danh mục.`;
            continue;
        }
        seenKeys.add(key);
        const label = typeof obj.label === 'string' ? obj.label.trim() : '';
        if (!label || label.length > 100) {
            fieldErrors[`attributes[${i}].label`] = 'Tên hiển thị thuộc tính là bắt buộc (tối đa 100 ký tự).';
        }
        const type = obj.type;
        if (!VALID_ATTR_TYPES.includes(type)) {
            fieldErrors[`attributes[${i}].type`] = `Kiểu dữ liệu không hợp lệ (${VALID_ATTR_TYPES.join(', ')}).`;
        }
        let options;
        if (obj.options !== undefined) {
            if (!Array.isArray(obj.options)) {
                fieldErrors[`attributes[${i}].options`] = 'options phải là mảng chuỗi.';
            }
            else {
                options = obj.options
                    .map((v) => (typeof v === 'string' ? v.trim() : ''))
                    .filter(Boolean);
            }
        }
        if (type === 'enum' && (!options || options.length === 0)) {
            fieldErrors[`attributes[${i}].options`] = 'Thuộc tính kiểu enum bắt buộc có ít nhất 1 lựa chọn.';
        }
        result.push({
            key,
            label,
            type,
            required: Boolean(obj.required),
            unit: typeof obj.unit === 'string' && obj.unit.trim() ? obj.unit.trim() : undefined,
            options,
            filterable: Boolean(obj.filterable),
            displayOrder: typeof obj.displayOrder === 'number' && Number.isFinite(obj.displayOrder)
                ? obj.displayOrder
                : i + 1,
        });
    }
    if (Object.keys(fieldErrors).length > 0) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Định nghĩa thuộc tính danh mục không hợp lệ.', fieldErrors);
    }
    return result;
}
async function findCategoryByIdOrSlug(idOrSlug) {
    if (mongoose.isValidObjectId(idOrSlug)) {
        const byId = await Category.findById(idOrSlug);
        if (byId)
            return byId;
    }
    return Category.findOne({
        $or: [{ code: idOrSlug.toUpperCase() }, { slug: idOrSlug.toLowerCase() }],
    });
}
export async function listCategories(req, res, next) {
    try {
        assertNoDangerousKeys(req.query, 2);
        const { page, limit, skip } = parsePagination(req.query);
        const filter = {};
        if (req.query.active === 'true')
            filter.active = true;
        else if (req.query.active === 'false')
            filter.active = false;
        else if (req.query.active !== 'all')
            filter.active = true;
        if (typeof req.query.trackingMode === 'string' && VALID_TRACKING_MODES.includes(req.query.trackingMode)) {
            filter.trackingMode = req.query.trackingMode;
        }
        if (typeof req.query.q === 'string' && req.query.q.trim()) {
            const rx = new RegExp(escapeRegex(req.query.q.trim()), 'i');
            filter.$or = [{ name: rx }, { code: rx }, { slug: rx }];
        }
        const [docs, total] = await Promise.all([
            Category.find(filter).sort({ createdAt: 1, _id: 1 }).skip(skip).limit(limit).lean(),
            Category.countDocuments(filter),
        ]);
        res.status(200).json({
            data: docs.map((d) => toCategoryDTO(d)),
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
export async function getCategory(req, res, next) {
    try {
        const cat = await findCategoryByIdOrSlug(String(req.params.id));
        if (!cat) {
            throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Không tìm thấy danh mục.');
        }
        res.status(200).json({ data: toCategoryDTO(cat.toObject()) });
    }
    catch (err) {
        next(err);
    }
}
export async function createCategory(req, res, next) {
    try {
        assertNoDangerousKeys(req.body ?? {}, 3);
        const body = (req.body ?? {});
        const fieldErrors = {};
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        if (!name || name.length > 120) {
            fieldErrors.name = 'Tên danh mục là bắt buộc (tối đa 120 ký tự).';
        }
        const rawCode = typeof body.code === 'string' && body.code.trim()
            ? body.code.trim().toUpperCase()
            : `CAT_${slugify(name).replace(/-/g, '_').toUpperCase()}`;
        if (!/^[A-Z0-9][A-Z0-9_-]{1,63}$/.test(rawCode)) {
            fieldErrors.code = 'Mã danh mục chỉ gồm chữ in hoa, số, "-" hoặc "_".';
        }
        const rawSlug = typeof body.slug === 'string' && body.slug.trim() ? slugify(body.slug) : slugify(name);
        if (!rawSlug) {
            fieldErrors.slug = 'Slug danh mục không hợp lệ.';
        }
        const trackingMode = body.trackingMode || 'serialized';
        if (!VALID_TRACKING_MODES.includes(trackingMode)) {
            fieldErrors.trackingMode = 'trackingMode phải là "serialized" hoặc "bulk".';
        }
        if (Object.keys(fieldErrors).length > 0) {
            throw new AppError(422, 'VALIDATION_ERROR', 'Thông tin danh mục không hợp lệ.', fieldErrors);
        }
        const attributes = validateAttributesList(body.attributes);
        const created = await Category.create({
            code: rawCode,
            name,
            slug: rawSlug,
            description: typeof body.description === 'string' ? body.description.trim() : undefined,
            iconUrl: typeof body.iconUrl === 'string' ? body.iconUrl.trim() : undefined,
            trackingMode,
            attributes,
            active: body.active !== false,
            schemaVersion: 1,
        });
        await writeAuditLog({
            actorId: req.user?._id,
            action: 'category.create',
            targetType: 'category',
            targetId: String(created._id),
            requestId: req.requestId,
            changedFields: { code: created.code, name: created.name, trackingMode: created.trackingMode },
        });
        res.status(201).json({
            data: toCategoryDTO(created.toObject()),
        });
    }
    catch (err) {
        next(err);
    }
}
export async function updateCategory(req, res, next) {
    try {
        assertNoDangerousKeys(req.body ?? {}, 3);
        const cat = await findCategoryByIdOrSlug(String(req.params.id));
        if (!cat) {
            throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Không tìm thấy danh mục.');
        }
        const body = (req.body ?? {});
        const changed = {};
        if (typeof body.name === 'string') {
            const trimmed = body.name.trim();
            if (!trimmed || trimmed.length > 120) {
                throw new AppError(422, 'VALIDATION_ERROR', 'Tên danh mục không hợp lệ.', {
                    name: 'Tên danh mục phải từ 1 đến 120 ký tự.',
                });
            }
            cat.name = trimmed;
            changed.name = trimmed;
        }
        if (typeof body.slug === 'string' && body.slug.trim()) {
            cat.slug = slugify(body.slug);
            changed.slug = cat.slug;
        }
        if (typeof body.description === 'string') {
            cat.description = body.description.trim();
            changed.description = cat.description;
        }
        if (typeof body.iconUrl === 'string') {
            cat.iconUrl = body.iconUrl.trim();
            changed.iconUrl = cat.iconUrl;
        }
        if (typeof body.active === 'boolean') {
            cat.active = body.active;
            changed.active = body.active;
        }
        if (body.attributes !== undefined) {
            const nextAttrs = validateAttributesList(body.attributes);
            // Detect breaking type change if products already exist in this category
            const oldAttrMap = new Map(cat.attributes.map((a) => [a.key, a.type]));
            const typeChangedKeys = nextAttrs
                .filter((a) => oldAttrMap.has(a.key) && oldAttrMap.get(a.key) !== a.type)
                .map((a) => a.key);
            if (typeChangedKeys.length > 0) {
                const affectedProducts = await Product.countDocuments({ categoryId: cat._id });
                if (affectedProducts > 0 && body.confirmBreakingChange !== true) {
                    throw new AppError(409, 'CATEGORY_SCHEMA_BREAKING_CHANGE', `Đổi kiểu thuộc tính (${typeChangedKeys.join(', ')}) ảnh hưởng tới ${affectedProducts} sản phẩm hiện có. Vui lòng xác nhận trước khi tiếp tục.`, { attributes: `Ảnh hưởng ${affectedProducts} sản phẩm.` });
                }
            }
            cat.attributes = nextAttrs;
            cat.schemaVersion += 1;
            changed.attributesCount = nextAttrs.length;
            changed.schemaVersion = cat.schemaVersion;
        }
        await cat.save();
        await writeAuditLog({
            actorId: req.user?._id,
            action: 'category.update',
            targetType: 'category',
            targetId: String(cat._id),
            requestId: req.requestId,
            changedFields: changed,
        });
        res.status(200).json({
            data: toCategoryDTO(cat.toObject()),
        });
    }
    catch (err) {
        next(err);
    }
}
export async function deactivateCategory(req, res, next) {
    try {
        const cat = await findCategoryByIdOrSlug(String(req.params.id));
        if (!cat) {
            throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Không tìm thấy danh mục.');
        }
        cat.active = false;
        await cat.save();
        await writeAuditLog({
            actorId: req.user?._id,
            action: 'category.deactivate',
            targetType: 'category',
            targetId: String(cat._id),
            requestId: req.requestId,
            changedFields: { active: false },
        });
        res.status(200).json({
            data: toCategoryDTO(cat.toObject()),
        });
    }
    catch (err) {
        next(err);
    }
}
