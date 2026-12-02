import type { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { Category, Product } from '../models/core.models.js';
import type { ICategoryAttribute, IProductSeo, IProductVariant } from '../models/core.models.js';
import { Device, Inventory, Order } from '../models/operations.models.js';
import {
  AppError,
  BUSINESS_LIMITS,
  DEFAULT_BRANCH_ID,
} from '../contracts/types.js';
import type { TrackingMode } from '../contracts/types.js';
import {
  assertNoDangerousKeys,
  escapeRegex,
  normalizeSku,
  slugify,
  validateDynamicSpecifications,
} from '../utils/sanitize.js';
import { cmpVnd, fromDecimal128, toDecimal128 } from '../utils/money.js';
import { writeAuditLog } from '../utils/audit.js';

function parsePagination(query: Request['query']) {
  const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(String(query.limit ?? '20'), 10) || 20));
  return { page, limit, skip: (page - 1) * limit };
}

function formatVariantPublic(v: IProductVariant) {
  return {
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
  };
}

function formatProductPublic(
  doc: Record<string, unknown>,
  categoryName: string | undefined,
  stockBySku: Map<string, number>,
  includeVariantStocks = false,
) {
  const variants = ((doc.variants as IProductVariant[]) ?? []).map(formatVariantPublic);
  let availableStock = 0;
  const variantStocks: Record<string, number> = {};
  for (const v of variants) {
    const qty = stockBySku.get(v.sku) ?? 0;
    variantStocks[v.sku] = qty;
    if (v.active) availableStock += qty;
  }

  // Strictly public DTO — never includes cost or internal device identifiers
  const dto: Record<string, unknown> = {
    _id: String(doc._id),
    name: doc.name as string,
    slug: doc.slug as string,
    categoryId: String(doc.categoryId),
    categoryName,
    brand: doc.brand as string,
    trackingMode: doc.trackingMode as TrackingMode,
    violator: doc.violator as string | undefined,
    tagline: doc.tagline as string | undefined,
    description: doc.description as string | undefined,
    isFeatured: Boolean(doc.isFeatured),
    cardTheme: (doc.cardTheme as 'light' | 'dark') || 'light',
    specifications: (doc.specifications as Record<string, unknown>) ?? {},
    variants,
    seo: (doc.seo as IProductSeo | undefined) ?? undefined,
    minPrice: fromDecimal128(doc.minPrice),
    availableStock,
    active: Boolean(doc.active),
    schemaVersion: Number(doc.schemaVersion ?? 1),
    createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : undefined,
    updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : undefined,
  };

  if (includeVariantStocks) {
    dto.variantStocks = variantStocks;
  }

  return dto;
}

