import type { NextFunction, Request, Response } from 'express';
import { StoreSetting } from '../models/core.models.js';
import { AppError } from '../contracts/types.js';
import { assertNoDangerousKeys } from '../utils/sanitize.js';
import { writeAuditLog } from '../utils/audit.js';

export type ShelfCardIconName =
  | 'none'
  | 'check-circle'
  | 'scan-line'
  | 'shield-check'
  | 'refresh-cw'
  | 'truck'
  | 'sparkles'
  | 'award'
  | 'credit-card'
  | 'headphones'
  | 'smartphone'
  | 'zap'
  | 'gift'
  | 'tag';

export interface ShelfEditorialCardConfig {
  id: string;
  size: 'default' | 'wide' | 'half';
  theme: 'light' | 'dark';
  backgroundColor?: string;
  textColor?: string;
  icon?: ShelfCardIconName;
  iconColor?: string;
  eyebrow?: string;
  eyebrowTone?: 'default' | 'orange';
  title: string;
  description?: string;
  priceText?: string;
  imageSrc?: string;
  imageAlt?: string;
  to?: string;
  indicator?: 'chevron' | 'plus' | 'external';
}

export interface ShelfCardSlotConfig {
  id: string;
  kind: 'editorial' | 'stack';
  card?: ShelfEditorialCardConfig;
  stackCards?: ShelfEditorialCardConfig[];
}

export type ShelfProductSource = 'none' | 'featured' | 'all' | 'used' | 'category' | 'manual';

export interface StorefrontShelfConfig {
  id: string;
  enabled: boolean;
  mainTitle: string;
  secondaryTitle?: string;
  actionLabel?: string;
  actionTo?: string;
  scrollStep?: number;
  productSource: ShelfProductSource;
  productCardStyle: 'editorial' | 'product';
  productEditorialTheme?: 'auto' | 'light' | 'dark';
  categoryId?: string;
  productIds?: string[];
  productLimit?: number;
  emptyTitle?: string;
  emptyDescription?: string;
  leadingSlots: ShelfCardSlotConfig[];
  trailingSlots: ShelfCardSlotConfig[];
}

export interface RelatedShelfConfig {
  enabled: boolean;
  mainTitle: string;
  secondaryTemplate: string;
  fallbackSecondary: string;
  actionLabel: string;
  limit: number;
}

export interface StorefrontShelvesPayload {
  shelves: StorefrontShelfConfig[];
  relatedShelf: RelatedShelfConfig;
}

const ALLOWED_ICONS = new Set<ShelfCardIconName>([
  'none',
  'check-circle',
  'scan-line',
  'shield-check',
  'refresh-cw',
  'truck',
  'sparkles',
  'award',
  'credit-card',
  'headphones',
  'smartphone',
  'zap',
  'gift',
  'tag',
]);

const ALLOWED_SOURCES = new Set<ShelfProductSource>([
  'none',
  'featured',
  'all',
  'used',
  'category',
  'manual',
]);

const HEX_COLOR_REGEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export const DEFAULT_RELATED_SHELF: RelatedShelfConfig = {
  enabled: true,
  mainTitle: 'Sản phẩm liên quan.',
  secondaryTemplate: 'Khám phá thêm lựa chọn nổi bật trong {category} và hệ sinh thái Axist.',
  fallbackSecondary: 'Có thể bạn cũng sẽ yêu thích.',
  actionLabel: 'Xem thêm →',
  limit: 8,
};

