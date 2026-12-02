import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  Headphones,
  Pause,
  Play,
  Shuffle,
} from 'lucide-react';
import { api, errorMessage } from '../../api/client';
import type {
  CategoryDTO,
  HeroCarouselConfigDTO,
  ProductDTO,
  StorefrontShelfDTO,
} from '../../contracts/types';
import { MOCK_CATEGORIES, MOCK_PRODUCTS } from '../../mocks/fixtures';
import { CategoryNav } from '../../components/store/CategoryNav';
import { DynamicShelfSection } from '../../components/store/DynamicShelfSection';
import { DEFAULT_STOREFRONT_SHELVES_LIST } from '../../components/store/storefrontShelvesDefaults';
import { ErrorState, PageSkeleton } from '../../components/store/FeedbackStates';
import {
  buildOrganizationJsonLd,
  buildWebSiteJsonLd,
  useSeo,
  useSeoConfig,
} from '../../features/seo/SeoContext';

const ENV_USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';

const FALLBACK_HERO_IMAGES = [
  'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=1800&q=80',
  'https://images.unsplash.com/photo-1556656793-08538906a9f8?auto=format&fit=crop&w=1800&q=80',
  'https://images.unsplash.com/photo-1519389950473-47ba0277781c?auto=format&fit=crop&w=1800&q=80',
  'https://images.unsplash.com/photo-1491933382434-500287f9b54b?auto=format&fit=crop&w=1800&q=80',
];

function buildRandomHeroSlides(seedBase: number): string[] {
  return [0, 1, 2, 3].map(
    (idx) => `https://picsum.photos/seed/axist-hero-${seedBase + idx}/1600/720`,
  );
}

const DEFAULT_HERO_CONFIG: HeroCarouselConfigDTO = {
  mode: 'random',
  images: [],
  imageOpacity: 0.34,
  scrimOpacity: 0.72,
  autoplayMs: 5500,
  heroTitle: 'Cửa Hàng',
  heroSubtitle: 'Cách tốt nhất để chọn mua smartphone chính hãng, minh bạch từng IMEI.',
};

