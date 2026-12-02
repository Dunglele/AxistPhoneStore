import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import type {
  ProductDTO,
  SeoConfigDTO,
  SeoPageMetaDTO,
} from '../../contracts/types';

export const DEFAULT_SEO_CONFIG: SeoConfigDTO = {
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

interface SeoContextValue {
  config: SeoConfigDTO;
  loaded: boolean;
  refreshSeoConfig: () => Promise<void>;
  setSeoConfigLocal: (next: SeoConfigDTO) => void;
}

const SeoContext = createContext<SeoContextValue>({
  config: DEFAULT_SEO_CONFIG,
  loaded: false,
  refreshSeoConfig: async () => {},
  setSeoConfigLocal: () => {},
});

function upsertMeta(attr: 'name' | 'property', key: string, content: string | undefined) {
  if (typeof document === 'undefined') return;
  const selector = `meta[${attr}="${key}"]`;
  const existing = document.head.querySelector<HTMLMetaElement>(selector);
  if (!content || !content.trim()) {
    if (existing) existing.remove();
    return;
  }
  if (existing) {
    existing.setAttribute('content', content.trim());
  } else {
    const el = document.createElement('meta');
    el.setAttribute(attr, key);
    el.setAttribute('content', content.trim());
    document.head.appendChild(el);
  }
}

function upsertCanonical(href: string | undefined) {
  if (typeof document === 'undefined') return;
  const existing = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!href || !href.trim()) {
    if (existing) existing.remove();
    return;
  }
  if (existing) {
    existing.setAttribute('href', href.trim());
  } else {
    const el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    el.setAttribute('href', href.trim());
    document.head.appendChild(el);
  }
}

function upsertJsonLd(schemas: Array<Record<string, unknown>>) {
  if (typeof document === 'undefined') return;
  document.head
    .querySelectorAll('script[type="application/ld+json"][data-axist-seo="true"]')
    .forEach((node) => node.remove());

  for (const schema of schemas) {
    const script = document.createElement('script');
    script.type = 'application/ld+json';
    script.setAttribute('data-axist-seo', 'true');
    script.textContent = JSON.stringify(schema);
    document.head.appendChild(script);
  }
}

