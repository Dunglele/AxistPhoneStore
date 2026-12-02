import type { NextFunction, Request, Response } from 'express';
import { Category, Product, StoreSetting } from '../models/core.models.js';
import { AppError } from '../contracts/types.js';
import { assertNoDangerousKeys } from '../utils/sanitize.js';
import { writeAuditLog } from '../utils/audit.js';
import { fromDecimal128 } from '../utils/money.js';

export type SeoTitleSeparator = '—' | '|' | '·' | '-' | '»';

export interface SeoPageMetaConfig {
  key: 'home' | 'products' | 'about' | 'contact';
  path: string;
  label: string;
  focusKeyword?: string;
  metaTitle: string;
  metaDescription: string;
  canonicalUrl?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  noindex?: boolean;
  nofollow?: boolean;
}

export interface SeoOrganizationConfig {
  name: string;
  legalName?: string;
  logoUrl?: string;
  phone?: string;
  email?: string;
  streetAddress?: string;
  city?: string;
  country?: string;
  sameAs: string[];
}

export interface SeoRedirectRule {
  id: string;
  fromPath: string;
  toPath: string;
  statusCode: 301 | 302;
  enabled: boolean;
}

export interface SeoConfigPayload {
  siteName: string;
  titleSeparator: SeoTitleSeparator;
  titleTemplate: string;
  siteUrl: string;
  defaultTitle: string;
  defaultDescription: string;
  defaultKeywords: string;
  defaultOgImage: string;
  twitterCard: 'summary_large_image' | 'summary';
  twitterHandle?: string;
  locale: string;
  robotsIndex: boolean;
  robotsFollow: boolean;
  robotsTxtExtra?: string;
  googleSiteVerification?: string;
  bingSiteVerification?: string;
  enableSitemap: boolean;
  enableProductSchema: boolean;
  enableOrganizationSchema: boolean;
  organization: SeoOrganizationConfig;
  pages: SeoPageMetaConfig[];
  redirects: SeoRedirectRule[];
}

const ALLOWED_SEPARATORS = new Set<SeoTitleSeparator>(['—', '|', '·', '-', '»']);
const ALLOWED_PAGE_KEYS = new Set<SeoPageMetaConfig['key']>(['home', 'products', 'about', 'contact']);

