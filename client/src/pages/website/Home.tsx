import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  Headphones,
  Pause,
  Play,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Shuffle,
  Truck,
  CheckCircle2,
} from 'lucide-react';
import { api, errorMessage } from '../../api/client';
import type { CategoryDTO, HeroCarouselConfigDTO, ProductDTO } from '../../contracts/types';
import { formatVnd } from '../../contracts/format';
import { MOCK_CATEGORIES, MOCK_PRODUCTS } from '../../mocks/fixtures';
import { CategoryNav } from '../../components/store/CategoryNav';
import { ShelfHeader } from '../../components/store/ShelfHeader';
import { HorizontalShelf } from '../../components/store/HorizontalShelf';
import { EditorialCard } from '../../components/store/EditorialCard';
import { ProductCard } from '../../components/store/ProductCard';
import { EmptyState, ErrorState, PageSkeleton } from '../../components/store/FeedbackStates';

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
      const [catRes, prodRes, heroRes] = await Promise.all([
        api.get('/categories', { signal }),
        api.get('/products', { params: { limit: 24 }, signal }),
        api.get('/storefront/hero', { signal }).catch(() => null),
      ]);
      const catList: CategoryDTO[] = Array.isArray(catRes.data)
        ? catRes.data
        : (catRes.data?.data ?? []);
      const prodList: ProductDTO[] = Array.isArray(prodRes.data)
        ? prodRes.data
        : (prodRes.data?.data ?? []);
      setCategories(catList);
      setProducts(prodList);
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

  const featuredProducts = useMemo(() => {
    const flagged = products.filter((p) => p.isFeatured);
    return flagged.length > 0 ? flagged : products.slice(0, 4);
  }, [products]);

  const usedProducts = useMemo(() => {
    const usedCatIds = new Set(
      categories
        .filter((c) => c.slug.includes('thu-cu') || c.code.includes('USED'))
        .map((c) => c._id),
    );
    return products.filter(
      (p) =>
        usedCatIds.has(p.categoryId) ||
        p.categoryName?.toLowerCase().includes('thu cũ') ||
        p.variants.some((v) => v.conditionGrade === 'used_a' || v.conditionGrade === 'used_b'),
    );
  }, [categories, products]);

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

      {/* #shelf-2 Latest Editorial Shelf (400x500 Dark/Light Editorial Cards) */}
      <section className="sk-shelf" aria-labelledby="shelf-latest-title">
        <ShelfHeader
          id="shelf-latest-title"
          main="Sản phẩm mới nhất."
          secondary="Hiệu năng đỉnh cao, minh bạch từng IMEI."
          action={
            <Link
              to="/products"
              className="sk-price text-[#0066cc] no-underline hover:underline whitespace-nowrap"
            >
              Xem tất cả →
            </Link>
          }
        />
        {featuredProducts.length === 0 ? (
          <div className="sk-gutter-box pt-4">
            <EmptyState
              title="Chưa có sản phẩm nổi bật"
              description="Sản phẩm mới sẽ sớm xuất hiện tại đây."
            />
          </div>
        ) : (
          <HorizontalShelf ariaLabel="Sản phẩm mới nhất">
            {featuredProducts.map((product, index) => {
              const firstVariant = product.variants.find((v) => v.active !== false) ?? product.variants[0];
              const isDark = product.cardTheme === 'dark' || (product.cardTheme === undefined && index % 2 === 0);
              const price = product.minPrice ?? firstVariant?.price ?? '0';
              return (
                <EditorialCard
                  key={product._id}
                  theme={isDark ? 'dark' : 'light'}
                  eyebrow={product.violator || product.brand}
                  eyebrowTone={product.violator ? 'orange' : 'default'}
                  title={product.name}
                  description={product.tagline || product.description}
                  priceText={`Từ ${formatVnd(price)}`}
                  imageSrc={firstVariant?.images?.[0]}
                  imageAlt={`${product.name} ${firstVariant?.color ?? ''}`}
                  to={`/products/${product._id}`}
                  indicator="chevron"
                />
              );
            })}
          </HorizontalShelf>
        )}
      </section>

      {/* #shelf-3 Highlighted Products Shelf (313x500 ProductCards with Color Swatches) */}
      <section className="sk-shelf" aria-labelledby="shelf-featured-title">
        <ShelfHeader
          id="shelf-featured-title"
          main="Lựa chọn nổi bật."
          secondary="Đủ phiên bản, đủ sắc màu."
        />
        {products.length === 0 ? (
          <div className="sk-gutter-box pt-4">
            <EmptyState title="Danh mục đang trống" description="Vui lòng quay lại sau." />
          </div>
        ) : (
          <HorizontalShelf ariaLabel="Lựa chọn nổi bật" scrollStep={333}>
            {products.map((product) => (
              <ProductCard key={product._id} product={product} layout="shelf" />
            ))}
          </HorizontalShelf>
        )}
      </section>

      {/* #shelf-4 Trade-in Certified Shelf */}
      <section className="sk-shelf" aria-labelledby="shelf-tradein-title">
        <ShelfHeader
          id="shelf-tradein-title"
          main="Thu cũ kiểm định."
          secondary="Định giá minh bạch, bảo toàn vòng đời thiết bị."
        />
        <HorizontalShelf ariaLabel="Thu cũ kiểm định" scrollStep={360}>
          <EditorialCard
            theme="dark"
            eyebrow="THU CŨ ĐỔI MỚI"
            eyebrowTone="orange"
            title="Nâng đời dễ dàng với máy đã kiểm định 24 bước."
            description="Công khai dung lượng pin, tình trạng linh kiện nguyên bản và lịch sử IMEI rõ ràng trước khi mua."
            priceText="Bảo hành tối thiểu 6 tháng"
            imageSrc="https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-15-pro.jpg"
            imageAlt="Thiết bị thu cũ kiểm định 24 bước"
            to="/products?category=smartphone-thu-cu"
            indicator="chevron"
          />
          {usedProducts.map((product) => (
            <ProductCard key={product._id} product={product} layout="shelf" />
          ))}
          <EditorialCard
            theme="light"
            eyebrow="QUY TRÌNH MINH BẠCH"
            title="Định giá tại quầy. Thanh toán tách bạch."
            description="Kỹ thuật viên kiểm định trực tiếp, quản lý duyệt giá và ghi nhận chứng từ mua lại minh bạch."
            imageSrc="https://images.unsplash.com/photo-1695048133142-1a20484d2569?auto=format&fit=crop&w=900&q=80"
            imageAlt="Quy trình kiểm định thu cũ tại quầy"
            to="/contact"
            indicator="external"
          />
        </HorizontalShelf>
      </section>

      {/* #shelf-5 Only at AxistPhoneStore — Real Policies in Scope */}
      <section className="sk-shelf" aria-labelledby="shelf-services-title">
        <ShelfHeader
          id="shelf-services-title"
          main="Chỉ có tại AxistPhoneStore."
          secondary="Dịch vụ trọn gói."
        />
        <HorizontalShelf ariaLabel="Dịch vụ trọn gói tại AxistPhoneStore">
          <EditorialCard
            theme="light"
            backgroundColor="#ffffff"
            icon={<CheckCircle2 className="size-11 text-[#008009]" aria-hidden="true" />}
            eyebrow="KIỂM ĐỊNH 24 BƯỚC"
            title="Mỗi thiết bị đều vượt qua quy trình kiểm tra nghiêm ngặt."
            description="Từ ngoại hình, màn hình, Face ID đến sức khỏe pin — mọi thông số kỹ thuật được lưu trữ chính xác."
            to="/products?category=smartphone-thu-cu"
            indicator="plus"
          />

          {/* Stacked column of two 313x240 half-height cards */}
          <div className="sk-ccard-stack">
            <EditorialCard
              size="half"
              theme="light"
              backgroundColor="#e8f2fc"
              textColor="#00224d"
              icon={<ScanLine className="size-7 text-[#0071e3]" aria-hidden="true" />}
              title="Tra cứu vòng đời IMEI."
              description="Theo dõi xuyên suốt từ nhập kho, bán hàng đến bảo hành."
              to="/account/orders"
              indicator="chevron"
            />
            <EditorialCard
              size="half"
              theme="light"
              backgroundColor="#e8f6ea"
              textColor="#103819"
              icon={<ShieldCheck className="size-7 text-[#008009]" aria-hidden="true" />}
              title="Bảo hành theo đơn bán."
              description="Tự động đối chiếu ngày mua, thời hạn và phụ kiện tiếp nhận."
              to="/account/orders"
              indicator="chevron"
            />
          </div>

          <EditorialCard
            theme="light"
            backgroundColor="#fff4eb"
            textColor="#571f00"
            icon={<RefreshCw className="size-11 text-[#b64400]" aria-hidden="true" />}
            eyebrow="THU CŨ ĐỔI MỚI"
            title="Tái sử dụng định danh, bảo toàn lịch sử máy."
            description="Thiết bị thu cũ vào khu cách ly kiểm định kỹ thuật trước khi được quản lý duyệt tái bán."
            to="/products?category=smartphone-thu-cu"
            indicator="chevron"
          />

          <EditorialCard
            theme="dark"
            backgroundColor="#1d1d1f"
            icon={<Truck className="size-11 text-[#2997ff]" aria-hidden="true" />}
            eyebrow="GIAO HÀNG & COD"
            title="Xuất kho đúng IMEI. Giao hàng toàn quốc."
            description="Kiểm tra đúng mã máy trước khi bàn giao vận chuyển, tách bạch trạng thái giao hàng và đối soát COD."
            to="/cart"
            indicator="chevron"
          />

          <EditorialCard
            size="wide"
            theme="light"
            backgroundColor="#ffffff"
            eyebrow="KHO HÀNG THỰC TẾ"
            title="Tồn kho chuẩn xác theo từng SKU và chi nhánh."
            description="Cập nhật tồn khả dụng tức thời giữa bán hàng tại quầy POS và đặt hàng trực tuyến — không bán vượt tồn."
            imageSrc="https://fdn2.gsmarena.com/vv/bigpic/samsung-galaxy-s25-ultra-sm-s938.jpg"
            imageAlt="Quản lý tồn kho chuẩn xác tại AxistPhoneStore"
            to="/products"
            indicator="chevron"
          />
        </HorizontalShelf>
      </section>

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
