import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { api, errorMessage } from '../../api/client';
import type { CategoryAttributeDef, CategoryDTO, PageInfo, ProductDTO } from '../../contracts/types';
import { formatVnd } from '../../contracts/format';
import { MOCK_CATEGORIES, MOCK_PRODUCTS } from '../../mocks/fixtures';
import { ProductCard } from '../../components/store/ProductCard';
import { EmptyState, ErrorState, PageSkeleton } from '../../components/store/FeedbackStates';
import { PaginationBar } from '../../components/store/PaginationBar';
import {
  buildBreadcrumbJsonLd,
  resolveAbsoluteUrl,
  useSeo,
  useSeoConfig,
} from '../../features/seo/SeoContext';

const ENV_USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';
const PAGE_LIMIT = 12;

function getEffectiveMinPrice(p: ProductDTO): number {
  if (p.minPrice) return Number(p.minPrice);
  const prices = p.variants.filter((v) => v.active !== false).map((v) => Number(v.price));
  return prices.length > 0 ? Math.min(...prices) : 0;
}

function applyClientMockFilters(
  allProducts: ProductDTO[],
  params: {
    q: string;
    categoryId: string;
    brand: string;
    minPrice: string;
    maxPrice: string;
    sort: string;
    specFilters: Record<string, string>;
    page: number;
  },
): { data: ProductDTO[]; pageInfo: PageInfo } {
  let list = allProducts.filter((p) => p.active !== false);

  if (params.q) {
    const kw = params.q.toLowerCase();
    list = list.filter(
      (p) =>
        p.name.toLowerCase().includes(kw) ||
        p.brand.toLowerCase().includes(kw) ||
        p.variants.some((v) => v.sku.toLowerCase().includes(kw)),
    );
  }
  if (params.categoryId) {
    list = list.filter((p) => p.categoryId === params.categoryId);
  }
  if (params.brand) {
    list = list.filter((p) => p.brand.toLowerCase() === params.brand.toLowerCase());
  }
  if (params.minPrice) {
    const minVal = Number(params.minPrice);
    if (!Number.isNaN(minVal)) {
      list = list.filter((p) => getEffectiveMinPrice(p) >= minVal);
    }
  }
  if (params.maxPrice) {
    const maxVal = Number(params.maxPrice);
    if (!Number.isNaN(maxVal)) {
      list = list.filter((p) => getEffectiveMinPrice(p) <= maxVal);
    }
  }
  for (const [specKey, rawVal] of Object.entries(params.specFilters)) {
    if (!rawVal) continue;
    list = list.filter((p) => {
      const actual = p.specifications?.[specKey];
      if (actual === undefined || actual === null) return false;
      if (typeof actual === 'boolean') return String(actual) === rawVal;
      if (typeof actual === 'number') return actual >= Number(rawVal);
      if (Array.isArray(actual)) {
        return actual.some((item) => String(item).toLowerCase() === rawVal.toLowerCase());
      }
      return String(actual).toLowerCase().includes(rawVal.toLowerCase());
    });
  }

  const sorted = [...list];
  if (params.sort === 'price_asc') {
    sorted.sort((a, b) => getEffectiveMinPrice(a) - getEffectiveMinPrice(b));
  } else if (params.sort === 'price_desc') {
    sorted.sort((a, b) => getEffectiveMinPrice(b) - getEffectiveMinPrice(a));
  } else if (params.sort === 'name_asc') {
    sorted.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }

  const total = sorted.length;
  const start = (params.page - 1) * PAGE_LIMIT;
  const pageData = sorted.slice(start, start + PAGE_LIMIT);

  return {
    data: pageData,
    pageInfo: {
      page: params.page,
      limit: PAGE_LIMIT,
      total,
      hasNext: start + PAGE_LIMIT < total,
    },
  };
}