export const DEFAULT_SEO_CONFIG: SeoConfigPayload = {
  siteName: 'AxistPhoneStore',
  titleSeparator: '—',
  titleTemplate: '{title} {sep} {siteName}',
  siteUrl: 'https://axistphonestore.vn',
  defaultTitle: 'AxistPhoneStore — Cửa Hàng Smartphone Chính Hãng & Minh Bạch IMEI',
  defaultDescription:
    'Mua smartphone chính hãng, máy thu cũ kiểm định 24 bước, tra cứu vòng đời IMEI và bảo hành minh bạch tại AxistPhoneStore.',
  defaultKeywords:
    'smartphone chính hãng, điện thoại, iphone, samsung, thu cũ đổi mới, kiểm định imei, bảo hành điện thoại, axistphonestore',
  defaultOgImage: '/axist-logo.png',
  twitterCard: 'summary_large_image',
  twitterHandle: '@axistphonestore',
  locale: 'vi_VN',
  robotsIndex: true,
  robotsFollow: true,
  robotsTxtExtra: '',
  googleSiteVerification: '',
  bingSiteVerification: '',
  enableSitemap: true,
  enableProductSchema: true,
  enableOrganizationSchema: true,
  organization: {
    name: 'AxistPhoneStore',
    legalName: 'Hệ thống Cửa hàng Smartphone AxistPhoneStore',
    logoUrl: '/axist-logo.png',
    phone: '+84-1900-6868',
    email: 'support@axistphonestore.vn',
    streetAddress: '245 Nguyễn Thị Minh Khai, Quận 1',
    city: 'TP. Hồ Chí Minh',
    country: 'VN',
    sameAs: [],
  },
  pages: [
    {
      key: 'home',
      path: '/',
      label: 'Trang chủ Cửa Hàng',
      focusKeyword: 'smartphone chính hãng',
      metaTitle: 'Cửa Hàng Smartphone Chính Hãng & Minh Bạch IMEI — AxistPhoneStore',
      metaDescription:
        'Khám phá smartphone chính hãng, máy thu cũ kiểm định 24 bước và tra cứu vòng đời từng IMEI minh bạch tại AxistPhoneStore.',
      ogImage: '/axist-logo.png',
      noindex: false,
      nofollow: false,
    },
    {
      key: 'products',
      path: '/products',
      label: 'Danh mục Sản phẩm',
      focusKeyword: 'mua smartphone chính hãng',
      metaTitle: 'Tất Cả Sản Phẩm Smartphone & Phụ Kiện — AxistPhoneStore',
      metaDescription:
        'Lọc nhanh smartphone chính hãng theo hãng, RAM, dung lượng, giá bán và tồn kho thực tế tại AxistPhoneStore.',
      ogImage: '/axist-logo.png',
      noindex: false,
      nofollow: false,
    },
    {
      key: 'about',
      path: '/about',
      label: 'Giới thiệu',
      focusKeyword: 'AxistPhoneStore',
      metaTitle: 'Về AxistPhoneStore — Chuẩn Mực Minh Bạch IMEI & Kiểm Định 24 Bước',
      metaDescription:
        'Tìm hiểu triết lý bán lẻ smartphone minh bạch vòng đời IMEI, quy trình thu cũ kiểm định 24 bước và bảo hành tại AxistPhoneStore.',
      ogImage: '/axist-logo.png',
      noindex: false,
      nofollow: false,
    },
    {
      key: 'contact',
      path: '/contact',
      label: 'Liên hệ & Tư vấn',
      focusKeyword: 'liên hệ AxistPhoneStore',
      metaTitle: 'Liên Hệ Chuyên Gia & Hệ Thống Cửa Hàng — AxistPhoneStore',
      metaDescription:
        'Kết nối trực tiếp chuyên gia tư vấn chọn máy, định giá thu cũ tại quầy và hỗ trợ bảo hành IMEI tại AxistPhoneStore.',
      ogImage: '/axist-logo.png',
      noindex: false,
      nofollow: false,
    },
  ],
  redirects: [],
};

function isValidUrlOrPath(value: string): boolean {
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

function normalizeSiteUrl(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_SEO_CONFIG.siteUrl;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_SEO_CONFIG.siteUrl;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return `${parsed.protocol}//${parsed.host}${parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '')}`;
    }
  } catch {
    // fallback
  }
  return DEFAULT_SEO_CONFIG.siteUrl;
}