function validateAndNormalizeVariants(raw: unknown): {
  variants: IProductVariant[];
  minPrice: mongoose.Types.Decimal128;
} {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Sản phẩm phải có ít nhất 1 biến thể (variant/SKU).', {
      variants: 'Cần ít nhất 1 biến thể.',
    });
  }
  if (raw.length > BUSINESS_LIMITS.MAX_VARIANTS_PER_PRODUCT) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      `Tối đa ${BUSINESS_LIMITS.MAX_VARIANTS_PER_PRODUCT} biến thể cho mỗi sản phẩm.`,
      { variants: `Vượt quá giới hạn ${BUSINESS_LIMITS.MAX_VARIANTS_PER_PRODUCT} biến thể.` },
    );
  }

  const seenSkus = new Set<string>();
  const fieldErrors: Record<string, string> = {};
  const normalized: IProductVariant[] = [];
  let minPriceStr: string | null = null;

  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      fieldErrors[`variants[${i}]`] = 'Biến thể không hợp lệ.';
      continue;
    }
    const v = item as Record<string, unknown>;

    let sku: string;
    try {
      sku = normalizeSku(String(v.sku ?? ''));
    } catch {
      fieldErrors[`variants[${i}].sku`] = 'Mã SKU không hợp lệ (chỉ chữ hoa, số, "-", "_").';
      continue;
    }

    // Intra-document SKU uniqueness guard (multikey unique index only guards cross-document!)
    if (seenSkus.has(sku)) {
      fieldErrors[`variants[${i}].sku`] = `Mã SKU "${sku}" bị trùng trong cùng sản phẩm.`;
      continue;
    }
    seenSkus.add(sku);

    const color = typeof v.color === 'string' ? v.color.trim() : '';
    if (!color) {
      fieldErrors[`variants[${i}].color`] = 'Màu sắc là bắt buộc.';
    }

    let priceDec: mongoose.Types.Decimal128;
    try {
      priceDec = toDecimal128(v.price as string | number, { field: `variants[${i}].price` });
    } catch {
      fieldErrors[`variants[${i}].price`] = 'Giá bán phải là chuỗi số nguyên VND không âm.';
      continue;
    }

    let originalPriceDec: mongoose.Types.Decimal128 | undefined;
    if (v.originalPrice !== undefined && v.originalPrice !== null && v.originalPrice !== '') {
      try {
        originalPriceDec = toDecimal128(v.originalPrice as string | number, {
          field: `variants[${i}].originalPrice`,
        });
      } catch {
        fieldErrors[`variants[${i}].originalPrice`] = 'Giá gốc phải là chuỗi số nguyên VND không âm.';
      }
    }

    const warrantyMonths =
      v.warrantyMonths === undefined ? 12 : Number(v.warrantyMonths);
    if (!Number.isInteger(warrantyMonths) || warrantyMonths < 0 || warrantyMonths > 120) {
      fieldErrors[`variants[${i}].warrantyMonths`] = 'Thời hạn bảo hành phải là số nguyên tháng (0–120).';
    }

    const images = Array.isArray(v.images)
      ? v.images.filter((img): img is string => typeof img === 'string' && img.trim().length > 0)
      : [];

    const active = v.active !== false;
    const priceStr = fromDecimal128(priceDec);
    if (active && (minPriceStr === null || cmpVnd(priceStr, minPriceStr) < 0)) {
      minPriceStr = priceStr;
    }

    const conditionGrade =
      v.conditionGrade === 'new' || v.conditionGrade === 'used_a' || v.conditionGrade === 'used_b'
        ? v.conditionGrade
        : undefined;

    normalized.push({
      sku,
      name: typeof v.name === 'string' && v.name.trim() ? v.name.trim() : undefined,
      color,
      colorHex: typeof v.colorHex === 'string' && v.colorHex.trim() ? v.colorHex.trim() : undefined,
      storageGb: typeof v.storageGb === 'number' && Number.isFinite(v.storageGb) ? v.storageGb : undefined,
      ramGb: typeof v.ramGb === 'number' && Number.isFinite(v.ramGb) ? v.ramGb : undefined,
      conditionGrade,
      price: priceDec,
      originalPrice: originalPriceDec,
      warrantyMonths,
      images,
      active,
    });
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Thông tin biến thể sản phẩm không hợp lệ.', fieldErrors);
  }

  // Fallback if all variants inactive
  if (minPriceStr === null) {
    minPriceStr = normalized.reduce((acc, cur) => {
      const p = fromDecimal128(cur.price);
      return cmpVnd(p, acc) < 0 ? p : acc;
    }, fromDecimal128(normalized[0].price));
  }

  return {
    variants: normalized,
    minPrice: toDecimal128(minPriceStr),
  };
}

async function resolveCategory(categoryRef: string) {
  if (mongoose.isValidObjectId(categoryRef)) {
    const byId = await Category.findById(categoryRef).lean();
    if (byId) return byId;
  }
  return Category.findOne({
    $or: [{ code: categoryRef.toUpperCase() }, { slug: categoryRef.toLowerCase() }],
  }).lean();
}