export function Catalog() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [pageInfo, setPageInfo] = useState<PageInfo>({
    page: 1,
    limit: PAGE_LIMIT,
    total: 0,
    hasNext: false,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [demoMode, setDemoMode] = useState(ENV_USE_MOCK);
  const [attempt, setAttempt] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(true);

  const q = searchParams.get('q') ?? '';
  const categoryIdParam = searchParams.get('categoryId') ?? '';
  const categorySlugParam = searchParams.get('category') ?? '';
  const brand = searchParams.get('brand') ?? '';
  const minPrice = searchParams.get('minPrice') ?? '';
  const maxPrice = searchParams.get('maxPrice') ?? '';
  const sort = searchParams.get('sort') ?? 'newest';
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);

  const [searchDraft, setSearchDraft] = useState(q);

  useEffect(() => {
    setSearchDraft(q);
  }, [q]);

  // Extract dynamic spec.<key> filters from URL
  const specFilters = useMemo<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    searchParams.forEach((value, key) => {
      if (key.startsWith('spec.') && value.trim() !== '') {
        out[key.slice(5)] = value;
      }
    });
    return out;
  }, [searchParams]);

  // Resolve selected category by either categoryId or slug (?category=smartphone)
  const selectedCategory = useMemo(() => {
    if (categoryIdParam) {
      return categories.find((c) => c._id === categoryIdParam);
    }
    if (categorySlugParam) {
      return categories.find((c) => c.slug === categorySlugParam);
    }
    return undefined;
  }, [categories, categoryIdParam, categorySlugParam]);

  const resolvedCategoryId = selectedCategory?._id ?? categoryIdParam;
  const { config: seoConfig } = useSeoConfig();

  const catalogSeoTitle = useMemo(() => {
    const sep = seoConfig.titleSeparator || '—';
    if (q) return `Tìm kiếm "${q}" ${sep} ${seoConfig.siteName}`;
    if (selectedCategory && brand) {
      return `${selectedCategory.name} ${brand} Chính Hãng ${sep} ${seoConfig.siteName}`;
    }
    if (selectedCategory) {
      return `${selectedCategory.name} Chính Hãng ${sep} ${seoConfig.siteName}`;
    }
    if (brand) {
      return `Điện thoại ${brand} Chính Hãng ${sep} ${seoConfig.siteName}`;
    }
    return undefined;
  }, [q, selectedCategory, brand, seoConfig.titleSeparator, seoConfig.siteName]);

  const catalogSeoDescription = useMemo(() => {
    if (selectedCategory) {
      return (
        selectedCategory.description ||
        `Khám phá danh mục ${selectedCategory.name} chính hãng, minh bạch vòng đời IMEI và tồn kho thực tế tại ${seoConfig.siteName}.`
      );
    }
    if (brand) {
      return `Danh sách sản phẩm ${brand} chính hãng giá tốt, bảo hành minh bạch IMEI tại ${seoConfig.siteName}.`;
    }
    return undefined;
  }, [selectedCategory, brand, seoConfig.siteName]);

  const catalogJsonLd = useMemo(() => {
    const crumbs = [
      { name: 'Trang chủ', path: '/' },
      { name: 'Sản phẩm', path: '/products' },
      ...(selectedCategory
        ? [{ name: selectedCategory.name, path: `/products?category=${selectedCategory.slug}` }]
        : []),
    ];
    const collectionSchema: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: selectedCategory?.name || 'Tất cả sản phẩm',
      url: resolveAbsoluteUrl(
        seoConfig.siteUrl,
        selectedCategory ? `/products?category=${selectedCategory.slug}` : '/products',
      ),
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: products.length,
        itemListElement: products.slice(0, 12).map((p, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          url: resolveAbsoluteUrl(seoConfig.siteUrl, `/products/${p._id}`),
          name: p.name,
        })),
      },
    };
    return [buildBreadcrumbJsonLd(seoConfig, crumbs), collectionSchema];
  }, [seoConfig, selectedCategory, products]);

  useSeo({
    pageKey: 'products',
    title: catalogSeoTitle,
    description: catalogSeoDescription,
    canonicalPath: selectedCategory ? `/products?category=${selectedCategory.slug}` : '/products',
    noindex: Boolean(q),
    jsonLd: catalogJsonLd,
  });

  const filterableAttributes = useMemo<CategoryAttributeDef[]>(() => {
    if (!selectedCategory) return [];
    return [...selectedCategory.attributes]
      .filter((attr) => attr.filterable)
      .sort((a, b) => (a.displayOrder ?? 99) - (b.displayOrder ?? 99));
  }, [selectedCategory]);

  // Load categories once (or on retry/demo switch)
  useEffect(() => {
    const controller = new AbortController();
    if (demoMode) {
      setCategories(MOCK_CATEGORIES);
      return;
    }
    api
      .get('/categories', { signal: controller.signal })
      .then(({ data }) => {
        const list: CategoryDTO[] = Array.isArray(data) ? data : (data?.data ?? []);
        setCategories(list);
      })
      .catch(() => {
        // Product request below handles surfacing API errors cleanly
      });
    return () => controller.abort();
  }, [demoMode, attempt]);

  // Load products whenever query params change
  const loadProducts = useCallback(
    async (signal?: AbortSignal) => {
      if (demoMode) {
        const res = applyClientMockFilters(MOCK_PRODUCTS, {
          q,
          categoryId: resolvedCategoryId,
          brand,
          minPrice,
          maxPrice,
          sort,
          specFilters,
          page,
        });
        setProducts(res.data);
        setPageInfo(res.pageInfo);
        setError('');
        setLoading(false);
        return;
      }

      // If slug was provided, wait until categories resolve so we can send categoryId
      if (categorySlugParam && !resolvedCategoryId && categories.length === 0) {
        return;
      }

      setLoading(true);
      setError('');
      try {
        const queryObj: Record<string, string | number> = {
          page,
          limit: PAGE_LIMIT,
        };
        if (q) queryObj.q = q;
        if (resolvedCategoryId) queryObj.categoryId = resolvedCategoryId;
        if (brand) queryObj.brand = brand;
        if (minPrice) queryObj.minPrice = minPrice;
        if (maxPrice) queryObj.maxPrice = maxPrice;
        if (sort && sort !== 'newest') queryObj.sort = sort;
        for (const [key, val] of Object.entries(specFilters)) {
          queryObj[`spec.${key}`] = val;
        }

        const { data } = await api.get('/products', { params: queryObj, signal });
        const list: ProductDTO[] = Array.isArray(data) ? data : (data?.data ?? []);
        const info: PageInfo = data?.pageInfo ?? {
          page,
          limit: PAGE_LIMIT,
          total: list.length,
          hasNext: false,
        };
        setProducts(list);
        setPageInfo(info);
      } catch (err) {
        if (signal?.aborted) return;
        setError(errorMessage(err));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [
      demoMode,
      q,
      resolvedCategoryId,
      categorySlugParam,
      categories.length,
      brand,
      minPrice,
      maxPrice,
      sort,
      specFilters,
      page,
    ],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadProducts(controller.signal);
    return () => controller.abort();
  }, [loadProducts, attempt]);

  const updateParam = (updates: Record<string, string | null>, resetPage = true) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(updates)) {
      if (v === null || v.trim() === '') {
        next.delete(k);
      } else {
        next.set(k, v.trim());
      }
    }
    if (resetPage) next.delete('page');
    setSearchParams(next);
  };

  const handleCategoryChange = (nextCategoryId: string) => {
    const next = new URLSearchParams(searchParams);
    next.delete('category');
    if (nextCategoryId) next.set('categoryId', nextCategoryId);
    else next.delete('categoryId');
    // Clear dynamic spec.* keys from previous category to prevent invalid filters
    Array.from(next.keys()).forEach((k) => {
      if (k.startsWith('spec.')) next.delete(k);
    });
    next.delete('page');
    setSearchParams(next);
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    updateParam({ q: searchDraft });
  };

  const clearAllFilters = () => {
    setSearchParams(new URLSearchParams());
  };

  // Build active filter chips
  const activeChips: Array<{ key: string; label: string; onRemove: () => void }> = [];
  if (q) {
    activeChips.push({
      key: 'q',
      label: `Từ khóa: "${q}"`,
      onRemove: () => updateParam({ q: null }),
    });
  }
  if (selectedCategory) {
    activeChips.push({
      key: 'category',
      label: `Danh mục: ${selectedCategory.name}`,
      onRemove: () => handleCategoryChange(''),
    });
  }
  if (brand) {
    activeChips.push({
      key: 'brand',
      label: `Hãng: ${brand}`,
      onRemove: () => updateParam({ brand: null }),
    });
  }
  if (minPrice) {
    activeChips.push({
      key: 'minPrice',
      label: `Giá từ ${formatVnd(minPrice)}`,
      onRemove: () => updateParam({ minPrice: null }),
    });
  }
  if (maxPrice) {
    activeChips.push({
      key: 'maxPrice',
      label: `Giá đến ${formatVnd(maxPrice)}`,
      onRemove: () => updateParam({ maxPrice: null }),
    });
  }
  for (const [specKey, specVal] of Object.entries(specFilters)) {
    const def = selectedCategory?.attributes.find((a) => a.key === specKey);
    const displayVal =
      def?.type === 'boolean' ? (specVal === 'true' ? 'Có' : 'Không') : specVal;
    activeChips.push({
      key: `spec.${specKey}`,
      label: `${def?.label ?? specKey}: ${displayVal}${def?.unit ? ` ${def.unit}` : ''}`,
      onRemove: () => updateParam({ [`spec.${specKey}`]: null }),
    });
  }

  const knownBrands = useMemo(() => {
    const set = new Set<string>(['Apple', 'Samsung', 'Xiaomi', 'Anker']);
    products.forEach((p) => {
      if (p.brand) set.add(p.brand);
    });
    return Array.from(set);
  }, [products]);

  const totalPages = Math.max(1, Math.ceil((pageInfo.total || products.length) / PAGE_LIMIT));

  return (
    <div className="sk-gutter-box py-10">
      {demoMode && !ENV_USE_MOCK && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#e8f2fc] px-4 py-2.5 text-xs text-[#0066cc]">
          <span>
            Đang lọc trên <strong>dữ liệu mẫu (Demo)</strong>. Toàn bộ bộ lọc động vẫn hoạt động theo định nghĩa danh mục.
          </span>
          <button
            type="button"
            onClick={() => {
              setDemoMode(false);
              setAttempt((prev) => prev + 1);
            }}
            className="font-semibold underline bg-transparent border-0 text-[#0066cc] cursor-pointer"
          >
            Thử kết nối API thật
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col gap-4 pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="sk-headline">
            {selectedCategory ? selectedCategory.name : 'Tất Cả Sản Phẩm'}
          </h1>
          <p className="mt-2 text-[15px] text-[#6e6e73]">
            {selectedCategory?.description ||
              'Tìm kiếm theo tên, SKU, thương hiệu và thông số kỹ thuật động theo từng danh mục.'}
          </p>
        </div>

        {/* Search & Sort Bar */}
        <div className="flex flex-wrap items-center gap-2.5">
          <form onSubmit={handleSearchSubmit} className="relative flex-1 min-w-[220px] sm:w-72">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-[#86868b]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
              placeholder="Tìm tên sản phẩm, mã SKU…"
              aria-label="Tìm tên sản phẩm hoặc mã SKU"
              className="h-11 w-full rounded-full border border-[#d2d2d7] bg-white pl-10 pr-4 text-sm text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:outline-none"
            />
          </form>

          <select
            aria-label="Sắp xếp sản phẩm"
            value={sort}
            onChange={(e) => updateParam({ sort: e.target.value })}
            className="h-11 rounded-full border border-[#d2d2d7] bg-white px-4 text-sm text-[#1d1d1f] focus:border-[#0071e3] focus:outline-none"
          >
            <option value="newest">Mới nhất</option>
            <option value="price_asc">Giá tăng dần</option>
            <option value="price_desc">Giá giảm dần</option>
            <option value="name_asc">Tên A–Z</option>
          </select>

          <button
            type="button"
            onClick={() => setFiltersOpen((prev) => !prev)}
            aria-expanded={filtersOpen}
            className="sk-btn sk-btn-secondary-neutral h-11"
          >
            <SlidersHorizontal className="size-4" aria-hidden="true" />
            <span>Bộ lọc</span>
          </button>
        </div>
      </div>

      {/* Category Pills Strip */}
      <div className="mb-5 flex flex-wrap gap-2" role="navigation" aria-label="Lọc nhanh danh mục">
        <button
          type="button"
          onClick={() => handleCategoryChange('')}
          className={`sk-btn ${!resolvedCategoryId ? 'sk-btn-neutral' : 'bg-white text-[#1d1d1f] border-[#d2d2d7] hover:bg-[#e8e8ed]'}`}
        >
          Tất cả
        </button>
        {categories.map((cat) => {
          const active = cat._id === resolvedCategoryId;
          return (
            <button
              key={cat._id}
              type="button"
              onClick={() => handleCategoryChange(cat._id)}
              className={`sk-btn ${active ? 'sk-btn-neutral' : 'bg-white text-[#1d1d1f] border-[#d2d2d7] hover:bg-[#e8e8ed]'}`}
            >
              {cat.name}
            </button>
          );
        })}
      </div>

      {/* Expandable Filter Panel (Static + Dynamic Category Specs) */}
      {filtersOpen && (
        <section
          aria-label="Bộ lọc chi tiết"
          className="mb-6 rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {/* Brand */}
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#424245]">
              Thương hiệu
              <select
                value={brand}
                onChange={(e) => updateParam({ brand: e.target.value || null })}
                className="h-11 rounded-xl border border-[#d2d2d7] bg-[#fafafc] px-3 text-sm font-normal text-[#1d1d1f]"
              >
                <option value="">Tất cả thương hiệu</option>
                {knownBrands.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </label>

            {/* Min Price */}
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#424245]">
              Giá tối thiểu (VNĐ)
              <input
                type="number"
                min={0}
                step={500000}
                value={minPrice}
                placeholder="VD: 10000000"
                onChange={(e) => updateParam({ minPrice: e.target.value || null })}
                className="h-11 rounded-xl border border-[#d2d2d7] bg-[#fafafc] px-3 text-sm font-normal text-[#1d1d1f]"
              />
            </label>

            {/* Max Price */}
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#424245]">
              Giá tối đa (VNĐ)
              <input
                type="number"
                min={0}
                step={500000}
                value={maxPrice}
                placeholder="VD: 40000000"
                onChange={(e) => updateParam({ maxPrice: e.target.value || null })}
                className="h-11 rounded-xl border border-[#d2d2d7] bg-[#fafafc] px-3 text-sm font-normal text-[#1d1d1f]"
              />
            </label>

            {/* Dynamic Category Specifications */}
            {filterableAttributes.map((attr) => {
              const paramKey = `spec.${attr.key}`;
              const currentVal = specFilters[attr.key] ?? '';
              const labelText = attr.unit ? `${attr.label} (${attr.unit})` : attr.label;

              if (attr.type === 'boolean') {
                return (
                  <label
                    key={attr.key}
                    className="flex flex-col gap-1.5 text-xs font-semibold text-[#424245]"
                  >
                    {labelText}
                    <select
                      value={currentVal}
                      onChange={(e) => updateParam({ [paramKey]: e.target.value || null })}
                      className="h-11 rounded-xl border border-[#d2d2d7] bg-[#fafafc] px-3 text-sm font-normal text-[#1d1d1f]"
                    >
                      <option value="">Tất cả</option>
                      <option value="true">Có</option>
                      <option value="false">Không</option>
                    </select>
                  </label>
                );
              }

              if ((attr.type === 'enum' || attr.type === 'array') && attr.options && attr.options.length > 0) {
                return (
                  <label
                    key={attr.key}
                    className="flex flex-col gap-1.5 text-xs font-semibold text-[#424245]"
                  >
                    {labelText}
                    <select
                      value={currentVal}
                      onChange={(e) => updateParam({ [paramKey]: e.target.value || null })}
                      className="h-11 rounded-xl border border-[#d2d2d7] bg-[#fafafc] px-3 text-sm font-normal text-[#1d1d1f]"
                    >
                      <option value="">Tất cả</option>
                      {attr.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              }

              if (attr.type === 'number') {
                return (
                  <label
                    key={attr.key}
                    className="flex flex-col gap-1.5 text-xs font-semibold text-[#424245]"
                  >
                    {labelText} (từ)
                    <input
                      type="number"
                      value={currentVal}
                      placeholder={`Tối thiểu (${attr.unit ?? ''})`}
                      onChange={(e) => updateParam({ [paramKey]: e.target.value || null })}
                      className="h-11 rounded-xl border border-[#d2d2d7] bg-[#fafafc] px-3 text-sm font-normal text-[#1d1d1f]"
                    />
                  </label>
                );
              }

              return (
                <label
                  key={attr.key}
                  className="flex flex-col gap-1.5 text-xs font-semibold text-[#424245]"
                >
                  {labelText}
                  <input
                    type="text"
                    value={currentVal}
                    placeholder={`Nhập ${attr.label.toLowerCase()}…`}
                    onChange={(e) => updateParam({ [paramKey]: e.target.value || null })}
                    className="h-11 rounded-xl border border-[#d2d2d7] bg-[#fafafc] px-3 text-sm font-normal text-[#1d1d1f]"
                  />
                </label>
              );
            })}
          </div>
        </section>
      )}

      {/* Active Filter Chips */}
      {activeChips.length > 0 && (
        <div className="mb-6 flex flex-wrap items-center gap-2" aria-label="Bộ lọc đang áp dụng">
          {activeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={chip.onRemove}
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-medium text-[#1d1d1f] shadow-xs border border-[#d2d2d7] hover:bg-[#e8e8ed] cursor-pointer"
            >
              <span>{chip.label}</span>
              <X className="size-3.5 text-[#6e6e73]" aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            onClick={clearAllFilters}
            className="text-xs font-semibold text-[#0066cc] hover:underline bg-transparent border-0 px-2 py-1 cursor-pointer"
          >
            Xóa tất cả
          </button>
        </div>
      )}

      {/* Result Count */}
      {!loading && !error && (
        <p className="mb-4 text-sm text-[#6e6e73]">
          Hiển thị <strong className="text-[#1d1d1f]">{products.length}</strong> /{' '}
          <strong className="text-[#1d1d1f]">{pageInfo.total || products.length}</strong> sản phẩm
        </p>
      )}

      {/* Results Grid / States */}
      {loading ? (
        <PageSkeleton variant="catalog" />
      ) : error ? (
        <ErrorState
          title="Không thể tải danh mục sản phẩm"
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
      ) : products.length === 0 ? (
        <EmptyState
          title="Không tìm thấy sản phẩm phù hợp"
          description="Thử mở rộng khoảng giá, đổi danh mục hoặc xóa một vài bộ lọc kỹ thuật đang áp dụng."
          action={
            activeChips.length > 0 ? (
              <button type="button" onClick={clearAllFilters} className="sk-btn sk-btn-primary">
                Xóa toàn bộ bộ lọc
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="sk-card-grid grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {products.map((product) => (
              <ProductCard key={product._id} product={product} layout="grid" />
            ))}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="mt-10 overflow-hidden rounded-[22px] bg-white shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <PaginationBar
                page={page}
                pageSize={PAGE_LIMIT}
                total={pageInfo.total || products.length}
                hasNext={pageInfo.hasNext}
                unitLabel="sản phẩm"
                className="border-t-0 bg-white"
                onPageChange={(nextPage) => {
                  updateParam({ page: String(nextPage) }, false);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
