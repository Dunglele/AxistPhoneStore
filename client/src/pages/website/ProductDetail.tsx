import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Check,
  ChevronRight,
  Heart,
  Minus,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Truck,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '../../api/client';
import type {
  CategoryDTO,
  ProductDTO,
  ProductVariantDTO,
  RelatedShelfConfigDTO,
} from '../../contracts/types';
import { DEFAULT_RELATED_SHELF_CONFIG } from '../../components/store/storefrontShelvesDefaults';
import { formatVnd } from '../../contracts/format';
import { MOCK_CATEGORIES, MOCK_PRODUCTS } from '../../mocks/fixtures';
import { useCart } from '../../features/cart/CartContext';
import { useAuth } from '../../features/auth/AuthContext';
import { StatusBadge } from '../../components/store/StatusBadge';
import { ErrorState, PageSkeleton } from '../../components/store/FeedbackStates';
import { ShelfHeader } from '../../components/store/ShelfHeader';
import { HorizontalShelf } from '../../components/store/HorizontalShelf';
import { ProductCard } from '../../components/store/ProductCard';
import {
  buildBreadcrumbJsonLd,
  buildProductJsonLd,
  useSeo,
  useSeoConfig,
} from '../../features/seo/SeoContext';

const ENV_USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';

function resolveSwatchHex(variant: ProductVariantDTO): string {
  if (variant.colorHex) return variant.colorHex;
  const lower = variant.color.toLowerCase();
  if (lower.includes('đen') || lower.includes('black')) return '#1f1f21';
  if (lower.includes('trắng') || lower.includes('white')) return '#f2f2f5';
  if (lower.includes('bạc') || lower.includes('silver')) return '#d8d9dd';
  if (lower.includes('sa mạc') || lower.includes('gold')) return '#c5a98e';
  if (lower.includes('xanh') || lower.includes('blue')) return '#465b73';
  return '#86868b';
}

function formatSpecValue(value: unknown, unit?: string): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (Array.isArray(value)) return value.join(', ');
  return unit ? `${String(value)} ${unit}` : String(value);
}