export function resolveAbsoluteUrl(siteUrl: string, pathOrUrl?: string): string {
  const base = (siteUrl || (typeof window !== 'undefined' ? window.location.origin : '')).replace(
    /\/+$/,
    '',
  );
  if (!pathOrUrl) return base;
  if (/^https?:\/\//i.test(pathOrUrl) || pathOrUrl.startsWith('data:')) return pathOrUrl;
  const cleanPath = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${base}${cleanPath}`;
}

export function buildOrganizationJsonLd(cfg: SeoConfigDTO): Record<string, unknown> {
  const baseUrl = cfg.siteUrl.replace(/\/+$/, '');
  const org = cfg.organization;
  return {
    '@context': 'https://schema.org',
    '@type': 'MobilePhoneStore',
    name: org.name || cfg.siteName,
    legalName: org.legalName || org.name || cfg.siteName,
    url: baseUrl,
    logo: resolveAbsoluteUrl(baseUrl, org.logoUrl || cfg.defaultOgImage),
    image: resolveAbsoluteUrl(baseUrl, cfg.defaultOgImage),
    telephone: org.phone || undefined,
    email: org.email || undefined,
    address:
      org.streetAddress || org.city
        ? {
            '@type': 'PostalAddress',
            streetAddress: org.streetAddress || undefined,
            addressLocality: org.city || undefined,
            addressCountry: org.country || 'VN',
          }
        : undefined,
    sameAs: org.sameAs?.length ? org.sameAs : undefined,
  };
}

export function buildWebSiteJsonLd(cfg: SeoConfigDTO): Record<string, unknown> {
  const baseUrl = cfg.siteUrl.replace(/\/+$/, '');
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: cfg.siteName,
    url: baseUrl,
    inLanguage: 'vi-VN',
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${baseUrl}/products?q={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  };
}

export function buildBreadcrumbJsonLd(
  cfg: SeoConfigDTO,
  items: Array<{ name: string; path: string }>,
): Record<string, unknown> {
  const baseUrl = cfg.siteUrl.replace(/\/+$/, '');
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: it.name,
      item: resolveAbsoluteUrl(baseUrl, it.path),
    })),
  };
}

export function buildProductJsonLd(
  cfg: SeoConfigDTO,
  product: ProductDTO,
  activePrice?: string,
  inStock = true,
): Record<string, unknown> {
  const baseUrl = cfg.siteUrl.replace(/\/+$/, '');
  const images = Array.from(
    new Set(
      [
        product.seo?.ogImage,
        ...product.variants.flatMap((v) => v.images ?? []),
      ].filter((u): u is string => Boolean(u && !u.startsWith('data:'))),
    ),
  ).map((img) => resolveAbsoluteUrl(baseUrl, img));

  const prices = product.variants
    .filter((v) => v.active !== false)
    .map((v) => Number(v.price))
    .filter((n) => Number.isFinite(n) && n > 0);
  const lowPrice = prices.length > 0 ? Math.min(...prices) : Number(activePrice || product.minPrice || 0);
  const highPrice = prices.length > 0 ? Math.max(...prices) : lowPrice;

  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description:
      product.seo?.metaDescription ||
      product.description ||
      product.tagline ||
      `${product.name} chính hãng tại ${cfg.siteName}`,
    image: images.length > 0 ? images : [resolveAbsoluteUrl(baseUrl, cfg.defaultOgImage)],
    sku: product.variants[0]?.sku,
    brand: {
      '@type': 'Brand',
      name: product.brand,
    },
    category: product.categoryName || undefined,
    offers:
      prices.length > 1
        ? {
            '@type': 'AggregateOffer',
            url: resolveAbsoluteUrl(baseUrl, `/products/${product._id}`),
            priceCurrency: 'VND',
            lowPrice,
            highPrice,
            offerCount: prices.length,
            availability: inStock
              ? 'https://schema.org/InStock'
              : 'https://schema.org/OutOfStock',
          }
        : {
            '@type': 'Offer',
            url: resolveAbsoluteUrl(baseUrl, `/products/${product._id}`),
            priceCurrency: 'VND',
            price: lowPrice,
            availability: inStock
              ? 'https://schema.org/InStock'
              : 'https://schema.org/OutOfStock',
            itemCondition: product.variants.some((v) => v.conditionGrade?.startsWith('used'))
              ? 'https://schema.org/UsedCondition'
              : 'https://schema.org/NewCondition',
          },
  };
}

export function SeoProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<SeoConfigDTO>(DEFAULT_SEO_CONFIG);
  const [loaded, setLoaded] = useState(false);

  const refreshSeoConfig = useCallback(async () => {
    try {
      const { data } = await api.get('/seo/config');
      if (data?.data) {
        setConfig(data.data as SeoConfigDTO);
      }
    } catch {
      // keep default SEO config gracefully
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refreshSeoConfig();
  }, [refreshSeoConfig]);

  // Apply global site verification tags whenever config updates
  useEffect(() => {
    upsertMeta('name', 'google-site-verification', config.googleSiteVerification);
    upsertMeta('name', 'msvalidate.01', config.bingSiteVerification);
  }, [config.googleSiteVerification, config.bingSiteVerification]);

  const value = useMemo(
    () => ({
      config,
      loaded,
      refreshSeoConfig,
      setSeoConfigLocal: setConfig,
    }),
    [config, loaded, refreshSeoConfig],
  );

  return <SeoContext.Provider value={value}>{children}</SeoContext.Provider>;
}

export function SeoRedirectHandler() {
  const { config } = useContext(SeoContext);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (!config.redirects || config.redirects.length === 0) return;
    const hit = config.redirects.find(
      (r) => r.enabled && r.fromPath === location.pathname && r.toPath !== location.pathname,
    );
    if (!hit) return;
    if (/^https?:\/\//i.test(hit.toPath)) {
      window.location.replace(hit.toPath);
    } else {
      navigate(hit.toPath, { replace: true });
    }
  }, [config.redirects, location.pathname, navigate]);

  return null;
}

export function useSeoConfig() {
  return useContext(SeoContext);
}

export interface UseSeoParams {
  pageKey?: SeoPageMetaDTO['key'];
  title?: string;
  description?: string;
  keywords?: string;
  canonicalPath?: string;
  ogType?: 'website' | 'product' | 'article';
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  noindex?: boolean;
  nofollow?: boolean;
  jsonLd?: Array<Record<string, unknown>>;
}

export function useSeo(params: UseSeoParams) {
  const { config } = useContext(SeoContext);
  const location = useLocation();

  const pageOverride = params.pageKey
    ? config.pages.find((p) => p.key === params.pageKey)
    : undefined;

  const resolvedTitle =
    params.title ||
    pageOverride?.metaTitle ||
    config.defaultTitle;

  const resolvedDescription =
    params.description ||
    pageOverride?.metaDescription ||
    config.defaultDescription;

  const resolvedKeywords = [
    pageOverride?.focusKeyword,
    params.keywords,
    config.defaultKeywords,
  ]
    .filter(Boolean)
    .join(', ');

  const resolvedCanonical =
    pageOverride?.canonicalUrl ||
    resolveAbsoluteUrl(config.siteUrl, params.canonicalPath ?? location.pathname);

  const resolvedOgTitle = params.ogTitle || pageOverride?.ogTitle || resolvedTitle;
  const resolvedOgDesc = params.ogDescription || pageOverride?.ogDescription || resolvedDescription;
  const resolvedOgImage = resolveAbsoluteUrl(
    config.siteUrl,
    params.ogImage || pageOverride?.ogImage || config.defaultOgImage,
  );

  const shouldNoIndex = Boolean(params.noindex || pageOverride?.noindex || !config.robotsIndex);
  const shouldNoFollow = Boolean(params.nofollow || pageOverride?.nofollow || !config.robotsFollow);
  const robotsValue = `${shouldNoIndex ? 'noindex' : 'index'}, ${shouldNoFollow ? 'nofollow' : 'follow'}`;

  const jsonLdSerialized = JSON.stringify(params.jsonLd ?? []);

  useEffect(() => {
    document.title = resolvedTitle;
    upsertMeta('name', 'description', resolvedDescription);
    upsertMeta('name', 'keywords', resolvedKeywords);
    upsertMeta('name', 'robots', robotsValue);
    upsertCanonical(shouldNoIndex ? undefined : resolvedCanonical);

    // Open Graph
    upsertMeta('property', 'og:type', params.ogType ?? 'website');
    upsertMeta('property', 'og:site_name', config.siteName);
    upsertMeta('property', 'og:locale', config.locale || 'vi_VN');
    upsertMeta('property', 'og:title', resolvedOgTitle);
    upsertMeta('property', 'og:description', resolvedOgDesc);
    upsertMeta('property', 'og:url', resolvedCanonical);
    upsertMeta('property', 'og:image', resolvedOgImage);

    // Twitter Card
    upsertMeta('name', 'twitter:card', config.twitterCard || 'summary_large_image');
    upsertMeta('name', 'twitter:site', config.twitterHandle);
    upsertMeta('name', 'twitter:title', resolvedOgTitle);
    upsertMeta('name', 'twitter:description', resolvedOgDesc);
    upsertMeta('name', 'twitter:image', resolvedOgImage);

    // Structured Data (JSON-LD)
    const parsedSchemas = JSON.parse(jsonLdSerialized) as Array<Record<string, unknown>>;
    upsertJsonLd(parsedSchemas);
  }, [
    resolvedTitle,
    resolvedDescription,
    resolvedKeywords,
    robotsValue,
    shouldNoIndex,
    resolvedCanonical,
    params.ogType,
    config.siteName,
    config.locale,
    config.twitterCard,
    config.twitterHandle,
    resolvedOgTitle,
    resolvedOgDesc,
    resolvedOgImage,
    jsonLdSerialized,
  ]);
}