function mergeStoredSeoConfig(raw: unknown): SeoConfigPayload {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const sepRaw = obj.titleSeparator as SeoTitleSeparator;
  const orgRaw = (obj.organization && typeof obj.organization === 'object'
    ? obj.organization
    : {}) as Record<string, unknown>;

  const storedPages = Array.isArray(obj.pages) ? (obj.pages as SeoPageMetaConfig[]) : [];
  const pageByKey = new Map(storedPages.map((p) => [p.key, p]));
  const pages: SeoPageMetaConfig[] = DEFAULT_SEO_CONFIG.pages.map((def) => {
    const hit = pageByKey.get(def.key);
    if (!hit) return def;
    return {
      key: def.key,
      path: def.path,
      label: def.label,
      focusKeyword: typeof hit.focusKeyword === 'string' ? hit.focusKeyword : def.focusKeyword,
      metaTitle: typeof hit.metaTitle === 'string' && hit.metaTitle.trim() ? hit.metaTitle : def.metaTitle,
      metaDescription:
        typeof hit.metaDescription === 'string' && hit.metaDescription.trim()
          ? hit.metaDescription
          : def.metaDescription,
      canonicalUrl: typeof hit.canonicalUrl === 'string' ? hit.canonicalUrl : undefined,
      ogTitle: typeof hit.ogTitle === 'string' ? hit.ogTitle : undefined,
      ogDescription: typeof hit.ogDescription === 'string' ? hit.ogDescription : undefined,
      ogImage: typeof hit.ogImage === 'string' ? hit.ogImage : def.ogImage,
      noindex: Boolean(hit.noindex),
      nofollow: Boolean(hit.nofollow),
    };
  });

  const redirects: SeoRedirectRule[] = Array.isArray(obj.redirects)
    ? (obj.redirects as SeoRedirectRule[])
        .filter((r) => r && typeof r.fromPath === 'string' && typeof r.toPath === 'string')
        .slice(0, 100)
    : [];

  return {
    siteName:
      typeof obj.siteName === 'string' && obj.siteName.trim()
        ? obj.siteName.trim()
        : DEFAULT_SEO_CONFIG.siteName,
    titleSeparator: ALLOWED_SEPARATORS.has(sepRaw) ? sepRaw : DEFAULT_SEO_CONFIG.titleSeparator,
    titleTemplate:
      typeof obj.titleTemplate === 'string' && obj.titleTemplate.trim()
        ? obj.titleTemplate.trim()
        : DEFAULT_SEO_CONFIG.titleTemplate,
    siteUrl: normalizeSiteUrl(obj.siteUrl),
    defaultTitle:
      typeof obj.defaultTitle === 'string' && obj.defaultTitle.trim()
        ? obj.defaultTitle.trim()
        : DEFAULT_SEO_CONFIG.defaultTitle,
    defaultDescription:
      typeof obj.defaultDescription === 'string' && obj.defaultDescription.trim()
        ? obj.defaultDescription.trim()
        : DEFAULT_SEO_CONFIG.defaultDescription,
    defaultKeywords:
      typeof obj.defaultKeywords === 'string'
        ? obj.defaultKeywords.trim()
        : DEFAULT_SEO_CONFIG.defaultKeywords,
    defaultOgImage:
      typeof obj.defaultOgImage === 'string' && obj.defaultOgImage.trim()
        ? obj.defaultOgImage.trim()
        : DEFAULT_SEO_CONFIG.defaultOgImage,
    twitterCard: obj.twitterCard === 'summary' ? 'summary' : 'summary_large_image',
    twitterHandle:
      typeof obj.twitterHandle === 'string' ? obj.twitterHandle.trim() : DEFAULT_SEO_CONFIG.twitterHandle,
    locale: typeof obj.locale === 'string' && obj.locale.trim() ? obj.locale.trim() : 'vi_VN',
    robotsIndex: typeof obj.robotsIndex === 'boolean' ? obj.robotsIndex : true,
    robotsFollow: typeof obj.robotsFollow === 'boolean' ? obj.robotsFollow : true,
    robotsTxtExtra: typeof obj.robotsTxtExtra === 'string' ? obj.robotsTxtExtra : '',
    googleSiteVerification:
      typeof obj.googleSiteVerification === 'string' ? obj.googleSiteVerification.trim() : '',
    bingSiteVerification:
      typeof obj.bingSiteVerification === 'string' ? obj.bingSiteVerification.trim() : '',
    enableSitemap: typeof obj.enableSitemap === 'boolean' ? obj.enableSitemap : true,
    enableProductSchema: typeof obj.enableProductSchema === 'boolean' ? obj.enableProductSchema : true,
    enableOrganizationSchema:
      typeof obj.enableOrganizationSchema === 'boolean' ? obj.enableOrganizationSchema : true,
    organization: {
      name:
        typeof orgRaw.name === 'string' && orgRaw.name.trim()
          ? orgRaw.name.trim()
          : DEFAULT_SEO_CONFIG.organization.name,
      legalName:
        typeof orgRaw.legalName === 'string'
          ? orgRaw.legalName.trim()
          : DEFAULT_SEO_CONFIG.organization.legalName,
      logoUrl:
        typeof orgRaw.logoUrl === 'string' && orgRaw.logoUrl.trim()
          ? orgRaw.logoUrl.trim()
          : DEFAULT_SEO_CONFIG.organization.logoUrl,
      phone:
        typeof orgRaw.phone === 'string' ? orgRaw.phone.trim() : DEFAULT_SEO_CONFIG.organization.phone,
      email:
        typeof orgRaw.email === 'string' ? orgRaw.email.trim() : DEFAULT_SEO_CONFIG.organization.email,
      streetAddress:
        typeof orgRaw.streetAddress === 'string'
          ? orgRaw.streetAddress.trim()
          : DEFAULT_SEO_CONFIG.organization.streetAddress,
      city:
        typeof orgRaw.city === 'string' ? orgRaw.city.trim() : DEFAULT_SEO_CONFIG.organization.city,
      country:
        typeof orgRaw.country === 'string' && orgRaw.country.trim()
          ? orgRaw.country.trim()
          : 'VN',
      sameAs: Array.isArray(orgRaw.sameAs)
        ? orgRaw.sameAs.filter((u): u is string => typeof u === 'string' && u.trim().length > 0).slice(0, 10)
        : [],
    },
    pages,
    redirects,
  };
}