function parseSpecFilters(
  query: Request['query'],
  allowedAttrs: Map<string, ICategoryAttribute>,
): Record<string, unknown> {
  const specFilter: Record<string, unknown> = {};
  const fieldErrors: Record<string, string> = {};

  for (const [rawKey, rawVal] of Object.entries(query)) {
    if (!rawKey.startsWith('spec.')) continue;
    const remainder = rawKey.slice('spec.'.length);
    if (!remainder || remainder.includes('$') || remainder.includes('..') || remainder.includes('.')) {
      fieldErrors[rawKey] = 'Đường dẫn bộ lọc thông số không hợp lệ.';
      continue;
    }

    let attrKey = remainder;
    let rangeOp: '$gte' | '$lte' | null = null;
    if (remainder.endsWith('_min')) {
      attrKey = remainder.slice(0, -4);
      rangeOp = '$gte';
    } else if (remainder.endsWith('_max')) {
      attrKey = remainder.slice(0, -4);
      rangeOp = '$lte';
    }

    const attrDef = allowedAttrs.get(attrKey);
    if (!attrDef || !attrDef.filterable) {
      fieldErrors[rawKey] = `Thuộc tính "${attrKey}" không nằm trong danh sách bộ lọc cho phép.`;
      continue;
    }

    const strVal = Array.isArray(rawVal) ? String(rawVal[0] ?? '') : String(rawVal ?? '');
    if (strVal.trim() === '') continue;

    const mongoPath = `specifications.${attrKey}`;

    if (attrDef.type === 'number') {
      const num = Number(strVal);
      if (!Number.isFinite(num)) {
        fieldErrors[rawKey] = `Giá trị lọc cho "${attrDef.label}" phải là số.`;
        continue;
      }
      if (rangeOp) {
        const existing = (specFilter[mongoPath] as Record<string, number>) || {};
        existing[rangeOp] = num;
        specFilter[mongoPath] = existing;
      } else {
        specFilter[mongoPath] = num;
      }
    } else if (attrDef.type === 'boolean') {
      if (strVal !== 'true' && strVal !== 'false') {
        fieldErrors[rawKey] = `Giá trị lọc cho "${attrDef.label}" phải là true hoặc false.`;
        continue;
      }
      specFilter[mongoPath] = strVal === 'true';
    } else if (attrDef.type === 'enum' || attrDef.type === 'array') {
      const vals = strVal.split(',').map((s) => s.trim()).filter(Boolean);
      if (vals.length === 1) {
        specFilter[mongoPath] = vals[0];
      } else if (vals.length > 1) {
        specFilter[mongoPath] = { $in: vals };
      }
    } else {
      specFilter[mongoPath] = new RegExp(escapeRegex(strVal.trim()), 'i');
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new AppError(422, 'INVALID_FILTER', 'Bộ lọc thông số kỹ thuật không hợp lệ.', fieldErrors);
  }

  return specFilter;
}

export async function listProducts(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    assertNoDangerousKeys(req.query, 2, { allowDots: true });
    const { page, limit, skip } = parsePagination(req.query);

    const filter: Record<string, unknown> = {};

    // Active filter: public defaults to true; authenticated staff may request false/all
    const isStaff = Boolean(req.user && req.user.role !== 'customer');
    if (isStaff && req.query.active === 'all') {
      // no active restriction
    } else if (isStaff && req.query.active === 'false') {
      filter.active = false;
    } else {
      filter.active = true;
    }

    let selectedCategory: Awaited<ReturnType<typeof resolveCategory>> = null;
    if (typeof req.query.categoryId === 'string' && req.query.categoryId.trim()) {
      selectedCategory = await resolveCategory(req.query.categoryId.trim());
      if (!selectedCategory) {
        res.status(200).json({
          data: [],
          pageInfo: { page, limit, total: 0, hasNext: false, nextCursor: null },
        });
        return;
      }
      filter.categoryId = selectedCategory._id;
    }

    // Build allowlist of filterable attributes for dynamic spec.* query params
    const hasSpecParams = Object.keys(req.query).some((k) => k.startsWith('spec.'));
    if (hasSpecParams) {
      const allowedAttrs = new Map<string, ICategoryAttribute>();
      if (selectedCategory) {
        for (const attr of selectedCategory.attributes || []) {
          if (attr.filterable) allowedAttrs.set(attr.key, attr);
        }
      } else {
        const allCats = await Category.find({ active: true }).select('attributes').lean();
        for (const cat of allCats) {
          for (const attr of cat.attributes || []) {
            if (attr.filterable && !allowedAttrs.has(attr.key)) {
              allowedAttrs.set(attr.key, attr);
            }
          }
        }
      }
      const specFilter = parseSpecFilters(req.query, allowedAttrs);
      Object.assign(filter, specFilter);
    }

    if (typeof req.query.brand === 'string' && req.query.brand.trim()) {
      const brands = req.query.brand
        .split(',')
        .map((b) => b.trim())
        .filter(Boolean);
      if (brands.length === 1) {
        filter.brand = new RegExp(`^${escapeRegex(brands[0])}$`, 'i');
      } else if (brands.length > 1) {
        filter.brand = { $in: brands.map((b) => new RegExp(`^${escapeRegex(b)}$`, 'i')) };
      }
    }

    if (req.query.trackingMode === 'serialized' || req.query.trackingMode === 'bulk') {
      filter.trackingMode = req.query.trackingMode;
    }

    if (req.query.isFeatured === 'true') filter.isFeatured = true;
    else if (req.query.isFeatured === 'false') filter.isFeatured = false;

    // Price range filter using Decimal128 (never floats!)
    const priceCond: Record<string, mongoose.Types.Decimal128> = {};
    if (typeof req.query.minPrice === 'string' && req.query.minPrice.trim()) {
      priceCond.$gte = toDecimal128(req.query.minPrice.trim(), { field: 'minPrice' });
    }
    if (typeof req.query.maxPrice === 'string' && req.query.maxPrice.trim()) {
      priceCond.$lte = toDecimal128(req.query.maxPrice.trim(), { field: 'maxPrice' });
    }
    if (Object.keys(priceCond).length > 0) {
      filter.minPrice = priceCond;
    }

    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      const rx = new RegExp(escapeRegex(req.query.q.trim()), 'i');
      filter.$or = [{ name: rx }, { brand: rx }, { 'variants.sku': rx }, { tagline: rx }];
    }

    // Stable sort with _id tiebreaker
    let sortSpec: Record<string, 1 | -1>;
    switch (req.query.sort) {
      case 'price_asc':
        sortSpec = { minPrice: 1, _id: -1 };
        break;
      case 'price_desc':
        sortSpec = { minPrice: -1, _id: -1 };
        break;
      case 'name_asc':
        sortSpec = { name: 1, _id: -1 };
        break;
      default:
        sortSpec = { createdAt: -1, _id: -1 };
        break;
    }

    const [docs, total] = await Promise.all([
      Product.find(filter).sort(sortSpec).skip(skip).limit(limit).lean(),
      Product.countDocuments(filter),
    ]);

    const categoryIds = [...new Set(docs.map((d) => String(d.categoryId)))];
    const allSkus = docs.flatMap((d) => (d.variants || []).map((v) => v.sku));

    const [cats, invDocs] = await Promise.all([
      Category.find({ _id: { $in: categoryIds } }).select('_id name').lean(),
      Inventory.find({ sku: { $in: allSkus }, branchId: DEFAULT_BRANCH_ID })
        .select('sku stock')
        .lean(),
    ]);

    const catNameMap = new Map(cats.map((c) => [String(c._id), c.name]));
    const stockBySku = new Map(invDocs.map((i) => [i.sku, i.stock]));

    res.status(200).json({
      data: docs.map((d) =>
        formatProductPublic(
          d as unknown as Record<string, unknown>,
          catNameMap.get(String(d.categoryId)),
          stockBySku,
        ),
      ),
      pageInfo: {
        page,
        limit,
        total,
        hasNext: skip + docs.length < total,
        nextCursor: null,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const idOrSlug = String(req.params.id);
    const doc = mongoose.isValidObjectId(idOrSlug)
      ? await Product.findById(idOrSlug).lean()
      : await Product.findOne({ slug: idOrSlug.toLowerCase() }).lean();

    if (!doc) {
      throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm.');
    }

    const skus = (doc.variants || []).map((v) => v.sku);
    const [cat, invDocs] = await Promise.all([
      Category.findById(doc.categoryId).select('name').lean(),
      Inventory.find({ sku: { $in: skus }, branchId: DEFAULT_BRANCH_ID })
        .select('sku stock')
        .lean(),
    ]);
    const stockBySku = new Map(invDocs.map((i) => [i.sku, i.stock]));

    res.status(200).json({
      data: formatProductPublic(
        doc as unknown as Record<string, unknown>,
        cat?.name,
        stockBySku,
        true,
      ),
    });
  } catch (err) {
    next(err);
  }
}

export async function listSkus(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    assertNoDangerousKeys(req.query, 2);
    const { page, limit, skip } = parsePagination(req.query);

    const productMatch: Record<string, unknown> = {};
    if (req.query.active !== 'all') productMatch.active = true;
    if (typeof req.query.brand === 'string' && req.query.brand.trim()) {
      productMatch.brand = new RegExp(`^${escapeRegex(req.query.brand.trim())}$`, 'i');
    }
    if (req.query.trackingMode === 'serialized' || req.query.trackingMode === 'bulk') {
      productMatch.trackingMode = req.query.trackingMode;
    }
    if (typeof req.query.categoryId === 'string' && req.query.categoryId.trim()) {
      const cat = await resolveCategory(req.query.categoryId.trim());
      if (!cat) {
        res.status(200).json({
          data: [],
          pageInfo: { page, limit, total: 0, hasNext: false, nextCursor: null },
        });
        return;
      }
      productMatch.categoryId = cat._id;
    }

    const variantMatch: Record<string, unknown> = {};
    if (req.query.active !== 'all') variantMatch['variants.active'] = true;
    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      const rx = new RegExp(escapeRegex(req.query.q.trim()), 'i');
      variantMatch.$or = [{ name: rx }, { brand: rx }, { 'variants.sku': rx }, { 'variants.color': rx }];
    }

    const pipeline: mongoose.PipelineStage[] = [
      { $match: productMatch },
      { $unwind: '$variants' },
      ...(Object.keys(variantMatch).length > 0 ? [{ $match: variantMatch }] : []),
      { $sort: { 'variants.sku': 1 as const, _id: -1 as const } },
      {
        $facet: {
          rows: [{ $skip: skip }, { $limit: limit }],
          meta: [{ $count: 'total' }],
        },
      },
    ];

    const [result] = await Product.aggregate<{
      rows: Array<{
        _id: mongoose.Types.ObjectId;
        name: string;
        brand: string;
        categoryId: mongoose.Types.ObjectId;
        trackingMode: TrackingMode;
        variants: IProductVariant;
      }>;
      meta: Array<{ total: number }>;
    }>(pipeline);

    const rows = result?.rows ?? [];
    const total = result?.meta?.[0]?.total ?? 0;

    const skus = rows.map((r) => r.variants.sku);
    const invDocs = await Inventory.find({ sku: { $in: skus }, branchId: DEFAULT_BRANCH_ID })
      .select('sku stock')
      .lean();
    const stockMap = new Map(invDocs.map((i) => [i.sku, i.stock]));

    const data = rows.map((r) => ({
      productId: String(r._id),
      productName: r.name,
      brand: r.brand,
      categoryId: String(r.categoryId),
      trackingMode: r.trackingMode,
      sku: r.variants.sku,
      color: r.variants.color,
      colorHex: r.variants.colorHex,
      storageGb: r.variants.storageGb,
      price: fromDecimal128(r.variants.price),
      warrantyMonths: r.variants.warrantyMonths,
      image: r.variants.images?.[0],
      active: Boolean(r.variants.active),
      availableStock: stockMap.get(r.variants.sku) ?? 0,
    }));

    res.status(200).json({
      data,
      pageInfo: {
        page,
        limit,
        total,
        hasNext: skip + rows.length < total,
        nextCursor: null,
      },
    });
  } catch (err) {
    next(err);
  }
}