export const DEFAULT_STOREFRONT_SHELVES: StorefrontShelfConfig[] = [
  {
    id: 'shelf-latest',
    enabled: true,
    mainTitle: 'Sản phẩm mới nhất.',
    secondaryTitle: 'Hiệu năng đỉnh cao, minh bạch từng IMEI.',
    actionLabel: 'Xem tất cả →',
    actionTo: '/products',
    scrollStep: 420,
    productSource: 'featured',
    productCardStyle: 'editorial',
    productEditorialTheme: 'auto',
    productLimit: 10,
    emptyTitle: 'Chưa có sản phẩm nổi bật',
    emptyDescription: 'Sản phẩm mới sẽ sớm xuất hiện tại đây.',
    leadingSlots: [],
    trailingSlots: [],
  },
  {
    id: 'shelf-featured',
    enabled: true,
    mainTitle: 'Lựa chọn nổi bật.',
    secondaryTitle: 'Đủ phiên bản, đủ sắc màu.',
    scrollStep: 333,
    productSource: 'all',
    productCardStyle: 'product',
    productEditorialTheme: 'auto',
    productLimit: 12,
    emptyTitle: 'Danh mục đang trống',
    emptyDescription: 'Vui lòng quay lại sau.',
    leadingSlots: [],
    trailingSlots: [],
  },
  {
    id: 'shelf-tradein',
    enabled: true,
    mainTitle: 'Thu cũ kiểm định.',
    secondaryTitle: 'Định giá minh bạch, bảo toàn vòng đời thiết bị.',
    scrollStep: 360,
    productSource: 'used',
    productCardStyle: 'product',
    productEditorialTheme: 'auto',
    productLimit: 10,
    leadingSlots: [
      {
        id: 'slot-tradein-lead',
        kind: 'editorial',
        card: {
          id: 'card-tradein-lead',
          size: 'default',
          theme: 'dark',
          eyebrow: 'THU CŨ ĐỔI MỚI',
          eyebrowTone: 'orange',
          title: 'Nâng đời dễ dàng với máy đã kiểm định 24 bước.',
          description:
            'Công khai dung lượng pin, tình trạng linh kiện nguyên bản và lịch sử IMEI rõ ràng trước khi mua.',
          priceText: 'Bảo hành tối thiểu 6 tháng',
          imageSrc: 'https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-15-pro.jpg',
          imageAlt: 'Thiết bị thu cũ kiểm định 24 bước',
          to: '/products?category=smartphone-thu-cu',
          indicator: 'chevron',
        },
      },
    ],
    trailingSlots: [
      {
        id: 'slot-tradein-trail',
        kind: 'editorial',
        card: {
          id: 'card-tradein-trail',
          size: 'default',
          theme: 'light',
          eyebrow: 'QUY TRÌNH MINH BẠCH',
          eyebrowTone: 'default',
          title: 'Định giá tại quầy. Thanh toán tách bạch.',
          description:
            'Kỹ thuật viên kiểm định trực tiếp, quản lý duyệt giá và ghi nhận chứng từ mua lại minh bạch.',
          imageSrc:
            'https://images.unsplash.com/photo-1695048133142-1a20484d2569?auto=format&fit=crop&w=900&q=80',
          imageAlt: 'Quy trình kiểm định thu cũ tại quầy',
          to: '/contact',
          indicator: 'external',
        },
      },
    ],
  },
  {
    id: 'shelf-services',
    enabled: true,
    mainTitle: 'Chỉ có tại AxistPhoneStore.',
    secondaryTitle: 'Dịch vụ trọn gói.',
    scrollStep: 420,
    productSource: 'none',
    productCardStyle: 'editorial',
    productEditorialTheme: 'auto',
    leadingSlots: [
      {
        id: 'slot-srv-1',
        kind: 'editorial',
        card: {
          id: 'card-srv-1',
          size: 'default',
          theme: 'light',
          backgroundColor: '#ffffff',
          icon: 'check-circle',
          iconColor: '#008009',
          eyebrow: 'KIỂM ĐỊNH 24 BƯỚC',
          eyebrowTone: 'default',
          title: 'Mỗi thiết bị đều vượt qua quy trình kiểm tra nghiêm ngặt.',
          description:
            'Từ ngoại hình, màn hình, Face ID đến sức khỏe pin — mọi thông số kỹ thuật được lưu trữ chính xác.',
          to: '/products?category=smartphone-thu-cu',
          indicator: 'plus',
        },
      },
      {
        id: 'slot-srv-stack',
        kind: 'stack',
        stackCards: [
          {
            id: 'card-srv-stack-1',
            size: 'half',
            theme: 'light',
            backgroundColor: '#e8f2fc',
            textColor: '#00224d',
            icon: 'scan-line',
            iconColor: '#0071e3',
            title: 'Tra cứu vòng đời IMEI.',
            description: 'Theo dõi xuyên suốt từ nhập kho, bán hàng đến bảo hành.',
            to: '/account/orders',
            indicator: 'chevron',
          },
          {
            id: 'card-srv-stack-2',
            size: 'half',
            theme: 'light',
            backgroundColor: '#e8f6ea',
            textColor: '#103819',
            icon: 'shield-check',
            iconColor: '#008009',
            title: 'Bảo hành theo đơn bán.',
            description: 'Tự động đối chiếu ngày mua, thời hạn và phụ kiện tiếp nhận.',
            to: '/account/orders',
            indicator: 'chevron',
          },
        ],
      },
      {
        id: 'slot-srv-3',
        kind: 'editorial',
        card: {
          id: 'card-srv-3',
          size: 'default',
          theme: 'light',
          backgroundColor: '#fff4eb',
          textColor: '#571f00',
          icon: 'refresh-cw',
          iconColor: '#b64400',
          eyebrow: 'THU CŨ ĐỔI MỚI',
          eyebrowTone: 'default',
          title: 'Tái sử dụng định danh, bảo toàn lịch sử máy.',
          description:
            'Thiết bị thu cũ vào khu cách ly kiểm định kỹ thuật trước khi được quản lý duyệt tái bán.',
          to: '/products?category=smartphone-thu-cu',
          indicator: 'chevron',
        },
      },
      {
        id: 'slot-srv-4',
        kind: 'editorial',
        card: {
          id: 'card-srv-4',
          size: 'default',
          theme: 'dark',
          backgroundColor: '#1d1d1f',
          icon: 'truck',
          iconColor: '#2997ff',
          eyebrow: 'GIAO HÀNG & COD',
          eyebrowTone: 'default',
          title: 'Xuất kho đúng IMEI. Giao hàng toàn quốc.',
          description:
            'Kiểm tra đúng mã máy trước khi bàn giao vận chuyển, tách bạch trạng thái giao hàng và đối soát COD.',
          to: '/cart',
          indicator: 'chevron',
        },
      },
      {
        id: 'slot-srv-5',
        kind: 'editorial',
        card: {
          id: 'card-srv-5',
          size: 'wide',
          theme: 'light',
          backgroundColor: '#ffffff',
          eyebrow: 'KHO HÀNG THỰC TẾ',
          eyebrowTone: 'default',
          title: 'Tồn kho chuẩn xác theo từng SKU và chi nhánh.',
          description:
            'Cập nhật tồn khả dụng tức thời giữa bán hàng tại quầy POS và đặt hàng trực tuyến — không bán vượt tồn.',
          imageSrc: 'https://fdn2.gsmarena.com/vv/bigpic/samsung-galaxy-s25-ultra-sm-s938.jpg',
          imageAlt: 'Quản lý tồn kho chuẩn xác tại AxistPhoneStore',
          to: '/products',
          indicator: 'chevron',
        },
      },
    ],
    trailingSlots: [],
  },
];

