import { AppError, BUSINESS_LIMITS } from '../contracts/types.js';
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SKU_REGEX = /^[A-Z0-9][A-Z0-9_-]{1,63}$/;
const IMEI_REGEX = /^[0-9]{15}$/;
const SERIAL_REGEX = /^[A-Z0-9][A-Z0-9_-]{2,63}$/;
const ATTR_KEY_REGEX = /^[a-zA-Z][a-zA-Z0-9_]{0,49}$/;
function isPlainObject(value) {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        return false;
    if (value instanceof Date || value instanceof RegExp)
        return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}
export function assertNoDangerousKeys(input, maxDepth = BUSINESS_LIMITS.MAX_SPEC_DEPTH, opts = {}) {
    const { allowDots = false, path = '' } = opts;
    function walk(val, depth, currentPath) {
        if (val === null || val === undefined || typeof val !== 'object') {
            return;
        }
        if (depth > maxDepth) {
            throw new AppError(422, 'INVALID_PAYLOAD', `Cấu trúc dữ liệu vượt quá độ sâu tối đa (${maxDepth}).`, { [currentPath || 'payload']: `Độ sâu tối đa là ${maxDepth}.` });
        }
        if (Array.isArray(val)) {
            for (let i = 0; i < val.length; i += 1) {
                walk(val[i], depth + 1, `${currentPath}[${i}]`);
            }
            return;
        }
        if (!isPlainObject(val)) {
            return;
        }
        const keys = Object.getOwnPropertyNames(val);
        for (const key of keys) {
            const nextPath = currentPath ? `${currentPath}.${key}` : key;
            if (FORBIDDEN_KEYS.has(key) ||
                key.startsWith('$') ||
                key.includes('\0') ||
                (!allowDots && key.includes('.'))) {
                throw new AppError(422, 'INVALID_PAYLOAD', `Khóa dữ liệu không được phép: "${key}".`, { [nextPath]: 'Khóa chứa ký tự hoặc từ khóa bị cấm.' });
            }
            walk(val[key], depth + 1, nextPath);
        }
    }
    walk(input, 0, path);
}
export function validateAttributeKey(key) {
    const trimmed = key.trim();
    if (!ATTR_KEY_REGEX.test(trimmed) || FORBIDDEN_KEYS.has(trimmed)) {
        throw new AppError(422, 'INVALID_ATTRIBUTE_KEY', `Mã thuộc tính không hợp lệ: "${key}".`, {
            key: 'Chỉ chấp nhận chữ cái, số và gạch dưới, bắt đầu bằng chữ cái (tối đa 50 ký tự).',
        });
    }
    return trimmed;
}
export function validateDynamicSpecifications(categoryAttributes, specs) {
    if (specs === undefined || specs === null) {
        specs = {};
    }
    if (!isPlainObject(specs)) {
        throw new AppError(422, 'VALIDATION_ERROR', 'specifications phải là một object hợp lệ.', {
            specifications: 'specifications phải là object.',
        });
    }
    assertNoDangerousKeys(specs, BUSINESS_LIMITS.MAX_SPEC_DEPTH, { path: 'specifications' });
    const fieldErrors = {};
    const cleaned = {};
    const attrMap = new Map();
    for (const attr of categoryAttributes) {
        attrMap.set(attr.key, attr);
        const rawVal = specs[attr.key];
        const fieldKey = `specifications.${attr.key}`;
        const isEmpty = rawVal === undefined ||
            rawVal === null ||
            (typeof rawVal === 'string' && rawVal.trim() === '') ||
            (Array.isArray(rawVal) && rawVal.length === 0);
        if (isEmpty) {
            if (attr.required) {
                fieldErrors[fieldKey] = `Thuộc tính "${attr.label}" là bắt buộc.`;
            }
            continue;
        }
        switch (attr.type) {
            case 'string': {
                if (typeof rawVal !== 'string') {
                    fieldErrors[fieldKey] = `Thuộc tính "${attr.label}" phải là chuỗi văn bản.`;
                }
                else if (rawVal.trim().length > 500) {
                    fieldErrors[fieldKey] = `Thuộc tính "${attr.label}" vượt quá 500 ký tự.`;
                }
                else {
                    cleaned[attr.key] = rawVal.trim();
                }
                break;
            }
            case 'number': {
                const num = typeof rawVal === 'number' ? rawVal : Number(rawVal);
                if (typeof rawVal === 'boolean' || !Number.isFinite(num)) {
                    fieldErrors[fieldKey] = `Thuộc tính "${attr.label}" phải là số hợp lệ.`;
                }
                else {
                    cleaned[attr.key] = num;
                }
                break;
            }
            case 'boolean': {
                if (typeof rawVal !== 'boolean') {
                    fieldErrors[fieldKey] = `Thuộc tính "${attr.label}" phải là giá trị đúng/sai (boolean).`;
                }
                else {
                    cleaned[attr.key] = rawVal;
                }
                break;
            }
            case 'enum': {
                const opts = attr.options ?? [];
                if (typeof rawVal !== 'string' || !opts.includes(rawVal)) {
                    fieldErrors[fieldKey] = `Thuộc tính "${attr.label}" phải thuộc một trong các giá trị: ${opts.join(', ')}.`;
                }
                else {
                    cleaned[attr.key] = rawVal;
                }
                break;
            }
            case 'array': {
                if (!Array.isArray(rawVal)) {
                    fieldErrors[fieldKey] = `Thuộc tính "${attr.label}" phải là danh sách (array).`;
                }
                else if (rawVal.length > 30) {
                    fieldErrors[fieldKey] = `Thuộc tính "${attr.label}" tối đa 30 phần tử.`;
                }
                else {
                    const opts = attr.options ?? [];
                    const normalizedItems = [];
                    let itemInvalid = false;
                    for (const item of rawVal) {
                        if (typeof item === 'string') {
                            const trimmed = item.trim();
                            if (!trimmed || (opts.length > 0 && !opts.includes(trimmed))) {
                                itemInvalid = true;
                                break;
                            }
                            normalizedItems.push(trimmed);
                        }
                        else if (typeof item === 'number' && Number.isFinite(item)) {
                            normalizedItems.push(item);
                        }
                        else if (typeof item === 'boolean') {
                            normalizedItems.push(item);
                        }
                        else {
                            itemInvalid = true;
                            break;
                        }
                    }
                    if (itemInvalid) {
                        fieldErrors[fieldKey] =
                            opts.length > 0
                                ? `Các phần tử của "${attr.label}" phải thuộc: ${opts.join(', ')}.`
                                : `Các phần tử của "${attr.label}" không hợp lệ.`;
                    }
                    else {
                        cleaned[attr.key] = normalizedItems;
                    }
                }
                break;
            }
        }
    }
    // Preserve safe structured extra keys (e.g., nested camera specs) already checked by assertNoDangerousKeys
    for (const [key, val] of Object.entries(specs)) {
        if (attrMap.has(key) || val === undefined)
            continue;
        cleaned[key] = val;
    }
    if (Object.keys(fieldErrors).length > 0) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Thông số kỹ thuật sản phẩm không hợp lệ theo định nghĩa danh mục.', fieldErrors);
    }
    return cleaned;
}
export function normalizeSku(sku) {
    if (typeof sku !== 'string') {
        throw new AppError(422, 'INVALID_SKU', 'SKU phải là chuỗi ký tự.', { sku: 'SKU không hợp lệ.' });
    }
    const normalized = sku.trim().toUpperCase();
    if (!SKU_REGEX.test(normalized)) {
        throw new AppError(422, 'INVALID_SKU', `Mã SKU "${sku}" không hợp lệ (chỉ gồm chữ in hoa, số, dấu "-" hoặc "_").`, { sku: 'Định dạng SKU không hợp lệ.' });
    }
    return normalized;
}
export function normalizeImei(imei) {
    if (typeof imei !== 'string') {
        throw new AppError(422, 'INVALID_IMEI', 'IMEI phải là chuỗi 15 chữ số.', {
            imei: 'IMEI phải gồm đúng 15 chữ số.',
        });
    }
    const normalized = imei.replace(/[\s-]+/g, '').trim();
    if (!IMEI_REGEX.test(normalized)) {
        throw new AppError(422, 'INVALID_IMEI', `IMEI "${imei}" phải gồm đúng 15 chữ số.`, {
            imei: 'IMEI phải gồm đúng 15 chữ số.',
        });
    }
    return normalized;
}
export function normalizeSerial(serial) {
    if (typeof serial !== 'string') {
        throw new AppError(422, 'INVALID_SERIAL', 'Số serial không hợp lệ.', {
            serialNumber: 'Số serial không hợp lệ.',
        });
    }
    const normalized = serial.trim().toUpperCase();
    if (!SERIAL_REGEX.test(normalized)) {
        throw new AppError(422, 'INVALID_SERIAL', `Số serial "${serial}" không hợp lệ.`, {
            serialNumber: 'Serial chỉ gồm chữ, số, dấu "-" hoặc "_" (3–64 ký tự).',
        });
    }
    return normalized;
}
export function buildDeviceIdentifiers(params) {
    const identifiers = [];
    const seen = new Set();
    let imei;
    let secondaryImei;
    let serialNumber;
    if (params.imei !== undefined && params.imei.trim() !== '') {
        imei = normalizeImei(params.imei);
        const ns = `imei:${imei}`;
        seen.add(ns);
        identifiers.push(ns);
    }
    if (params.secondaryImei !== undefined && params.secondaryImei.trim() !== '') {
        secondaryImei = normalizeImei(params.secondaryImei);
        const ns = `imei:${secondaryImei}`;
        if (seen.has(ns)) {
            throw new AppError(422, 'DUPLICATE_DEVICE_IDENTIFIER', 'IMEI phụ trùng với IMEI chính trong cùng thiết bị.', { secondaryImei: 'IMEI phụ không được trùng với IMEI chính.' });
        }
        seen.add(ns);
        identifiers.push(ns);
    }
    if (params.serialNumber !== undefined && params.serialNumber.trim() !== '') {
        serialNumber = normalizeSerial(params.serialNumber);
        const brandPrefix = (params.brand || 'GENERIC')
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, '_');
        const ns = `serial:${brandPrefix}:${serialNumber}`;
        if (seen.has(ns)) {
            throw new AppError(422, 'DUPLICATE_DEVICE_IDENTIFIER', 'Định danh serial bị trùng trong cùng thiết bị.', { serialNumber: 'Serial bị trùng.' });
        }
        seen.add(ns);
        identifiers.push(ns);
    }
    if (identifiers.length === 0) {
        throw new AppError(422, 'MISSING_DEVICE_IDENTIFIER', 'Thiết bị theo dõi từng chiếc phải có ít nhất một IMEI hoặc số serial.', { imei: 'Cần nhập IMEI hoặc số serial.' });
    }
    return { imei, secondaryImei, serialNumber, identifiers };
}
export function normalizeEmail(email) {
    return email.trim().toLowerCase();
}
export function normalizePhone(phone) {
    const digits = phone.replace(/[\s().-]+/g, '').trim();
    const normalized = digits.startsWith('+84') ? `0${digits.slice(3)}` : digits;
    if (!/^[0-9]{9,12}$/.test(normalized)) {
        throw new AppError(422, 'INVALID_PHONE', 'Số điện thoại không hợp lệ (cần 9–12 chữ số).', {
            phone: 'Số điện thoại không hợp lệ.',
        });
    }
    return normalized;
}
export function slugify(input) {
    return input
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 120);
}
export function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