function sanitizeProductSeo(raw: unknown): IProductSeo | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Thông tin SEO sản phẩm không hợp lệ.', {
      seo: 'Dữ liệu SEO phải là đối tượng.',
    });
  }
  const obj = raw as Record<string, unknown>;
  const seo: IProductSeo = {};
  if (typeof obj.focusKeyword === 'string' && obj.focusKeyword.trim()) {
    seo.focusKeyword = obj.focusKeyword.trim().slice(0, 100);
  }
  if (typeof obj.metaTitle === 'string' && obj.metaTitle.trim()) {
    seo.metaTitle = obj.metaTitle.trim().slice(0, 120);
  }
  if (typeof obj.metaDescription === 'string' && obj.metaDescription.trim()) {
    seo.metaDescription = obj.metaDescription.trim().slice(0, 320);
  }
  if (typeof obj.ogImage === 'string' && obj.ogImage.trim()) {
    const img = obj.ogImage.trim();
    if (
      img.startsWith('https://') ||
      img.startsWith('http://') ||
      img.startsWith('/') ||
      /^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/i.test(img)
    ) {
      seo.ogImage = img;
    }
  }
  if (typeof obj.canonicalUrl === 'string' && obj.canonicalUrl.trim()) {
    const can = obj.canonicalUrl.trim().slice(0, 300);
    if (can.startsWith('https://') || can.startsWith('http://') || can.startsWith('/')) {
      seo.canonicalUrl = can;
    }
  }
  if (typeof obj.noindex === 'boolean') {
    seo.noindex = obj.noindex;
  }
  return Object.keys(seo).length > 0 ? seo : undefined;
}