function isValidImageSource(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.length > 2_000_000) return false;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('/')) {
    return true;
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }
  return false;
}

function isSafeLink(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.length > 300) return false;
  return (
    trimmed.startsWith('/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('#')
  );
}

function sanitizeOptionalString(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

function sanitizeHex(val: unknown, fieldPath: string, errors: Record<string, string>): string | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val !== 'string') {
    errors[fieldPath] = 'Mã màu phải là chuỗi hex hợp lệ (VD: #ffffff).';
    return undefined;
  }
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  if (!HEX_COLOR_REGEX.test(trimmed)) {
    errors[fieldPath] = `Mã màu không hợp lệ: "${trimmed}".`;
    return undefined;
  }
  return trimmed;
}

function validateEditorialCard(
  raw: unknown,
  path: string,
  errors: Record<string, string>,
  forceHalf = false,
): ShelfEditorialCardConfig {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = sanitizeOptionalString(obj.id, 64) || `card-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const sizeRaw = forceHalf ? 'half' : obj.size;
  const size: 'default' | 'wide' | 'half' =
    sizeRaw === 'wide' || sizeRaw === 'half' ? sizeRaw : 'default';
  const theme: 'light' | 'dark' = obj.theme === 'dark' ? 'dark' : 'light';
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  if (!title || title.length > 160) {
    errors[`${path}.title`] = 'Tiêu đề thẻ phải từ 1 đến 160 ký tự.';
  }

  const imageSrc = typeof obj.imageSrc === 'string' ? obj.imageSrc.trim() : '';
  if (imageSrc && !isValidImageSource(imageSrc)) {
    errors[`${path}.imageSrc`] = 'Đường dẫn ảnh thẻ không hợp lệ.';
  }

  const to = typeof obj.to === 'string' ? obj.to.trim() : '';
  if (to && !isSafeLink(to)) {
    errors[`${path}.to`] = 'Liên kết thẻ phải bắt đầu bằng "/", "https://" hoặc "http://".';
  }

  const iconRaw = typeof obj.icon === 'string' ? (obj.icon as ShelfCardIconName) : 'none';
  const icon: ShelfCardIconName = ALLOWED_ICONS.has(iconRaw) ? iconRaw : 'none';
  const indicatorRaw = obj.indicator;
  const indicator: 'chevron' | 'plus' | 'external' =
    indicatorRaw === 'plus' || indicatorRaw === 'external' ? indicatorRaw : 'chevron';
  const eyebrowTone: 'default' | 'orange' = obj.eyebrowTone === 'orange' ? 'orange' : 'default';

  const card: ShelfEditorialCardConfig = {
    id,
    size,
    theme,
    title,
    eyebrowTone,
    indicator,
  };

  const bg = sanitizeHex(obj.backgroundColor, `${path}.backgroundColor`, errors);
  if (bg) card.backgroundColor = bg;
  const tc = sanitizeHex(obj.textColor, `${path}.textColor`, errors);
  if (tc) card.textColor = tc;
  if (icon !== 'none') card.icon = icon;
  const ic = sanitizeHex(obj.iconColor, `${path}.iconColor`, errors);
  if (ic) card.iconColor = ic;

  const eyebrow = sanitizeOptionalString(obj.eyebrow, 80);
  if (eyebrow) card.eyebrow = eyebrow;
  const description = sanitizeOptionalString(obj.description, 320);
  if (description) card.description = description;
  const priceText = sanitizeOptionalString(obj.priceText, 80);
  if (priceText) card.priceText = priceText;
  if (imageSrc && size !== 'half') card.imageSrc = imageSrc;
  const imageAlt = sanitizeOptionalString(obj.imageAlt, 160);
  if (imageAlt) card.imageAlt = imageAlt;
  if (to) card.to = to;

  return card;
}

function validateSlots(
  raw: unknown,
  path: string,
  errors: Record<string, string>,
): ShelfCardSlotConfig[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    errors[path] = 'Danh sách thẻ phải là mảng.';
    return [];
  }
  if (raw.length > 12) {
    errors[path] = 'Mỗi vùng chứa tối đa 12 cột thẻ.';
    return [];
  }

  const result: ShelfCardSlotConfig[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const slotObj = (raw[i] && typeof raw[i] === 'object' ? raw[i] : {}) as Record<string, unknown>;
    const slotPath = `${path}[${i}]`;
    const id = sanitizeOptionalString(slotObj.id, 64) || `slot-${i + 1}-${Date.now()}`;
    const kind: 'editorial' | 'stack' = slotObj.kind === 'stack' ? 'stack' : 'editorial';

    if (kind === 'stack') {
      const stackRaw = Array.isArray(slotObj.stackCards) ? slotObj.stackCards : [];
      if (stackRaw.length === 0 || stackRaw.length > 2) {
        errors[`${slotPath}.stackCards`] = 'Cột thẻ xếp chồng phải chứa 1 hoặc 2 thẻ nửa chiều cao.';
        continue;
      }
      const stackCards = stackRaw.map((c, idx) =>
        validateEditorialCard(c, `${slotPath}.stackCards[${idx}]`, errors, true),
      );
      result.push({ id, kind: 'stack', stackCards });
    } else {
      const card = validateEditorialCard(slotObj.card, `${slotPath}.card`, errors, false);
      result.push({ id, kind: 'editorial', card });
    }
  }
  return result;
}

function normalizeStoredShelves(raw: unknown): StorefrontShelvesPayload {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const shelves = Array.isArray(obj.shelves) && obj.shelves.length > 0
    ? (obj.shelves as StorefrontShelfConfig[])
    : DEFAULT_STOREFRONT_SHELVES;

  const relRaw = (obj.relatedShelf && typeof obj.relatedShelf === 'object'
    ? obj.relatedShelf
    : {}) as Record<string, unknown>;

  const relatedShelf: RelatedShelfConfig = {
    enabled: typeof relRaw.enabled === 'boolean' ? relRaw.enabled : DEFAULT_RELATED_SHELF.enabled,
    mainTitle:
      typeof relRaw.mainTitle === 'string' && relRaw.mainTitle.trim()
        ? relRaw.mainTitle.trim()
        : DEFAULT_RELATED_SHELF.mainTitle,
    secondaryTemplate:
      typeof relRaw.secondaryTemplate === 'string' && relRaw.secondaryTemplate.trim()
        ? relRaw.secondaryTemplate.trim()
        : DEFAULT_RELATED_SHELF.secondaryTemplate,
    fallbackSecondary:
      typeof relRaw.fallbackSecondary === 'string' && relRaw.fallbackSecondary.trim()
        ? relRaw.fallbackSecondary.trim()
        : DEFAULT_RELATED_SHELF.fallbackSecondary,
    actionLabel:
      typeof relRaw.actionLabel === 'string' && relRaw.actionLabel.trim()
        ? relRaw.actionLabel.trim()
        : DEFAULT_RELATED_SHELF.actionLabel,
    limit:
      typeof relRaw.limit === 'number' && Number.isFinite(relRaw.limit)
        ? Math.min(16, Math.max(1, Math.round(relRaw.limit)))
        : DEFAULT_RELATED_SHELF.limit,
  };

  return { shelves, relatedShelf };
}

export async function getStorefrontShelvesConfig(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const doc = await StoreSetting.findOne({ key: 'home_shelves' }).lean();
    const normalized = normalizeStoredShelves(doc?.shelvesConfig);
    res.status(200).json({
      data: {
        ...normalized,
        updatedAt: doc?.updatedAt instanceof Date ? doc.updatedAt.toISOString() : undefined,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function updateStorefrontShelvesConfig(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    assertNoDangerousKeys(req.body ?? {}, 8);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const fieldErrors: Record<string, string> = {};

    const shelvesRaw = body.shelves;
    if (!Array.isArray(shelvesRaw) || shelvesRaw.length === 0) {
      fieldErrors.shelves = 'Cần ít nhất 1 section sk-shelf trong cấu hình.';
    } else if (shelvesRaw.length > 15) {
      fieldErrors.shelves = 'Tối đa 15 section sk-shelf trên trang chủ.';
    }

    const shelves: StorefrontShelfConfig[] = [];
    const seenIds = new Set<string>();

    if (Array.isArray(shelvesRaw)) {
      for (let i = 0; i < Math.min(shelvesRaw.length, 15); i += 1) {
        const s = (shelvesRaw[i] && typeof shelvesRaw[i] === 'object'
          ? shelvesRaw[i]
          : {}) as Record<string, unknown>;
        const path = `shelves[${i}]`;

        let id = sanitizeOptionalString(s.id, 64) || `shelf-${i + 1}`;
        id = id.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64) || `shelf-${i + 1}`;
        if (seenIds.has(id)) {
          id = `${id}-${i + 1}`;
        }
        seenIds.add(id);

        const mainTitle = typeof s.mainTitle === 'string' ? s.mainTitle.trim() : '';
        if (!mainTitle || mainTitle.length > 120) {
          fieldErrors[`${path}.mainTitle`] = 'Tiêu đề chính của section phải từ 1 đến 120 ký tự.';
        }

        const actionTo = typeof s.actionTo === 'string' ? s.actionTo.trim() : '';
        if (actionTo && !isSafeLink(actionTo)) {
          fieldErrors[`${path}.actionTo`] = 'Đường dẫn nút xem thêm không hợp lệ.';
        }

        const sourceRaw = typeof s.productSource === 'string' ? (s.productSource as ShelfProductSource) : 'none';
        const productSource: ShelfProductSource = ALLOWED_SOURCES.has(sourceRaw) ? sourceRaw : 'none';
        const productCardStyle: 'editorial' | 'product' =
          s.productCardStyle === 'product' ? 'product' : 'editorial';
        const productEditorialTheme: 'auto' | 'light' | 'dark' =
          s.productEditorialTheme === 'light' || s.productEditorialTheme === 'dark'
            ? s.productEditorialTheme
            : 'auto';

        const scrollStepRaw = Number(s.scrollStep ?? (productCardStyle === 'product' ? 333 : 420));
        const scrollStep = Number.isFinite(scrollStepRaw)
          ? Math.min(800, Math.max(200, Math.round(scrollStepRaw)))
          : 420;

        const productLimitRaw = Number(s.productLimit ?? 12);
        const productLimit = Number.isFinite(productLimitRaw)
          ? Math.min(30, Math.max(1, Math.round(productLimitRaw)))
          : 12;

        const productIds = Array.isArray(s.productIds)
          ? Array.from(
              new Set(
                s.productIds
                  .filter((pid): pid is string => typeof pid === 'string' && pid.trim().length > 0)
                  .map((pid) => pid.trim())
                  .slice(0, 30),
              ),
            )
          : [];

        const leadingSlots = validateSlots(s.leadingSlots, `${path}.leadingSlots`, fieldErrors);
        const trailingSlots = validateSlots(s.trailingSlots, `${path}.trailingSlots`, fieldErrors);

        const shelf: StorefrontShelfConfig = {
          id,
          enabled: typeof s.enabled === 'boolean' ? s.enabled : true,
          mainTitle,
          scrollStep,
          productSource,
          productCardStyle,
          productEditorialTheme,
          productLimit,
          leadingSlots,
          trailingSlots,
        };

        const secondaryTitle = sanitizeOptionalString(s.secondaryTitle, 200);
        if (secondaryTitle) shelf.secondaryTitle = secondaryTitle;
        const actionLabel = sanitizeOptionalString(s.actionLabel, 60);
        if (actionLabel) shelf.actionLabel = actionLabel;
        if (actionTo) shelf.actionTo = actionTo;
        const categoryId = sanitizeOptionalString(s.categoryId, 64);
        if (categoryId) shelf.categoryId = categoryId;
        if (productIds.length > 0) shelf.productIds = productIds;
        const emptyTitle = sanitizeOptionalString(s.emptyTitle, 120);
        if (emptyTitle) shelf.emptyTitle = emptyTitle;
        const emptyDescription = sanitizeOptionalString(s.emptyDescription, 220);
        if (emptyDescription) shelf.emptyDescription = emptyDescription;

        shelves.push(shelf);
      }
    }

    const relRaw = (body.relatedShelf && typeof body.relatedShelf === 'object'
      ? body.relatedShelf
      : DEFAULT_RELATED_SHELF) as Record<string, unknown>;
    const relMainTitle =
      typeof relRaw.mainTitle === 'string' ? relRaw.mainTitle.trim() : DEFAULT_RELATED_SHELF.mainTitle;
    if (!relMainTitle || relMainTitle.length > 120) {
      fieldErrors['relatedShelf.mainTitle'] = 'Tiêu đề kệ Sản phẩm liên quan phải từ 1 đến 120 ký tự.';
    }
    const relLimitRaw = Number(relRaw.limit ?? DEFAULT_RELATED_SHELF.limit);
    const relLimit = Number.isFinite(relLimitRaw)
      ? Math.min(16, Math.max(1, Math.round(relLimitRaw)))
      : DEFAULT_RELATED_SHELF.limit;

    const relatedShelf: RelatedShelfConfig = {
      enabled: typeof relRaw.enabled === 'boolean' ? relRaw.enabled : true,
      mainTitle: relMainTitle,
      secondaryTemplate:
        sanitizeOptionalString(relRaw.secondaryTemplate, 220) ?? DEFAULT_RELATED_SHELF.secondaryTemplate,
      fallbackSecondary:
        sanitizeOptionalString(relRaw.fallbackSecondary, 220) ?? DEFAULT_RELATED_SHELF.fallbackSecondary,
      actionLabel: sanitizeOptionalString(relRaw.actionLabel, 60) ?? DEFAULT_RELATED_SHELF.actionLabel,
      limit: relLimit,
    };

    if (Object.keys(fieldErrors).length > 0) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'Cấu hình các section sk-shelf không hợp lệ.',
        fieldErrors,
      );
    }

    const normalized: StorefrontShelvesPayload = { shelves, relatedShelf };

    const updated = await StoreSetting.findOneAndUpdate(
      { key: 'home_shelves' },
      {
        $set: {
          key: 'home_shelves',
          shelvesConfig: normalized,
          updatedBy: req.user?._id,
        },
      },
      { upsert: true, returnDocument: 'after' },
    ).lean();

    await writeAuditLog({
      actorId: req.user?._id,
      action: 'storefront.shelves.update',
      targetType: 'store_setting',
      targetId: 'home_shelves',
      requestId: req.requestId,
      changedFields: {
        shelfCount: normalized.shelves.length,
        enabledShelfIds: normalized.shelves.filter((s) => s.enabled).map((s) => s.id),
        relatedShelfEnabled: normalized.relatedShelf.enabled,
      },
    });

    res.status(200).json({
      data: {
        ...normalized,
        updatedAt: updated?.updatedAt instanceof Date ? updated.updatedAt.toISOString() : undefined,
      },
    });
  } catch (err) {
    next(err);
  }
}