export function Home() {
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [heroConfig, setHeroConfig] = useState<HeroCarouselConfigDTO>(DEFAULT_HERO_CONFIG);
  const [shelves, setShelves] = useState<StorefrontShelfDTO[]>(DEFAULT_STOREFRONT_SHELVES_LIST);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [demoMode, setDemoMode] = useState(ENV_USE_MOCK);
  const [attempt, setAttempt] = useState(0);

  // Hero ambient background carousel state (supports admin custom slides + opacity or random Picsum seeds)
  const [heroSeed, setHeroSeed] = useState<number>(() => Math.floor(Math.random() * 9000) + 100);
  const [heroIndex, setHeroIndex] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [heroFallbacks, setHeroFallbacks] = useState<Record<number, boolean>>({});

  const isCustomHero = heroConfig.mode === 'custom' && heroConfig.images.length > 0;

  const heroSlides = useMemo(
    () => (isCustomHero ? heroConfig.images : buildRandomHeroSlides(heroSeed)),
    [isCustomHero, heroConfig.images, heroSeed],
  );

  useEffect(() => {
    setHeroIndex((prev) => (prev >= heroSlides.length ? 0 : prev));
  }, [heroSlides.length]);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced || heroPaused || heroSlides.length <= 1) return;
    const timer = window.setInterval(() => {
      setHeroIndex((prev) => (prev + 1) % heroSlides.length);
    }, heroConfig.autoplayMs || 5500);
    return () => window.clearInterval(timer);
  }, [heroPaused, heroSlides.length, heroConfig.autoplayMs]);

  const loadData = useCallback(async (signal?: AbortSignal) => {
    if (demoMode) {
      setCategories(MOCK_CATEGORIES);
      setProducts(MOCK_PRODUCTS);
      setError('');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const [catRes, prodRes, heroRes, shelvesRes] = await Promise.all([
        api.get('/categories', { signal }),
        api.get('/products', { params: { limit: 48 }, signal }),
        api.get('/storefront/hero', { signal }).catch(() => null),
        api.get('/storefront/shelves', { signal }).catch(() => null),
      ]);
      const catList: CategoryDTO[] = Array.isArray(catRes.data)
        ? catRes.data
        : (catRes.data?.data ?? []);
      const prodList: ProductDTO[] = Array.isArray(prodRes.data)
        ? prodRes.data
        : (prodRes.data?.data ?? []);
      setCategories(catList);
      setProducts(prodList);
      if (Array.isArray(shelvesRes?.data?.data?.shelves) && shelvesRes.data.data.shelves.length > 0) {
        setShelves(shelvesRes.data.data.shelves);
      } else {
        setShelves(DEFAULT_STOREFRONT_SHELVES_LIST);
      }
      if (heroRes?.data?.data) {
        setHeroConfig({
          mode: heroRes.data.data.mode === 'custom' ? 'custom' : 'random',
          images: Array.isArray(heroRes.data.data.images) ? heroRes.data.data.images : [],
          imageOpacity:
            typeof heroRes.data.data.imageOpacity === 'number'
              ? heroRes.data.data.imageOpacity
              : DEFAULT_HERO_CONFIG.imageOpacity,
          scrimOpacity:
            typeof heroRes.data.data.scrimOpacity === 'number'
              ? heroRes.data.data.scrimOpacity
              : DEFAULT_HERO_CONFIG.scrimOpacity,
          autoplayMs:
            typeof heroRes.data.data.autoplayMs === 'number'
              ? heroRes.data.data.autoplayMs
              : DEFAULT_HERO_CONFIG.autoplayMs,
          heroTitle:
            typeof heroRes.data.data.heroTitle === 'string' && heroRes.data.data.heroTitle.trim()
              ? heroRes.data.data.heroTitle
              : DEFAULT_HERO_CONFIG.heroTitle,
          heroSubtitle:
            typeof heroRes.data.data.heroSubtitle === 'string' && heroRes.data.data.heroSubtitle.trim()
              ? heroRes.data.data.heroSubtitle
              : DEFAULT_HERO_CONFIG.heroSubtitle,
        });
      }
    } catch (err) {
      if (signal?.aborted) return;
      setError(errorMessage(err));
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, [demoMode]);

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, [loadData, attempt]);

  const visibleShelves = useMemo(() => shelves.filter((s) => s.enabled), [shelves]);
  const { config: seoConfig } = useSeoConfig();
  const homeJsonLd = useMemo(() => {
    const schemas: Array<Record<string, unknown>> = [];
    if (seoConfig.enableOrganizationSchema) {
      schemas.push(buildOrganizationJsonLd(seoConfig));
      schemas.push(buildWebSiteJsonLd(seoConfig));
    }
    return schemas;
  }, [seoConfig]);

  useSeo({
    pageKey: 'home',
    canonicalPath: '/',
    ogType: 'website',
    jsonLd: homeJsonLd,
  });

  if (loading) {
    return <PageSkeleton variant="home" />;
  }

  if (error) {
    return (
      <div className="sk-gutter-box py-16">
        <ErrorState
          title="Không thể kết nối dữ liệu Cửa Hàng"
          message={error}
          onRetry={() => setAttempt((prev) => prev + 1)}
          secondaryAction={
            <button
              type="button"
              onClick={() => setDemoMode(true)}
              className="sk-btn sk-btn-secondary-neutral"
            >
              Xem dữ liệu mẫu (Demo)
            </button>
          }
        />
      </div>
    );
  }

  return (
    <div className="pb-6">
      {demoMode && !ENV_USE_MOCK && (
        <div className="bg-[#e8f2fc] border-b border-[#0071e3]/20 py-2 px-4">
          <div className="mx-auto flex max-w-[980px] flex-wrap items-center justify-between gap-2 text-xs text-[#0066cc]">
            <span>
              Đang hiển thị <strong>dữ liệu mẫu (Demo)</strong> vì máy chủ API chưa khả dụng.
            </span>
            <button
              type="button"
              onClick={() => {
                setDemoMode(false);
                setAttempt((prev) => prev + 1);
              }}
              className="font-semibold underline bg-transparent border-0 text-[#0066cc] cursor-pointer"
            >
              Kết nối lại API thật
            </button>
          </div>
        </div>
      )}

      {/* Store Hero with Ambient Background Carousel underneath */}
      <div
        className="sk-store-hero-wrap"
        style={
          {
            '--hero-image-opacity': String(heroConfig.imageOpacity),
            '--hero-scrim-edge': String(
              Math.min(0.98, Math.round(heroConfig.scrimOpacity * 1.16 * 100) / 100),
            ),
            '--hero-scrim-center': String(
              Math.round(heroConfig.scrimOpacity * 0.78 * 100) / 100,
            ),
            '--hero-scrim-top': String(
              Math.round(heroConfig.scrimOpacity * 0.62 * 100) / 100,
            ),
            '--hero-scrim-mid': String(heroConfig.scrimOpacity),
          } as CSSProperties
        }
      >
        <div className="sk-hero-carousel-bg" aria-hidden="true">
          {heroSlides.map((url, idx) => {
            const src = heroFallbacks[idx]
              ? FALLBACK_HERO_IMAGES[idx % FALLBACK_HERO_IMAGES.length]
              : url;
            return (
              <img
                key={`${isCustomHero ? 'custom' : heroSeed}-${idx}-${url.slice(0, 24)}`}
                src={src}
                alt=""
                className={`sk-hero-carousel-slide ${idx === heroIndex ? 'is-active' : ''}`}
                onError={() =>
                  setHeroFallbacks((prev) => ({
                    ...prev,
                    [idx]: true,
                  }))
                }
              />
            );
          })}
        </div>
        <div className="sk-hero-carousel-scrim" aria-hidden="true" />

        <section className="sk-store-hero" aria-labelledby="store-hero-heading">
          <div>
            <h1 id="store-hero-heading" className="sk-hero-title">
              {heroConfig.heroTitle || DEFAULT_HERO_CONFIG.heroTitle}
            </h1>
          </div>
          <div className="sk-store-hero-right">
            <p className="sk-hero-sub">
              {heroConfig.heroSubtitle || DEFAULT_HERO_CONFIG.heroSubtitle}
            </p>
            <div className="mt-4 flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-full bg-white text-[#1d1d1f] shadow-xs">
                <Headphones className="size-4" aria-hidden="true" />
              </span>
              <div className="text-start">
                <p className="sk-caption font-semibold text-[#1d1d1f]">Cần trợ giúp chọn máy?</p>
                <Link
                  to="/contact"
                  className="sk-caption inline-flex items-center gap-0.5 text-[#0066cc] no-underline hover:underline"
                >
                  Kết nối với Chuyên Gia
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Subtle Hero Carousel Controls */}
        <div className="sk-store-hero-controls" aria-label="Điều khiển ảnh nền Hero">
          <div className="flex items-center gap-1.5 mr-1" role="tablist" aria-label="Chọn ảnh nền">
            {heroSlides.map((_, idx) => (
              <button
                key={idx}
                type="button"
                role="tab"
                aria-selected={idx === heroIndex}
                aria-label={`Ảnh nền ${idx + 1}`}
                onClick={() => setHeroIndex(idx)}
                className={`sk-hero-dot ${idx === heroIndex ? 'is-active' : ''}`}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={() => setHeroPaused((p) => !p)}
            className="sk-hero-ctrl-btn"
            aria-label={heroPaused ? 'Tiếp tục chuyển ảnh nền' : 'Tạm dừng chuyển ảnh nền'}
          >
            {heroPaused ? (
              <Play className="size-3" aria-hidden="true" />
            ) : (
              <Pause className="size-3" aria-hidden="true" />
            )}
          </button>
          {!isCustomHero && (
            <button
              type="button"
              onClick={() => {
                setHeroFallbacks({});
                setHeroSeed((s) => s + Math.floor(Math.random() * 500) + 7);
                setHeroIndex(0);
              }}
              className="sk-hero-ctrl-btn"
              title="Đổi bộ ảnh nền ngẫu nhiên mới"
            >
              <Shuffle className="size-3" aria-hidden="true" />
              <span>Đổi ảnh</span>
            </button>
          )}
        </div>
      </div>

      {/* #shelf-1 Category Navigation */}
      <CategoryNav categories={categories} />

      {/* Dynamic Admin-Configurable sk-shelf Sections */}
      {visibleShelves.map((shelf) => (
        <DynamicShelfSection
          key={shelf.id}
          shelf={shelf}
          products={products}
          categories={categories}
        />
      ))}

      {/* Quick Links Pill Bar */}
      <section className="sk-quicklinks" aria-labelledby="quicklinks-title">
        <h2 id="quicklinks-title" className="sk-shelf-header text-[#1d1d1f] m-0">
          Liên Kết Nhanh
        </h2>
        <nav aria-label="Liên kết nhanh" className="sk-quicklinks-list">
          <Link to="/account/orders" className="sk-btn sk-btn-secondary-neutral">
            Tra cứu đơn hàng
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Link>
          <Link to="/account?tab=saved" className="sk-btn sk-btn-secondary-neutral">
            Mục đã lưu
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Link>
          <Link to="/account?tab=warranties" className="sk-btn sk-btn-secondary-neutral">
            Tra cứu bảo hành IMEI
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Link>
          <Link to="/products" className="sk-btn sk-btn-secondary-neutral">
            Tất cả sản phẩm
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Link>
          <Link to="/products?category=smartphone-thu-cu" className="sk-btn sk-btn-secondary-neutral">
            Máy thu cũ kiểm định
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Link>
          <Link to="/cart" className="sk-btn sk-btn-secondary-neutral">
            Giỏ hàng
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Link>
        </nav>
      </section>
    </div>
  );
}