export async function createProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    assertNoDangerousKeys(req.body ?? {}, BUSINESS_LIMITS.MAX_SPEC_DEPTH);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const fieldErrors: Record<string, string> = {};

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 200) {
      fieldErrors.name = 'Tên sản phẩm là bắt buộc (tối đa 200 ký tự).';
    }

    const brand = typeof body.brand === 'string' ? body.brand.trim() : '';
    if (!brand || brand.length > 100) {
      fieldErrors.brand = 'Thương hiệu là bắt buộc.';
    }

    const categoryRef = typeof body.categoryId === 'string' ? body.categoryId.trim() : '';
    if (!categoryRef) {
      fieldErrors.categoryId = 'Danh mục sản phẩm là bắt buộc.';
    }

    if (Object.keys(fieldErrors).length > 0) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Thông tin sản phẩm không hợp lệ.', fieldErrors);
    }

    const category = await resolveCategory(categoryRef);
    if (!category || !category.active) {
      throw new AppError(422, 'CATEGORY_NOT_FOUND', 'Danh mục không tồn tại hoặc đã ngừng hoạt động.', {
        categoryId: 'Danh mục không hợp lệ.',
      });
    }

    const validatedSpecs = validateDynamicSpecifications(
      category.attributes || [],
      body.specifications ?? {},
    );
    const { variants, minPrice } = validateAndNormalizeVariants(body.variants);

    const slug =
      typeof body.slug === 'string' && body.slug.trim() ? slugify(body.slug) : slugify(name);

    const seo = sanitizeProductSeo(body.seo);

    const created = await Product.create({
      name,
      slug,
      categoryId: category._id,
      brand,
      trackingMode: category.trackingMode,
      violator: typeof body.violator === 'string' ? body.violator.trim() : undefined,
      tagline: typeof body.tagline === 'string' ? body.tagline.trim() : undefined,
      description: typeof body.description === 'string' ? body.description.trim() : undefined,
      isFeatured: Boolean(body.isFeatured),
      cardTheme: body.cardTheme === 'dark' ? 'dark' : 'light',
      specifications: validatedSpecs,
      variants,
      seo,
      minPrice,
      active: body.active !== false,
      schemaVersion: category.schemaVersion || 1,
    });

    // Ensure Inventory documents exist for each variant SKU at CN01
    for (const v of variants) {
      await Inventory.updateOne(
        { sku: v.sku, branchId: DEFAULT_BRANCH_ID },
        {
          $setOnInsert: {
            sku: v.sku,
            productId: created._id,
            trackingMode: category.trackingMode,
            branchId: DEFAULT_BRANCH_ID,
            stock: 0,
            reserved: 0,
            shipped: 0,
            quarantined: 0,
          },
        },
        { upsert: true },
      );
    }

    await writeAuditLog({
      actorId: req.user?._id,
      action: 'product.create',
      targetType: 'product',
      targetId: String(created._id),
      requestId: req.requestId,
      changedFields: { name: created.name, brand: created.brand, skus: variants.map((v) => v.sku) },
    });

    const stockBySku = new Map(variants.map((v) => [v.sku, 0]));
    res.status(201).json({
      data: formatProductPublic(
        created.toObject() as unknown as Record<string, unknown>,
        category.name,
        stockBySku,
        true,
      ),
    });
  } catch (err) {
    next(err);
  }
}