export function ProductDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { addItem } = useCart();
  const { isProductSaved, toggleSavedProduct } = useAuth();

  const [product, setProduct] = useState<ProductDTO | null>(null);
  const [category, setCategory] = useState<CategoryDTO | null>(null);
  const [relatedProducts, setRelatedProducts] = useState<ProductDTO[]>([]);
  const [relatedShelfConfig, setRelatedShelfConfig] = useState<RelatedShelfConfigDTO>(
    DEFAULT_RELATED_SHELF_CONFIG,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [demoMode, setDemoMode] = useState(ENV_USE_MOCK);
  const [attempt, setAttempt] = useState(0);

  const [selectedSku, setSelectedSku] = useState('');
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [quantity, setQuantity] = useState(1);

  const loadProduct = useCallback(
    async (signal?: AbortSignal) => {
      if (!id) {
        setError('Thiếu mã sản phẩm.');
        setLoading(false);
        return;
      }

      if (demoMode) {
        const found =
          MOCK_PRODUCTS.find((p) => p._id === id || p.slug === id) ?? MOCK_PRODUCTS[0] ?? null;
        if (!found) {
          setError('Không tìm thấy sản phẩm trong dữ liệu mẫu.');
          setRelatedProducts([]);
        } else {
          setProduct(found);
          setCategory(MOCK_CATEGORIES.find((c) => c._id === found.categoryId) ?? null);
          const firstActive = found.variants.find((v) => v.active !== false) ?? found.variants[0];
          setSelectedSku(firstActive?.sku ?? '');
          setActiveImageIdx(0);
          setQuantity(1);
          const sameCat = MOCK_PRODUCTS.filter(
            (p) => p._id !== found._id && p.categoryId === found.categoryId,
          );
          const others = MOCK_PRODUCTS.filter(
            (p) => p._id !== found._id && p.categoryId !== found.categoryId,
          );
          setRelatedProducts([...sameCat, ...others].slice(0, 6));
          setError('');
        }
        setLoading(false);
        return;
      }

      setLoading(true);
      setError('');
      try {
        const [prodRes, catRes, allProdRes, shelvesRes] = await Promise.all([
          api.get(`/products/${encodeURIComponent(id)}`, { signal }),
          api.get('/categories', { signal }).catch(() => ({ data: [] })),
          api.get('/products', { params: { limit: 16 }, signal }).catch(() => ({ data: [] })),
          api.get('/storefront/shelves', { signal }).catch(() => null),
        ]);
        const relCfg: RelatedShelfConfigDTO =
          shelvesRes?.data?.data?.relatedShelf ?? DEFAULT_RELATED_SHELF_CONFIG;
        setRelatedShelfConfig(relCfg);
        const prod: ProductDTO = prodRes.data?.data ?? prodRes.data;
        const catList: CategoryDTO[] = Array.isArray(catRes.data)
          ? catRes.data
          : (catRes.data?.data ?? []);
        const allProds: ProductDTO[] = Array.isArray(allProdRes.data)
          ? allProdRes.data
          : (allProdRes.data?.data ?? []);
        setProduct(prod);
        setCategory(catList.find((c) => c._id === prod.categoryId) ?? null);
        const firstActive = prod.variants.find((v) => v.active !== false) ?? prod.variants[0];
        setSelectedSku(firstActive?.sku ?? '');
        setActiveImageIdx(0);
        setQuantity(1);

        // Prioritize same category or same brand, then fill with other active products
        const sameCategory = allProds.filter(
          (p) => p._id !== prod._id && p.categoryId === prod.categoryId,
        );
        const sameBrand = allProds.filter(
          (p) =>
            p._id !== prod._id &&
            p.categoryId !== prod.categoryId &&
            p.brand.toLowerCase() === prod.brand.toLowerCase(),
        );
        const otherActive = allProds.filter(
          (p) =>
            p._id !== prod._id &&
            p.categoryId !== prod.categoryId &&
            p.brand.toLowerCase() !== prod.brand.toLowerCase(),
        );
        const limit = relCfg.limit && relCfg.limit > 0 ? relCfg.limit : 6;
        setRelatedProducts([...sameCategory, ...sameBrand, ...otherActive].slice(0, limit));
      } catch (err) {
        if (signal?.aborted) return;
        setError(errorMessage(err));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [id, demoMode],
  );

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [id]);

  useEffect(() => {
    const controller = new AbortController();
    void loadProduct(controller.signal);
    return () => controller.abort();
  }, [loadProduct, attempt]);

  const { config: seoConfig } = useSeoConfig();
  const productSeoTitle = useMemo(() => {
    if (!product) return undefined;
    if (product.seo?.metaTitle?.trim()) return product.seo.metaTitle.trim();
    const sep = seoConfig.titleSeparator || '—';
    return `${product.name} Chính Hãng ${sep} ${seoConfig.siteName}`;
  }, [product, seoConfig.titleSeparator, seoConfig.siteName]);

  const productSeoDescription = useMemo(() => {
    if (!product) return undefined;
    if (product.seo?.metaDescription?.trim()) return product.seo.metaDescription.trim();
    const minP = product.minPrice ?? product.variants?.[0]?.price;
    const priceStr = minP ? ` giá từ ${formatVnd(minP)}` : '';
    return `Mua ${product.name} (${product.brand}) chính hãng${priceStr}. Minh bạch lịch sử IMEI, bảo hành chính hãng tại ${seoConfig.siteName}.`;
  }, [product, seoConfig.siteName]);

  const productJsonLd = useMemo(() => {
    if (!product) return [];
    const schemas: Array<Record<string, unknown>> = [];
    const crumbs = [
      { name: 'Trang chủ', path: '/' },
      ...(category
        ? [{ name: category.name, path: `/products?category=${category.slug}` }]
        : [{ name: 'Sản phẩm', path: '/products' }]),
      { name: product.name, path: `/products/${product._id}` },
    ];
    schemas.push(buildBreadcrumbJsonLd(seoConfig, crumbs));
    if (seoConfig.enableProductSchema) {
      const inStock = (product.availableStock ?? 1) > 0;
      schemas.push(buildProductJsonLd(seoConfig, product, product.minPrice, inStock));
    }
    return schemas;
  }, [product, category, seoConfig]);

  useSeo({
    title: productSeoTitle,
    description: productSeoDescription,
    keywords: [product?.seo?.focusKeyword, product?.name, product?.brand, category?.name]
      .filter(Boolean)
      .join(', '),
    canonicalPath: product ? product.seo?.canonicalUrl || `/products/${product._id}` : undefined,
    ogType: 'product',
    ogImage:
      product?.seo?.ogImage ||
      product?.variants.find((v) => v.images?.[0])?.images?.[0],
    noindex: product?.seo?.noindex,
    jsonLd: productJsonLd,
  });

  const activeVariants = useMemo(
    () => (product?.variants ?? []).filter((v) => v.active !== false),
    [product],
  );

  const selectedVariant = useMemo(
    () => activeVariants.find((v) => v.sku === selectedSku) ?? activeVariants[0] ?? null,
    [activeVariants, selectedSku],
  );

  // Distinct colors & storages derived strictly from valid activeVariants
  const distinctColors = useMemo(() => {
    const map = new Map<string, { color: string; hex: string }>();
    for (const v of activeVariants) {
      if (!map.has(v.color)) {
        map.set(v.color, { color: v.color, hex: resolveSwatchHex(v) });
      }
    }
    return Array.from(map.values());
  }, [activeVariants]);

  const distinctStorages = useMemo(() => {
    const set = new Set<number>();
    for (const v of activeVariants) {
      if (typeof v.storageGb === 'number') set.add(v.storageGb);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [activeVariants]);

  // Prevents invalid variant combinations: snap to valid variant when changing color or storage
  const handleSelectColor = (color: string) => {
    const sameStorage = activeVariants.find(
      (v) => v.color === color && v.storageGb === selectedVariant?.storageGb,
    );
    const fallback = activeVariants.find((v) => v.color === color);
    const next = sameStorage ?? fallback;
    if (next) {
      setSelectedSku(next.sku);
      setActiveImageIdx(0);
    }
  };

  const handleSelectStorage = (storageGb: number) => {
    const sameColor = activeVariants.find(
      (v) => v.storageGb === storageGb && v.color === selectedVariant?.color,
    );
    const fallback = activeVariants.find((v) => v.storageGb === storageGb);
    const next = sameColor ?? fallback;
    if (next) {
      setSelectedSku(next.sku);
      setActiveImageIdx(0);
    }
  };

  const galleryImages = useMemo(() => {
    const urls: string[] = [];
    if (selectedVariant?.images) {
      selectedVariant.images.forEach((img) => {
        if (img && !urls.includes(img)) urls.push(img);
      });
    }
    activeVariants.forEach((v) => {
      v.images?.forEach((img) => {
        if (img && !urls.includes(img)) urls.push(img);
      });
    });
    return urls;
  }, [selectedVariant, activeVariants]);

  const currentImg = galleryImages[activeImageIdx] ?? galleryImages[0] ?? '';
  const isCurrentImgBroken = !currentImg || Boolean(brokenImages[currentImg]);

  const availableStock = product?.availableStock ?? 1;
  const inStock = availableStock > 0 && Boolean(selectedVariant);
  const maxOrderQty = Math.max(1, Math.min(availableStock, 10));

  const specRows = useMemo(() => {
    if (!product) return [];
    const specs = product.specifications ?? {};
    const rows: Array<{ key: string; label: string; value: string }> = [];
    const seen = new Set<string>();

    if (category?.attributes?.length) {
      const ordered = [...category.attributes].sort(
        (a, b) => (a.displayOrder ?? 99) - (b.displayOrder ?? 99),
      );
      for (const attr of ordered) {
        if (specs[attr.key] !== undefined) {
          seen.add(attr.key);
          rows.push({
            key: attr.key,
            label: attr.label,
            value: formatSpecValue(specs[attr.key], attr.unit),
          });
        }
      }
    }

    for (const [k, v] of Object.entries(specs)) {
      if (!seen.has(k) && v !== undefined && v !== null && v !== '') {
        rows.push({
          key: k,
          label: k,
          value: formatSpecValue(v),
        });
      }
    }

    return rows;
  }, [product, category]);

  const handleAddToCart = () => {
    if (!product || !selectedVariant || !inStock) return;
    addItem(
      {
        productId: product._id,
        productName: product.name,
        sku: selectedVariant.sku,
        color: selectedVariant.color,
        colorHex: selectedVariant.colorHex,
        storageGb: selectedVariant.storageGb,
        price: selectedVariant.price,
        originalPrice: selectedVariant.originalPrice,
        image: selectedVariant.images?.[0] ?? '',
        warrantyMonths: selectedVariant.warrantyMonths,
        trackingMode: product.trackingMode,
        maxStock: availableStock,
      },
      quantity,
    );
    toast.success(`Đã thêm ${product.name} (${selectedVariant.color}) vào giỏ hàng`, {
      action: {
        label: 'Xem giỏ hàng',
        onClick: () => navigate('/cart'),
      },
    });
  };

  if (loading) {
    return <PageSkeleton variant="detail" />;
  }

  if (error || !product) {
    return (
      <div className="sk-gutter-box py-16">
        <ErrorState
          title="Không thể tải thông tin sản phẩm"
          message={error || 'Sản phẩm không tồn tại hoặc đã ngừng kinh doanh.'}
          onRetry={() => setAttempt((prev) => prev + 1)}
          secondaryAction={
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setDemoMode(true)}
                className="sk-btn sk-btn-secondary-neutral"
              >
                Xem dữ liệu mẫu (Demo)
              </button>
              <Link to="/products" className="sk-btn sk-btn-secondary">
                Quay lại Danh mục
              </Link>
            </div>
          }
        />
      </div>
    );
  }

  return (
    <div>
      <div className="sk-gutter-box py-8 pb-12">
      {/* Breadcrumb */}
      <nav aria-label="Đường dẫn sản phẩm" className="mb-6 flex flex-wrap items-center gap-1.5 text-xs text-[#6e6e73]">
        <Link to="/" className="text-inherit no-underline hover:text-[#1d1d1f]">
          Cửa Hàng
        </Link>
        <ChevronRight className="size-3.5" aria-hidden="true" />
        <Link to="/products" className="text-inherit no-underline hover:text-[#1d1d1f]">
          Danh Mục
        </Link>
        {category && (
          <>
            <ChevronRight className="size-3.5" aria-hidden="true" />
            <Link
              to={`/products?categoryId=${encodeURIComponent(category._id)}`}
              className="text-inherit no-underline hover:text-[#1d1d1f]"
            >
              {category.name}
            </Link>
          </>
        )}
        <ChevronRight className="size-3.5" aria-hidden="true" />
        <span className="font-medium text-[#1d1d1f]">{product.name}</span>
      </nav>

      {/* Main Split Configurator */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        {/* Left Gallery + Highlights Column (balances right configurator with zero dead whitespace) */}
        <div className="lg:col-span-7 flex flex-col gap-5">
          <div className="flex h-[360px] sm:h-[460px] w-full items-center justify-center rounded-[28px] bg-white p-6 sm:p-10 shadow-[2px_4px_12px_rgba(0,0,0,0.08)]">
            {isCurrentImgBroken ? (
              <div className="flex flex-col items-center justify-center text-[#86868b]">
                <Smartphone className="size-16 mb-3" aria-hidden="true" />
                <span className="text-sm">{product.name}</span>
              </div>
            ) : (
              <img
                src={currentImg}
                alt={`${product.name} — ${selectedVariant?.color ?? ''}`}
                className="h-[290px] sm:h-[370px] w-auto max-w-full rounded-2xl object-contain"
                onError={() =>
                  setBrokenImages((prev) => ({
                    ...prev,
                    [currentImg]: true,
                  }))
                }
              />
            )}
          </div>

          {galleryImages.length > 1 && (
            <div className="flex flex-wrap justify-center gap-3" aria-label="Ảnh sản phẩm khác">
              {galleryImages.map((imgUrl, idx) => (
                <button
                  key={imgUrl}
                  type="button"
                  onClick={() => setActiveImageIdx(idx)}
                  aria-label={`Xem hình ${idx + 1}`}
                  aria-pressed={idx === activeImageIdx}
                  className={`size-18 rounded-2xl bg-white p-2 flex items-center justify-center cursor-pointer transition-all ${
                    idx === activeImageIdx
                      ? 'ring-2 ring-[#0071e3] shadow-sm'
                      : 'border border-[#d2d2d7] opacity-75 hover:opacity-100'
                  }`}
                >
                  <img
                    src={imgUrl}
                    alt=""
                    className="max-h-full max-w-full rounded-lg object-contain"
                  />
                </button>
              ))}
            </div>
          )}

          {/* Product Highlights & Quick Specs directly below thumbnails */}
          {(product.description || specRows.length > 0) && (
            <div className="rounded-[24px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-5">
              {product.description && (
                <div>
                  <h2 className="sk-shelf-header text-[20px] text-[#1d1d1f] m-0">Điểm nổi bật.</h2>
                  <p className="mt-2.5 text-[15px] leading-relaxed text-[#424245]">
                    {product.description}
                  </p>
                </div>
              )}

              {specRows.length > 0 && (
                <div className={product.description ? 'pt-4 border-t border-[#e8e8ed]' : ''}>
                  <h3 id="specs-heading" className="text-sm font-semibold text-[#1d1d1f] m-0">
                    Thông số kỹ thuật chính
                  </h3>
                  <dl className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {specRows.map((row) => (
                      <div
                        key={row.key}
                        className="flex flex-col rounded-2xl bg-[#f5f5f7] px-4 py-3"
                      >
                        <dt className="text-xs font-medium text-[#6e6e73]">{row.label}</dt>
                        <dd className="mt-0.5 text-sm font-semibold text-[#1d1d1f]">
                          {row.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Sticky Variant Configurator */}
        <div className="lg:col-span-5 lg:sticky lg:top-16 flex flex-col gap-5">
          <div>
            {product.violator && (
              <p className="sk-caption font-semibold text-[#b64400] mb-1">
                {product.violator}
              </p>
            )}
            <h1 className="sk-headline text-[36px] sm:text-[42px]">{product.name}</h1>
            {product.tagline && (
              <p className="mt-2 text-[17px] text-[#424245]">{product.tagline}</p>
            )}
            <div className="mt-4 flex flex-wrap items-baseline gap-3">
              <span className="text-2xl font-semibold text-[#1d1d1f]">
                {formatVnd(selectedVariant?.price ?? product.minPrice ?? '0')}
              </span>
              {selectedVariant?.originalPrice && (
                <span className="text-base text-[#86868b] line-through">
                  {formatVnd(selectedVariant.originalPrice)}
                </span>
              )}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2.5">
              <StatusBadge
                tone={inStock ? 'success' : 'danger'}
                label={
                  inStock
                    ? `Còn ${availableStock} sản phẩm khả dụng`
                    : 'Tạm hết hàng'
                }
              />
              {selectedVariant && (
                <span className="sk-caption rounded-full bg-white px-3 py-1 font-mono text-[#424245] border border-[#d2d2d7]">
                  SKU: {selectedVariant.sku}
                </span>
              )}
            </div>
          </div>

          {/* Color Picker */}
          {distinctColors.length > 0 && (
            <div className="rounded-[22px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.05)]">
              <p className="text-sm font-semibold text-[#1d1d1f]">
                Màu sắc — <span className="font-normal text-[#6e6e73]">{selectedVariant?.color}</span>
              </p>
              <div className="mt-3 flex flex-wrap gap-3" role="group" aria-label="Chọn màu sắc">
                {distinctColors.map((opt) => {
                  const isSelected = selectedVariant?.color === opt.color;
                  return (
                    <button
                      key={opt.color}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => handleSelectColor(opt.color)}
                      className={`inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium cursor-pointer transition-all ${
                        isSelected
                          ? 'bg-[#1d1d1f] text-white ring-2 ring-[#0071e3] ring-offset-2'
                          : 'bg-[#f5f5f7] text-[#1d1d1f] hover:bg-[#e8e8ed]'
                      }`}
                    >
                      <span
                        className="size-3.5 rounded-full border border-black/20 shrink-0"
                        style={{ backgroundColor: opt.hex }}
                        aria-hidden="true"
                      />
                      <span>{opt.color}</span>
                      {isSelected && <Check className="size-3.5" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Storage Picker (valid combinations only) */}
          {distinctStorages.length > 0 && (
            <div className="rounded-[22px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.05)]">
              <p className="text-sm font-semibold text-[#1d1d1f]">Dung lượng lưu trữ</p>
              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3" role="group" aria-label="Chọn dung lượng">
                {distinctStorages.map((gb) => {
                  const isSelected = selectedVariant?.storageGb === gb;
                  const exactMatch = activeVariants.find(
                    (v) => v.storageGb === gb && v.color === selectedVariant?.color,
                  );
                  const anyMatch = activeVariants.find((v) => v.storageGb === gb);
                  return (
                    <button
                      key={gb}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => handleSelectStorage(gb)}
                      className={`flex flex-col items-start rounded-2xl border p-3 text-left cursor-pointer transition-all ${
                        isSelected
                          ? 'border-[#0071e3] bg-[#e8f2fc]/60 ring-1 ring-[#0071e3]'
                          : 'border-[#d2d2d7] bg-white hover:border-[#86868b]'
                      }`}
                    >
                      <span className="text-sm font-semibold text-[#1d1d1f]">
                        {gb >= 1024 ? `${gb / 1024}TB` : `${gb}GB`}
                      </span>
                      <span className="sk-caption mt-0.5 text-[#6e6e73]">
                        {formatVnd((exactMatch ?? anyMatch)?.price ?? '0')}
                      </span>
                      {!exactMatch && anyMatch && (
                        <span className="text-[10px] text-[#b64400] mt-0.5">
                          Màu {anyMatch.color}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quantity & Add to Cart CTA */}
          <div className="rounded-[22px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.05)] space-y-4">
            <div className="flex items-center justify-between text-sm">
              <span className="text-[#424245]">Bảo hành tiêu chuẩn</span>
              <strong className="text-[#1d1d1f]">
                {selectedVariant?.warrantyMonths ?? 12} tháng chính hãng
              </strong>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-[#424245]">Hình thức quản lý</span>
              <span className="text-[#1d1d1f]">
                {product.trackingMode === 'serialized'
                  ? 'Theo từng số IMEI / Serial'
                  : 'Phụ kiện chính hãng'}
              </span>
            </div>

            {inStock && (
              <div className="flex items-center justify-between pt-1">
                <span className="text-sm font-medium text-[#1d1d1f]">Số lượng</span>
                <div className="inline-flex items-center rounded-full border border-[#d2d2d7] bg-[#fafafc]">
                  <button
                    type="button"
                    aria-label="Giảm số lượng"
                    disabled={quantity <= 1}
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    className="inline-flex size-9 items-center justify-center rounded-full bg-transparent border-0 text-[#1d1d1f] cursor-pointer disabled:opacity-40"
                  >
                    <Minus className="size-4" aria-hidden="true" />
                  </button>
                  <span className="w-10 text-center text-sm font-semibold">{quantity}</span>
                  <button
                    type="button"
                    aria-label="Tăng số lượng"
                    disabled={quantity >= maxOrderQty}
                    onClick={() => setQuantity((q) => Math.min(maxOrderQty, q + 1))}
                    className="inline-flex size-9 items-center justify-center rounded-full bg-transparent border-0 text-[#1d1d1f] cursor-pointer disabled:opacity-40"
                  >
                    <Plus className="size-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-2.5 pt-2 sm:flex-row">
              <button
                type="button"
                disabled={!inStock}
                onClick={handleAddToCart}
                className="sk-btn sk-btn-primary sk-btn-elevated flex-1"
              >
                <ShoppingBag className="size-4" aria-hidden="true" />
                {inStock ? 'Thêm vào giỏ hàng' : 'Tạm hết hàng'}
              </button>
              <Link
                to="/cart"
                className="sk-btn sk-btn-secondary sk-btn-elevated"
              >
                Xem giỏ hàng
              </Link>
              <button
                type="button"
                onClick={() => void toggleSavedProduct(product._id, product.name)}
                aria-label={isProductSaved(product._id) ? 'Bỏ khỏi mục đã lưu' : 'Lưu vào mục yêu thích'}
                aria-pressed={isProductSaved(product._id)}
                className={`inline-flex h-[46px] items-center justify-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-colors cursor-pointer ${
                  isProductSaved(product._id)
                    ? 'border-[#e30000]/30 bg-[#fdecec] text-[#e30000]'
                    : 'border-[#d2d2d7] bg-white text-[#1d1d1f] hover:bg-[#f5f5f7]'
                }`}
              >
                <Heart
                  className={`size-4 ${isProductSaved(product._id) ? 'fill-current' : ''}`}
                  aria-hidden="true"
                />
                <span>{isProductSaved(product._id) ? 'Đã lưu' : 'Lưu'}</span>
              </button>
            </div>
          </div>

          {/* Store Policies Mini-Strip */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl bg-white p-3.5 text-xs text-[#424245]">
              <ShieldCheck className="size-4 text-[#008009] mb-1.5" aria-hidden="true" />
              <p className="font-semibold text-[#1d1d1f]">Bảo hành IMEI</p>
              <p className="mt-0.5 text-[#6e6e73]">Đối chiếu tự động theo đơn mua</p>
            </div>
            <div className="rounded-2xl bg-white p-3.5 text-xs text-[#424245]">
              <RefreshCw className="size-4 text-[#b64400] mb-1.5" aria-hidden="true" />
              <p className="font-semibold text-[#1d1d1f]">Thu cũ đổi mới</p>
              <p className="mt-0.5 text-[#6e6e73]">Kiểm định 24 bước minh bạch</p>
            </div>
            <div className="rounded-2xl bg-white p-3.5 text-xs text-[#424245]">
              <Truck className="size-4 text-[#0071e3] mb-1.5" aria-hidden="true" />
              <p className="font-semibold text-[#1d1d1f]">Giao hàng toàn quốc</p>
              <p className="mt-0.5 text-[#6e6e73]">Quét đúng IMEI khi xuất kho</p>
            </div>
          </div>
        </div>
      </div>
      </div>

      {/* Related Products Shelf */}
      {relatedShelfConfig.enabled && relatedProducts.length > 0 && (
        <section className="sk-shelf pt-4 pb-16" aria-labelledby="related-products-heading">
          <ShelfHeader
            id="related-products-heading"
            main={relatedShelfConfig.mainTitle}
            secondary={
              category
                ? relatedShelfConfig.secondaryTemplate.replace(/\{category\}/g, category.name)
                : relatedShelfConfig.fallbackSecondary
            }
            action={
              relatedShelfConfig.actionLabel ? (
                <Link
                  to={
                    category
                      ? `/products?categoryId=${encodeURIComponent(category._id)}`
                      : '/products'
                  }
                  className="sk-price text-[#0066cc] no-underline hover:underline whitespace-nowrap"
                >
                  {relatedShelfConfig.actionLabel}
                </Link>
              ) : undefined
            }
          />
          <HorizontalShelf ariaLabel={relatedShelfConfig.mainTitle} scrollStep={333}>
            {relatedProducts.map((rel) => (
              <ProductCard key={rel._id} product={rel} layout="shelf" />
            ))}
          </HorizontalShelf>
        </section>
      )}
    </div>
  );
}