export async function getSeoConfig(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const doc = await StoreSetting.findOne({ key: 'seo_config' }).lean();
    const cfg = mergeStoredSeoConfig(doc?.seoConfig);
    res.status(200).json({
      data: {
        ...cfg,
        updatedAt: doc?.updatedAt instanceof Date ? doc.updatedAt.toISOString() : undefined,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function updateSeoConfig(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    assertNoDangerousKeys(req.body ?? {}, 6);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const fieldErrors: Record<string, string> = {};

    const siteName = typeof body.siteName === 'string' ? body.siteName.trim() : '';
    if (!siteName || siteName.length > 80) {
      fieldErrors.siteName = 'Tên website phải từ 1 đến 80 ký tự.';
    }

    const siteUrlRaw = typeof body.siteUrl === 'string' ? body.siteUrl.trim() : '';
    if (siteUrlRaw && !/^https?:\/\/.+/i.test(siteUrlRaw)) {
      fieldErrors.siteUrl = 'URL trang web phải bắt đầu bằng https:// hoặc http://.';
    }

    const defaultTitle = typeof body.defaultTitle === 'string' ? body.defaultTitle.trim() : '';
    if (!defaultTitle || defaultTitle.length > 120) {
      fieldErrors.defaultTitle = 'Tiêu đề SEO mặc định phải từ 1 đến 120 ký tự.';
    }

    const defaultDescription =
      typeof body.defaultDescription === 'string' ? body.defaultDescription.trim() : '';
    if (!defaultDescription || defaultDescription.length > 320) {
      fieldErrors.defaultDescription = 'Meta Description mặc định phải từ 1 đến 320 ký tự.';
    }

    const defaultOgImage =
      typeof body.defaultOgImage === 'string' ? body.defaultOgImage.trim() : '/axist-logo.png';
    if (defaultOgImage && !isValidUrlOrPath(defaultOgImage)) {
      fieldErrors.defaultOgImage = 'Ảnh Open Graph mặc định không hợp lệ.';
    }

    // Validate pages
    const pagesRaw = Array.isArray(body.pages) ? body.pages : [];
    const pagesMap = new Map<SeoPageMetaConfig['key'], SeoPageMetaConfig>();
    for (let i = 0; i < pagesRaw.length; i += 1) {
      const p = (pagesRaw[i] && typeof pagesRaw[i] === 'object' ? pagesRaw[i] : {}) as Record<
        string,
        unknown
      >;
      const key = p.key as SeoPageMetaConfig['key'];
      if (!ALLOWED_PAGE_KEYS.has(key)) continue;
      const def = DEFAULT_SEO_CONFIG.pages.find((d) => d.key === key)!;
      const metaTitle = typeof p.metaTitle === 'string' ? p.metaTitle.trim() : def.metaTitle;
      const metaDescription =
        typeof p.metaDescription === 'string' ? p.metaDescription.trim() : def.metaDescription;
      if (!metaTitle || metaTitle.length > 120) {
        fieldErrors[`pages.${key}.metaTitle`] = `Tiêu đề SEO trang "${def.label}" từ 1–120 ký tự.`;
      }
      if (!metaDescription || metaDescription.length > 320) {
        fieldErrors[`pages.${key}.metaDescription`] = `Mô tả SEO trang "${def.label}" từ 1–320 ký tự.`;
      }
      const ogImage = typeof p.ogImage === 'string' ? p.ogImage.trim() : '';
      if (ogImage && !isValidUrlOrPath(ogImage)) {
        fieldErrors[`pages.${key}.ogImage`] = `Ảnh OG trang "${def.label}" không hợp lệ.`;
      }
      pagesMap.set(key, {
        key,
        path: def.path,
        label: def.label,
        focusKeyword: typeof p.focusKeyword === 'string' ? p.focusKeyword.trim().slice(0, 100) : '',
        metaTitle: metaTitle.slice(0, 120),
        metaDescription: metaDescription.slice(0, 320),
        canonicalUrl:
          typeof p.canonicalUrl === 'string' && p.canonicalUrl.trim()
            ? p.canonicalUrl.trim().slice(0, 300)
            : undefined,
        ogTitle:
          typeof p.ogTitle === 'string' && p.ogTitle.trim() ? p.ogTitle.trim().slice(0, 120) : undefined,
        ogDescription:
          typeof p.ogDescription === 'string' && p.ogDescription.trim()
            ? p.ogDescription.trim().slice(0, 320)
            : undefined,
        ogImage: ogImage || undefined,
        noindex: Boolean(p.noindex),
        nofollow: Boolean(p.nofollow),
      });
    }

    // Validate redirects
    const redirectsRaw = Array.isArray(body.redirects) ? body.redirects : [];
    const redirects: SeoRedirectRule[] = [];
    for (let i = 0; i < Math.min(redirectsRaw.length, 100); i += 1) {
      const r = (redirectsRaw[i] && typeof redirectsRaw[i] === 'object'
        ? redirectsRaw[i]
        : {}) as Record<string, unknown>;
      const fromPath = typeof r.fromPath === 'string' ? r.fromPath.trim() : '';
      const toPath = typeof r.toPath === 'string' ? r.toPath.trim() : '';
      if (!fromPath || !fromPath.startsWith('/')) {
        fieldErrors[`redirects[${i}].fromPath`] = 'Đường dẫn nguồn phải bắt đầu bằng "/".';
        continue;
      }
      if (!toPath || !(toPath.startsWith('/') || /^https?:\/\//i.test(toPath))) {
        fieldErrors[`redirects[${i}].toPath`] = 'Đường dẫn đích phải bắt đầu bằng "/" hoặc "https://".';
        continue;
      }
      if (fromPath === toPath) {
        fieldErrors[`redirects[${i}].toPath`] = 'Đường dẫn đích không được trùng đường dẫn nguồn.';
        continue;
      }
      redirects.push({
        id:
          typeof r.id === 'string' && r.id.trim()
            ? r.id.trim().slice(0, 64)
            : `redir-${i + 1}-${Date.now()}`,
        fromPath: fromPath.slice(0, 200),
        toPath: toPath.slice(0, 300),
        statusCode: r.statusCode === 302 ? 302 : 301,
        enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
      });
    }

    if (Object.keys(fieldErrors).length > 0) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Cấu hình SEO không hợp lệ.', fieldErrors);
    }

    const merged = mergeStoredSeoConfig({
      ...body,
      siteName,
      defaultTitle,
      defaultDescription,
      defaultOgImage,
      pages: DEFAULT_SEO_CONFIG.pages.map((d) => pagesMap.get(d.key) ?? d),
      redirects,
    });

    const updated = await StoreSetting.findOneAndUpdate(
      { key: 'seo_config' },
      {
        $set: {
          key: 'seo_config',
          seoConfig: merged,
          updatedBy: req.user?._id,
        },
      },
      { upsert: true, returnDocument: 'after' },
    ).lean();

    await writeAuditLog({
      actorId: req.user?._id,
      action: 'storefront.seo.update',
      targetType: 'store_setting',
      targetId: 'seo_config',
      requestId: req.requestId,
      changedFields: {
        siteName: merged.siteName,
        siteUrl: merged.siteUrl,
        robotsIndex: merged.robotsIndex,
        enableSitemap: merged.enableSitemap,
        redirectCount: merged.redirects.length,
      },
    });

    res.status(200).json({
      data: {
        ...merged,
        updatedAt: updated?.updatedAt instanceof Date ? updated.updatedAt.toISOString() : undefined,
      },
    });
  } catch (err) {
    next(err);
  }
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function resolveAbsoluteUrl(siteUrl: string, pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const cleanBase = siteUrl.replace(/\/+$/, '');
  const cleanPath = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${cleanBase}${cleanPath}`;
}

export async function getSitemapXml(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const [settingDoc, categories, products] = await Promise.all([
      StoreSetting.findOne({ key: 'seo_config' }).lean(),
      Category.find({ active: true }).select('slug updatedAt').lean(),
      Product.find({ active: true })
        .select('_id slug name variants.images seo updatedAt')
        .sort({ updatedAt: -1 })
        .limit(1000)
        .lean(),
    ]);

    const cfg = mergeStoredSeoConfig(settingDoc?.seoConfig);
    if (!cfg.enableSitemap) {
      res.status(404).type('text/plain').send('Sitemap is disabled in SEO settings.');
      return;
    }

    const baseUrl = cfg.siteUrl.replace(/\/+$/, '');
    const nowIso = new Date().toISOString();
    const lines: string[] = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ];

    // 1. Static storefront pages
    for (const page of cfg.pages) {
      if (page.noindex) continue;
      const loc = resolveAbsoluteUrl(baseUrl, page.path);
      const priority = page.key === 'home' ? '1.0' : page.key === 'products' ? '0.9' : '0.6';
      const changefreq = page.key === 'home' || page.key === 'products' ? 'daily' : 'monthly';
      lines.push(
        `  <url>`,
        `    <loc>${escapeXml(loc)}</loc>`,
        `    <lastmod>${nowIso}</lastmod>`,
        `    <changefreq>${changefreq}</changefreq>`,
        `    <priority>${priority}</priority>`,
        `  </url>`,
      );
    }

    // 2. Category archive URLs
    for (const cat of categories) {
      if (!cat.slug) continue;
      const loc = `${baseUrl}/products?category=${encodeURIComponent(cat.slug)}`;
      const lastmod = cat.updatedAt instanceof Date ? cat.updatedAt.toISOString() : nowIso;
      lines.push(
        `  <url>`,
        `    <loc>${escapeXml(loc)}</loc>`,
        `    <lastmod>${lastmod}</lastmod>`,
        `    <changefreq>weekly</changefreq>`,
        `    <priority>0.8</priority>`,
        `  </url>`,
      );
    }

    // 3. Product detail URLs
    for (const prod of products) {
      if (prod.seo?.noindex) continue;
      const loc = `${baseUrl}/products/${encodeURIComponent(String(prod._id))}`;
      const lastmod = prod.updatedAt instanceof Date ? prod.updatedAt.toISOString() : nowIso;
      const firstImg =
        prod.seo?.ogImage ||
        (Array.isArray(prod.variants)
          ? prod.variants.find((v) => Array.isArray(v.images) && v.images[0])?.images?.[0]
          : undefined);

      lines.push(
        `  <url>`,
        `    <loc>${escapeXml(loc)}</loc>`,
        `    <lastmod>${lastmod}</lastmod>`,
        `    <changefreq>weekly</changefreq>`,
        `    <priority>0.8</priority>`,
      );
      if (firstImg && !firstImg.startsWith('data:')) {
        lines.push(
          `    <image:image>`,
          `      <image:loc>${escapeXml(resolveAbsoluteUrl(baseUrl, firstImg))}</image:loc>`,
          `      <image:title>${escapeXml(prod.name)}</image:title>`,
          `    </image:image>`,
        );
      }
      lines.push(`  </url>`);
    }

    lines.push('</urlset>');

    res
      .status(200)
      .set('Content-Type', 'application/xml; charset=utf-8')
      .set('Cache-Control', 'public, max-age=300')
      .send(lines.join('\n'));
  } catch (err) {
    next(err);
  }
}

export async function getRobotsTxt(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const doc = await StoreSetting.findOne({ key: 'seo_config' }).lean();
    const cfg = mergeStoredSeoConfig(doc?.seoConfig);
    const baseUrl = cfg.siteUrl.replace(/\/+$/, '');

    const lines: string[] = ['User-agent: *'];
    if (!cfg.robotsIndex) {
      lines.push('Disallow: /');
    } else {
      lines.push('Allow: /');
      lines.push('Disallow: /dashboard');
      lines.push('Disallow: /api');
      lines.push('Disallow: /account');
      lines.push('Disallow: /cart');
      lines.push('Disallow: /checkout');
      lines.push('Disallow: /login');
      lines.push('Disallow: /signup');
    }

    if (cfg.robotsTxtExtra && cfg.robotsTxtExtra.trim()) {
      lines.push('', '# Custom rules', cfg.robotsTxtExtra.trim());
    }

    if (cfg.enableSitemap) {
      lines.push('', `Sitemap: ${baseUrl}/sitemap.xml`);
    }

    res
      .status(200)
      .set('Content-Type', 'text/plain; charset=utf-8')
      .set('Cache-Control', 'public, max-age=300')
      .send(lines.join('\n'));
  } catch (err) {
    next(err);
  }
}

function normalizeTextForMatch(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

export async function getSeoAudit(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const [settingDoc, products, categories] = await Promise.all([
      StoreSetting.findOne({ key: 'seo_config' }).lean(),
      Product.find({ active: true })
        .select('_id name slug brand tagline description minPrice variants.images seo')
        .sort({ createdAt: -1 })
        .lean(),
      Category.find({ active: true }).select('_id name slug').lean(),
    ]);

    const cfg = mergeStoredSeoConfig(settingDoc?.seoConfig);

    const globalChecks: Array<{
      id: string;
      status: 'pass' | 'warn' | 'fail';
      label: string;
      detail: string;
    }> = [
      {
        id: 'robots-index',
        status: cfg.robotsIndex ? 'pass' : 'fail',
        label: 'Cho phép Google lập chỉ mục toàn trang',
        detail: cfg.robotsIndex
          ? 'Thẻ robots toàn trang đang bật index, follow.'
          : 'Website đang bị chặn lập chỉ mục (noindex). Hãy bật lại trong Cài đặt Chung.',
      },
      {
        id: 'sitemap-enabled',
        status: cfg.enableSitemap ? 'pass' : 'warn',
        label: 'XML Sitemap tự động',
        detail: cfg.enableSitemap
          ? `Đang xuất sitemap động với ${cfg.pages.filter((p) => !p.noindex).length + categories.length + products.filter((p) => !p.seo?.noindex).length} URL.`
          : 'XML Sitemap đang bị tắt.',
      },
      {
        id: 'schema-jsonld',
        status: cfg.enableProductSchema && cfg.enableOrganizationSchema ? 'pass' : 'warn',
        label: 'Dữ liệu có cấu trúc (Schema.org JSON-LD)',
        detail:
          cfg.enableProductSchema && cfg.enableOrganizationSchema
            ? 'Đã kích hoạt đủ Organization, WebSite SearchAction, Product Offer và BreadcrumbList.'
            : 'Nên bật cả Product Schema và Organization Schema để hiển thị Rich Snippets trên Google.',
      },
      {
        id: 'default-og-image',
        status: cfg.defaultOgImage ? 'pass' : 'warn',
        label: 'Ảnh chia sẻ Open Graph mặc định',
        detail: cfg.defaultOgImage
          ? `Đã thiết lập ảnh mặc định (${cfg.defaultOgImage.slice(0, 60)}).`
          : 'Chưa có ảnh chia sẻ mặc định cho Facebook/Zalo/Twitter.',
      },
      {
        id: 'search-console',
        status: cfg.googleSiteVerification ? 'pass' : 'warn',
        label: 'Mã xác minh Google Search Console',
        detail: cfg.googleSiteVerification
          ? 'Đã gắn thẻ meta google-site-verification.'
          : 'Chưa điền mã xác minh Google Search Console (khuyến nghị bổ sung khi đưa lên domain thật).',
      },
    ];

    let missingMetaDesc = 0;
    let missingKeyword = 0;
    let missingImage = 0;
    let goodCount = 0;
    let okCount = 0;
    let poorCount = 0;
    let scoreSum = 0;

    const productAudits = products.map((p) => {
      const seoTitle = p.seo?.metaTitle?.trim() || `${p.name} — ${cfg.siteName}`;
      const seoDesc = p.seo?.metaDescription?.trim() || p.tagline?.trim() || p.description?.trim() || '';
      const focusKw = p.seo?.focusKeyword?.trim() || '';
      const firstImg =
        p.seo?.ogImage ||
        (Array.isArray(p.variants)
          ? p.variants.find((v) => Array.isArray(v.images) && v.images[0])?.images?.[0]
          : undefined);

      let score = 0;
      const issues: string[] = [];

      // 1. Title length (20 pts)
      if (seoTitle.length >= 30 && seoTitle.length <= 65) {
        score += 20;
      } else if (seoTitle.length > 0) {
        score += 10;
        issues.push(
          seoTitle.length < 30
            ? `Tiêu đề SEO hơi ngắn (${seoTitle.length} ký tự, nên 35–60).`
            : `Tiêu đề SEO hơi dài (${seoTitle.length} ký tự, nên ≤60).`,
        );
      } else {
        issues.push('Thiếu tiêu đề SEO.');
      }

      // 2. Meta description (20 pts)
      if (seoDesc.length >= 110 && seoDesc.length <= 165) {
        score += 20;
      } else if (seoDesc.length >= 50) {
        score += 12;
        issues.push(
          seoDesc.length < 110
            ? `Meta Description hơi ngắn (${seoDesc.length} ký tự, nên 120–160).`
            : `Meta Description hơi dài (${seoDesc.length} ký tự, nên ≤160).`,
        );
      } else {
        missingMetaDesc += 1;
        issues.push('Thiếu hoặc quá ngắn Meta Description.');
      }

      // 3. Focus keyword presence (35 pts)
      if (!focusKw) {
        missingKeyword += 1;
        issues.push('Chưa đặt Từ khóa trọng tâm (Focus Keyword).');
      } else {
        score += 10;
        const kwNorm = normalizeTextForMatch(focusKw);
        if (normalizeTextForMatch(seoTitle).includes(kwNorm)) {
          score += 10;
        } else {
          issues.push('Từ khóa trọng tâm chưa xuất hiện trong Tiêu đề SEO.');
        }
        if (normalizeTextForMatch(seoDesc).includes(kwNorm)) {
          score += 10;
        } else {
          issues.push('Từ khóa trọng tâm chưa xuất hiện trong Meta Description.');
        }
        if (normalizeTextForMatch(p.slug).includes(kwNorm.replace(/\s+/g, '-'))) {
          score += 5;
        }
      }

      // 4. Image (15 pts)
      if (firstImg) {
        score += 15;
      } else {
        missingImage += 1;
        issues.push('Chưa có ảnh sản phẩm / Open Graph.');
      }

      // 5. Indexable (10 pts)
      if (!p.seo?.noindex) {
        score += 10;
      } else {
        issues.push('Đang gắn thẻ noindex (ẩn khỏi Google).');
      }

      const status: 'good' | 'ok' | 'poor' = score >= 80 ? 'good' : score >= 55 ? 'ok' : 'poor';
      if (status === 'good') goodCount += 1;
      else if (status === 'ok') okCount += 1;
      else poorCount += 1;
      scoreSum += score;

      return {
        _id: String(p._id),
        name: p.name,
        slug: p.slug,
        brand: p.brand,
        minPrice: fromDecimal128(p.minPrice),
        score,
        status,
        hasCustomSeo: Boolean(p.seo?.metaTitle || p.seo?.metaDescription || p.seo?.focusKeyword),
        focusKeyword: focusKw,
        metaTitle: p.seo?.metaTitle ?? '',
        metaDescription: p.seo?.metaDescription ?? '',
        noindex: Boolean(p.seo?.noindex),
        issues,
      };
    });

    const avgProductScore = products.length > 0 ? Math.round(scoreSum / products.length) : 100;
    const globalPassRatio =
      globalChecks.filter((c) => c.status === 'pass').length / globalChecks.length;
    const overallScore = Math.round(avgProductScore * 0.65 + globalPassRatio * 100 * 0.35);

    res.status(200).json({
      data: {
        overallScore,
        summary: {
          totalProducts: products.length,
          goodProducts: goodCount,
          okProducts: okCount,
          poorProducts: poorCount,
          missingMetaDesc,
          missingKeyword,
          missingImage,
          indexedUrls:
            cfg.pages.filter((p) => !p.noindex).length +
            categories.length +
            products.filter((p) => !p.seo?.noindex).length,
        },
        globalChecks,
        productAudits,
      },
    });
  } catch (err) {
    next(err);
  }
}