export async function updateProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    assertNoDangerousKeys(req.body ?? {}, BUSINESS_LIMITS.MAX_SPEC_DEPTH);
    const idOrSlug = String(req.params.id);
    const product = mongoose.isValidObjectId(idOrSlug)
      ? await Product.findById(idOrSlug)
      : await Product.findOne({ slug: idOrSlug.toLowerCase() });

    if (!product) {
      throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm.');
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const changed: Record<string, unknown> = {};

    let category = await Category.findById(product.categoryId).lean();
    if (typeof body.categoryId === 'string' && body.categoryId.trim()) {
      const nextCat = await resolveCategory(body.categoryId.trim());
      if (!nextCat || !nextCat.active) {
        throw new AppError(422, 'CATEGORY_NOT_FOUND', 'Danh mục không tồn tại hoặc đã ngừng hoạt động.', {
          categoryId: 'Danh mục không hợp lệ.',
        });
      }
      category = nextCat;
      product.categoryId = nextCat._id;
      product.trackingMode = nextCat.trackingMode;
      product.schemaVersion = nextCat.schemaVersion || 1;
      changed.categoryId = String(nextCat._id);
    }

    if (typeof body.name === 'string') {
      const trimmed = body.name.trim();
      if (!trimmed || trimmed.length > 200) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Tên sản phẩm không hợp lệ.', {
          name: 'Tên sản phẩm phải từ 1 đến 200 ký tự.',
        });
      }
      product.name = trimmed;
      changed.name = trimmed;
    }

    if (typeof body.slug === 'string' && body.slug.trim()) {
      product.slug = slugify(body.slug);
      changed.slug = product.slug;
    }

    if (typeof body.brand === 'string' && body.brand.trim()) {
      product.brand = body.brand.trim();
      changed.brand = product.brand;
    }

    if (typeof body.violator === 'string') product.violator = body.violator.trim();
    if (typeof body.tagline === 'string') product.tagline = body.tagline.trim();
    if (typeof body.description === 'string') product.description = body.description.trim();
    if (typeof body.isFeatured === 'boolean') product.isFeatured = body.isFeatured;
    if (body.cardTheme === 'light' || body.cardTheme === 'dark') product.cardTheme = body.cardTheme;
    if (typeof body.active === 'boolean') {
      product.active = body.active;
      changed.active = body.active;
    }

    if (body.seo !== undefined) {
      product.seo = sanitizeProductSeo(body.seo);
      product.markModified('seo');
      changed.seoUpdated = true;
    }

    if (body.specifications !== undefined && category) {
      product.specifications = validateDynamicSpecifications(
        category.attributes || [],
        body.specifications,
      );
      product.markModified('specifications');
      changed.specificationsUpdated = true;
    }

    if (body.variants !== undefined) {
      const { variants, minPrice } = validateAndNormalizeVariants(body.variants);
      const nextSkuSet = new Set(variants.map((v) => v.sku));
      const removedSkus = product.variants
        .map((v) => v.sku)
        .filter((oldSku) => !nextSkuSet.has(oldSku));

      // SKU immutability: prevent deleting/renaming SKUs that already have devices or orders
      if (removedSkus.length > 0) {
        const [deviceRefs, orderRefs] = await Promise.all([
          Device.countDocuments({ sku: { $in: removedSkus } }),
          Order.countDocuments({ 'items.sku': { $in: removedSkus } }),
        ]);
        if (deviceRefs > 0 || orderRefs > 0) {
          throw new AppError(
            409,
            'SKU_IMMUTABLE',
            `Không thể xóa hoặc đổi mã SKU đã phát sinh thiết bị/chứng từ (${removedSkus.join(', ')}). Hãy chuyển trạng thái active = false.`,
            { variants: `SKU ${removedSkus.join(', ')} đã có chứng từ.` },
          );
        }
      }

      product.variants = variants;
      product.minPrice = minPrice;
      changed.skus = variants.map((v) => v.sku);

      for (const v of variants) {
        await Inventory.updateOne(
          { sku: v.sku, branchId: DEFAULT_BRANCH_ID },
          {
            $setOnInsert: {
              sku: v.sku,
              productId: product._id,
              trackingMode: product.trackingMode,
              branchId: DEFAULT_BRANCH_ID,
              stock: 0,
              reserved: 0,
              shipped: 0,
              quarantined: 0,
            },
          },
          { upsert: true },
        );
      }
    }

    await product.save();

    await writeAuditLog({
      actorId: req.user?._id,
      action: 'product.update',
      targetType: 'product',
      targetId: String(product._id),
      requestId: req.requestId,
      changedFields: changed,
    });

    const skus = product.variants.map((v) => v.sku);
    const invDocs = await Inventory.find({ sku: { $in: skus }, branchId: DEFAULT_BRANCH_ID })
      .select('sku stock')
      .lean();
    const stockBySku = new Map(invDocs.map((i) => [i.sku, i.stock]));

    res.status(200).json({
      data: formatProductPublic(
        product.toObject() as unknown as Record<string, unknown>,
        category?.name,
        stockBySku,
        true,
      ),
    });
  } catch (err) {
    next(err);
  }
}

export async function deactivateProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const idOrSlug = String(req.params.id);
    const product = mongoose.isValidObjectId(idOrSlug)
      ? await Product.findById(idOrSlug)
      : await Product.findOne({ slug: idOrSlug.toLowerCase() });

    if (!product) {
      throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm.');
    }

    product.active = false;
    await product.save();

    await writeAuditLog({
      actorId: req.user?._id,
      action: 'product.deactivate',
      targetType: 'product',
      targetId: String(product._id),
      requestId: req.requestId,
      changedFields: { active: false },
    });

    res.status(200).json({
      data: { _id: String(product._id), active: false },
    });
  } catch (err) {
    next(err);
  }
}
