import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Code2,
  ExternalLink,
  FileCode2,
  FileText,
  Globe,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, parseApiError } from '../../api/client';
import type {
  ProductDTO,
  ProductSeoDTO,
  SeoAuditDTO,
  SeoConfigDTO,
  SeoPageMetaDTO,
  SeoTitleSeparator,
  UserDTO,
} from '../../contracts/types';
import { hasPermission, ROLE_LABELS } from '../../contracts/permissions';
import { formatDateTimeVN } from '../../contracts/format';
import {
  buildOrganizationJsonLd,
  buildWebSiteJsonLd,
  DEFAULT_SEO_CONFIG,
  useSeoConfig,
} from '../../features/seo/SeoContext';
import { analyzeSeo, generateOptimizedProductSeo } from '../../features/seo/seoAnalyzer';
import { uploadProductImage } from '../../services/imageUpload';
import {
  SeoLengthBar,
  SeoScoreBadge,
  SeoSnippetBox,
} from '../../components/dashboard/SeoSnippetBox';
import {
  ErrorState,
  PageSkeleton,
  PermissionDeniedState,
} from '../../components/store/FeedbackStates';

type SeoTab = 'audit' | 'general' | 'pages' | 'products' | 'schema' | 'technical';

const SEPARATORS: SeoTitleSeparator[] = ['—', '|', '·', '-', '»'];

function cloneSeo(cfg: SeoConfigDTO): SeoConfigDTO {
  return JSON.parse(JSON.stringify(cfg)) as SeoConfigDTO;
}

export function SeoPluginPage() {
  const { user } = useOutletContext<{ user: UserDTO }>();
  const { setSeoConfigLocal } = useSeoConfig();
  const canManage =
    hasPermission(user, 'products:write') ||
    hasPermission(user, 'categories:write') ||
    hasPermission(user, 'users:manage');

  const [tab, setTab] = useState<SeoTab>('audit');
  const [config, setConfig] = useState<SeoConfigDTO>(() => cloneSeo(DEFAULT_SEO_CONFIG));
  const [savedConfig, setSavedConfig] = useState<SeoConfigDTO>(() => cloneSeo(DEFAULT_SEO_CONFIG));
  const [audit, setAudit] = useState<SeoAuditDTO | null>(null);
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Pages tab state
  const [selectedPageKey, setSelectedPageKey] = useState<SeoPageMetaDTO['key']>('home');

  // Products SEO tab state
  const [prodSearch, setProdSearch] = useState('');
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [prodSeoDraft, setProdSeoDraft] = useState<ProductSeoDTO>({});
  const [savingProdSeo, setSavingProdSeo] = useState(false);
  const [bulkOptimizing, setBulkOptimizing] = useState(false);

  // Redirects tab state
  const [redirFrom, setRedirFrom] = useState('');
  const [redirTo, setRedirTo] = useState('');
  const [redirCode, setRedirCode] = useState<301 | 302>(301);

  // Social sameAs draft
  const [sameAsDraft, setSameAsDraft] = useState('');

  // Upload state
  const [uploadingOg, setUploadingOg] = useState(false);
  const ogFileRef = useRef<HTMLInputElement>(null);

  const loadAll = useCallback(async () => {
    if (!canManage) return;
    setLoading(true);
    setError('');
    try {
      const [cfgRes, auditRes, prodRes] = await Promise.all([
        api.get('/seo/config'),
        api.get('/seo/audit').catch(() => null),
        api.get('/products', { params: { limit: 60 } }).catch(() => ({ data: [] })),
      ]);
      const loadedCfg: SeoConfigDTO = cfgRes.data?.data ?? DEFAULT_SEO_CONFIG;
      setConfig(cloneSeo(loadedCfg));
      setSavedConfig(cloneSeo(loadedCfg));
      if (auditRes?.data?.data) {
        setAudit(auditRes.data.data as SeoAuditDTO);
      }
      const prodList: ProductDTO[] = Array.isArray(prodRes.data)
        ? prodRes.data
        : (prodRes.data?.data ?? []);
      setProducts(prodList);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [canManage]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const isDirty = useMemo(() => {
    const strip = (c: SeoConfigDTO) => {
      const copy = { ...c };
      delete copy.updatedAt;
      return JSON.stringify(copy);
    };
    return strip(config) !== strip(savedConfig);
  }, [config, savedConfig]);

  const selectedPage = useMemo(
    () => config.pages.find((p) => p.key === selectedPageKey) ?? config.pages[0],
    [config.pages, selectedPageKey],
  );

  const editingProduct = useMemo(
    () => products.find((p) => p._id === editingProdId) ?? null,
    [products, editingProdId],
  );

  function openProductSeoEditor(prod: ProductDTO) {
    setEditingProdId(prod._id);
    setProdSeoDraft({
      focusKeyword: prod.seo?.focusKeyword ?? '',
      metaTitle: prod.seo?.metaTitle ?? '',
      metaDescription: prod.seo?.metaDescription ?? '',
      ogImage: prod.seo?.ogImage ?? '',
      canonicalUrl: prod.seo?.canonicalUrl ?? '',
      noindex: Boolean(prod.seo?.noindex),
    });
    setTab('products');
  }

  async function handleSaveConfig() {
    if (!config.siteName.trim() || !config.defaultTitle.trim() || !config.defaultDescription.trim()) {
      toast.error('Tên website, Tiêu đề mặc định và Meta Description mặc định là bắt buộc.');
      return;
    }
    setSaving(true);
    try {
      const { data } = await api.patch('/seo/config', config);
      const updated: SeoConfigDTO = data?.data ?? config;
      setConfig(cloneSeo(updated));
      setSavedConfig(cloneSeo(updated));
      setSeoConfigLocal(updated);
      toast.success('Đã lưu cấu hình SEO lên toàn bộ website.');
      // Refresh audit in background
      api
        .get('/seo/audit')
        .then((res) => {
          if (res.data?.data) setAudit(res.data.data as SeoAuditDTO);
        })
        .catch(() => {});
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveProductSeo() {
    if (!editingProduct) return;
    setSavingProdSeo(true);
    try {
      const { data } = await api.patch(`/products/${editingProduct._id}`, {
        seo: {
          focusKeyword: prodSeoDraft.focusKeyword?.trim() || undefined,
          metaTitle: prodSeoDraft.metaTitle?.trim() || undefined,
          metaDescription: prodSeoDraft.metaDescription?.trim() || undefined,
          ogImage: prodSeoDraft.ogImage?.trim() || undefined,
          canonicalUrl: prodSeoDraft.canonicalUrl?.trim() || undefined,
          noindex: Boolean(prodSeoDraft.noindex),
        },
      });
      const updatedProd: ProductDTO = data?.data ?? { ...editingProduct, seo: prodSeoDraft };
      setProducts((prev) => prev.map((p) => (p._id === updatedProd._id ? updatedProd : p)));
      toast.success(`Đã cập nhật SEO cho "${editingProduct.name}".`);
      const auditRes = await api.get('/seo/audit').catch(() => null);
      if (auditRes?.data?.data) setAudit(auditRes.data.data as SeoAuditDTO);
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setSavingProdSeo(false);
    }
  }

  async function handleBulkOptimizeProducts() {
    const targets = products.filter(
      (p) => !p.seo?.focusKeyword || !p.seo?.metaTitle || !p.seo?.metaDescription,
    );
    if (targets.length === 0) {
      toast.info('Tất cả sản phẩm đều đã có dữ liệu SEO.');
      return;
    }
    setBulkOptimizing(true);
    let successCount = 0;
    try {
      for (const prod of targets) {
        const generated = generateOptimizedProductSeo(
          prod,
          config.siteName,
          config.titleSeparator,
        );
        try {
          const { data } = await api.patch(`/products/${prod._id}`, { seo: generated });
          const updated: ProductDTO = data?.data ?? { ...prod, seo: generated };
          setProducts((prev) => prev.map((item) => (item._id === updated._id ? updated : item)));
          successCount += 1;
        } catch {
          // continue remaining
        }
      }
      toast.success(`Đã tự động tối ưu SEO cho ${successCount}/${targets.length} sản phẩm.`);
      const auditRes = await api.get('/seo/audit').catch(() => null);
      if (auditRes?.data?.data) setAudit(auditRes.data.data as SeoAuditDTO);
    } finally {
      setBulkOptimizing(false);
    }
  }

  async function handleUploadOgImage(
    files: FileList | null,
    onDone: (url: string) => void,
  ) {
    if (!files || files.length === 0) return;
    setUploadingOg(true);
    try {
      const res = await uploadProductImage(files[0], 'general');
      onDone(res.url);
      toast.success('Đã tải ảnh Open Graph thành công.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Tải ảnh thất bại.');
    } finally {
      setUploadingOg(false);
      if (ogFileRef.current) ogFileRef.current.value = '';
    }
  }

  function updatePageField(
    key: SeoPageMetaDTO['key'],
    patch: Partial<SeoPageMetaDTO>,
  ) {
    setConfig((prev) => ({
      ...prev,
      pages: prev.pages.map((p) => (p.key === key ? { ...p, ...patch } : p)),
    }));
  }

  function addRedirect() {
    const from = redirFrom.trim();
    const to = redirTo.trim();
    if (!from.startsWith('/')) {
      toast.error('Đường dẫn nguồn phải bắt đầu bằng "/" (VD: /dien-thoai-cu).');
      return;
    }
    if (!(to.startsWith('/') || /^https?:\/\//i.test(to))) {
      toast.error('Đường dẫn đích phải bắt đầu bằng "/" hoặc "https://".');
      return;
    }
    if (from === to) {
      toast.error('Đường dẫn nguồn và đích không được trùng nhau.');
      return;
    }
    setConfig((prev) => ({
      ...prev,
      redirects: [
        ...prev.redirects,
        {
          id: `redir-${Date.now().toString(36)}`,
          fromPath: from,
          toPath: to,
          statusCode: redirCode,
          enabled: true,
        },
      ],
    }));
    setRedirFrom('');
    setRedirTo('');
  }

  const filteredProducts = useMemo(() => {
    const q = prodSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q),
    );
  }, [products, prodSearch]);

  const liveSchemaJson = useMemo(() => {
    const schemas = [buildOrganizationJsonLd(config), buildWebSiteJsonLd(config)];
    return JSON.stringify(schemas, null, 2);
  }, [config]);

  const liveRobotsPreview = useMemo(() => {
    const base = config.siteUrl.replace(/\/+$/, '');
    const lines = ['User-agent: *'];
    if (!config.robotsIndex) {
      lines.push('Disallow: /');
    } else {
      lines.push(
        'Allow: /',
        'Disallow: /dashboard',
        'Disallow: /api',
        'Disallow: /account',
        'Disallow: /cart',
        'Disallow: /checkout',
        'Disallow: /login',
        'Disallow: /signup',
      );
    }
    if (config.robotsTxtExtra?.trim()) {
      lines.push('', '# Custom rules', config.robotsTxtExtra.trim());
    }
    if (config.enableSitemap) {
      lines.push('', `Sitemap: ${base}/sitemap.xml`);
    }
    return lines.join('\n');
  }, [config]);

  if (!canManage) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Không có quyền quản trị SEO"
          description="Chỉ Quản trị viên hoặc Quản lý mới được chỉnh sửa cấu hình SEO toàn trang."
          roleLabel={ROLE_LABELS[user.role] ?? user.role}
        />
      </div>
    );
  }

  if (loading) {
    return (
      <div className="px-4 lg:px-6">
        <PageSkeleton variant="table" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="px-4 lg:px-6">
        <ErrorState title="Không thể tải cấu hình SEO" message={error} onRetry={() => void loadAll()} />
      </div>
    );
  }

  const tabs: Array<{ id: SeoTab; label: string; icon: typeof Activity }> = [
    { id: 'audit', label: 'Tổng quan & Audit', icon: Activity },
    { id: 'general', label: 'Cài đặt Chung', icon: Globe },
    { id: 'pages', label: 'SEO Từng Trang', icon: FileText },
    { id: 'products', label: 'SEO Sản Phẩm', icon: Package },
    { id: 'schema', label: 'Mạng Xã Hội & Schema', icon: Share2 },
    { id: 'technical', label: 'Sitemap, Robots & 301', icon: FileCode2 },
  ];

  return (
    <div className="px-4 lg:px-6 space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#0071e3]">
            Axist SEO Suite · Chuẩn WordPress Yoast / Rank Math
          </p>
          <h1 className="mt-1 text-[28px] font-semibold tracking-tight text-[#1d1d1f]">
            Quản trị & Tối ưu SEO Website
          </h1>
          <p className="text-sm text-[#6e6e73]">
            Quản lý Meta Tags, Google SERP Preview, Schema JSON-LD, XML Sitemap, Robots.txt và kiểm toán SEO sản phẩm.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/sitemap.xml"
            target="_blank"
            rel="noreferrer"
            className="sk-btn sk-btn-secondary-neutral min-h-[42px] no-underline"
          >
            <ExternalLink className="size-4" aria-hidden="true" />
            sitemap.xml
          </a>
          <button
            type="button"
            onClick={() => {
              setConfig(cloneSeo(DEFAULT_SEO_CONFIG));
              toast.info('Đã khôi phục cấu hình SEO mặc định (bấm Lưu để áp dụng).');
            }}
            className="sk-btn sk-btn-secondary-neutral min-h-[42px]"
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            Mặc định
          </button>
          <button
            type="button"
            disabled={saving || !isDirty}
            onClick={() => void handleSaveConfig()}
            className="sk-btn sk-btn-primary min-h-[42px] disabled:opacity-50"
          >
            <Save className="size-4" aria-hidden="true" />
            {saving ? 'Đang lưu...' : isDirty ? 'Lưu cấu hình SEO' : 'Đã đồng bộ'}
          </button>
        </div>
      </div>

      {/* Plugin Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Tính năng SEO Plugin"
        className="flex flex-wrap gap-1.5 rounded-2xl bg-[#e8e8ed] p-1.5"
      >
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold border-0 cursor-pointer transition-colors ${
                active
                  ? 'bg-white text-[#1d1d1f] shadow-xs'
                  : 'bg-transparent text-[#6e6e73] hover:text-[#1d1d1f]'
              }`}
            >
              <Icon className="size-3.5" aria-hidden="true" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* =================================================================
          TAB 1: SITEWIDE SEO AUDIT
         ================================================================= */}
      {tab === 'audit' && audit && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <p className="text-xs font-medium text-[#6e6e73]">Điểm sức khỏe SEO tổng thể</p>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-4xl font-semibold text-[#1d1d1f]">{audit.overallScore}</span>
                <span className="text-sm text-[#6e6e73]">/ 100</span>
                <SeoScoreBadge
                  score={audit.overallScore}
                  status={audit.overallScore >= 80 ? 'good' : audit.overallScore >= 55 ? 'ok' : 'poor'}
                />
              </div>
              {savedConfig.updatedAt && (
                <p className="mt-2 text-[11px] text-[#6e6e73]">
                  Cập nhật cấu hình: {formatDateTimeVN(savedConfig.updatedAt)}
                </p>
              )}
            </div>

            <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <p className="text-xs font-medium text-[#6e6e73]">Sản phẩm đạt chuẩn SEO (≥80đ)</p>
              <p className="mt-2 text-3xl font-semibold text-[#008009]">
                {audit.summary.goodProducts} / {audit.summary.totalProducts}
              </p>
              <p className="mt-1 text-[11px] text-[#6e6e73]">
                Khá: {audit.summary.okProducts} · Cần tối ưu: {audit.summary.poorProducts}
              </p>
            </div>

            <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <p className="text-xs font-medium text-[#6e6e73]">Thiếu Focus Keyword / Meta Desc</p>
              <p className="mt-2 text-3xl font-semibold text-[#b64400]">
                {audit.summary.missingKeyword} / {audit.summary.missingMetaDesc}
              </p>
              <button
                type="button"
                disabled={bulkOptimizing}
                onClick={() => void handleBulkOptimizeProducts()}
                className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#0066cc] hover:underline bg-transparent border-0 p-0 cursor-pointer"
              >
                <Wand2 className="size-3.5" />
                {bulkOptimizing ? 'Đang tự động tối ưu...' : 'Tự động tối ưu tất cả sản phẩm thiếu SEO'}
              </button>
            </div>

            <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <p className="text-xs font-medium text-[#6e6e73]">URL trong XML Sitemap</p>
              <p className="mt-2 text-3xl font-semibold text-[#0071e3]">
                {audit.summary.indexedUrls}
              </p>
              <p className="mt-1 text-[11px] text-[#6e6e73]">
                Tự động cập nhật theo Danh mục & Sản phẩm MongoDB
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            {/* Global SEO Checks */}
            <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4 xl:col-span-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-[#1d1d1f]">Kiểm tra SEO Kỹ thuật</h2>
                <button
                  type="button"
                  onClick={() => void loadAll()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0066cc] bg-transparent border-0 cursor-pointer"
                >
                  <RefreshCw className="size-3.5" />
                  Quét lại
                </button>
              </div>
              <ul className="space-y-3 list-none p-0 m-0">
                {audit.globalChecks.map((chk) => (
                  <li
                    key={chk.id}
                    className="rounded-2xl bg-[#f5f5f7] p-3.5 flex items-start gap-2.5 text-xs"
                  >
                    {chk.status === 'pass' ? (
                      <CheckCircle2 className="size-4 shrink-0 text-[#008009] mt-0.5" />
                    ) : chk.status === 'warn' ? (
                      <AlertTriangle className="size-4 shrink-0 text-[#f56300] mt-0.5" />
                    ) : (
                      <AlertCircle className="size-4 shrink-0 text-[#e30000] mt-0.5" />
                    )}
                    <div>
                      <p className="font-semibold text-[#1d1d1f]">{chk.label}</p>
                      <p className="mt-0.5 text-[#6e6e73]">{chk.detail}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            {/* Product Audit Table */}
            <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4 xl:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-[#1d1d1f]">
                    Kiểm toán SEO theo từng Sản phẩm ({audit.productAudits.length})
                  </h2>
                  <p className="text-xs text-[#6e6e73]">
                    Bấm “Tối ưu” để mở trình biên tập Yoast Snippet ngay cho sản phẩm đó.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={bulkOptimizing}
                  onClick={() => void handleBulkOptimizeProducts()}
                  className="sk-btn sk-btn-secondary py-1.5 px-3 text-xs"
                >
                  <Sparkles className="size-3.5" />
                  {bulkOptimizing ? 'Đang chạy...' : 'Tự động điền SEO mẫu'}
                </button>
              </div>

              <div className="max-h-[420px] overflow-y-auto divide-y divide-[#f5f5f7]">
                {audit.productAudits.map((item) => {
                  const fullProd = products.find((p) => p._id === item._id);
                  return (
                    <div
                      key={item._id}
                      className="py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-[#1d1d1f] truncate">
                            {item.name}
                          </span>
                          <SeoScoreBadge score={item.score} status={item.status} />
                          {item.focusKeyword && (
                            <span className="rounded-full bg-[#e8f2fc] px-2 py-0.5 text-[10px] font-medium text-[#0066cc]">
                              KW: {item.focusKeyword}
                            </span>
                          )}
                        </div>
                        {item.issues.length > 0 ? (
                          <p className="mt-1 text-xs text-[#6e6e73] truncate">
                            {item.issues[0]}
                            {item.issues.length > 1 ? ` (+${item.issues.length - 1} mục khác)` : ''}
                          </p>
                        ) : (
                          <p className="mt-1 text-xs text-[#008009]">
                            Đạt tất cả tiêu chí SEO quan trọng.
                          </p>
                        )}
                      </div>
                      {fullProd && (
                        <button
                          type="button"
                          onClick={() => openProductSeoEditor(fullProd)}
                          className="shrink-0 sk-btn sk-btn-secondary-neutral py-1.5 px-3 text-xs"
                        >
                          Tối ưu SEO
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* =================================================================
          TAB 2: GENERAL & SEARCH APPEARANCE
         ================================================================= */}
      {tab === 'general' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-5 xl:col-span-7">
            <h2 className="text-lg font-semibold text-[#1d1d1f]">
              Hiển thị trên Công cụ Tìm kiếm (Search Appearance)
            </h2>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#424245]">
                  Tên Website (Site Name) *
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={config.siteName}
                  onChange={(e) => setConfig((p) => ({ ...p, siteName: e.target.value }))}
                  className="w-full min-h-[42px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#424245]">
                  Domain chính (Canonical & Sitemap URL) *
                </label>
                <input
                  type="url"
                  value={config.siteUrl}
                  onChange={(e) => setConfig((p) => ({ ...p, siteUrl: e.target.value }))}
                  placeholder="https://axistphonestore.vn"
                  className="w-full min-h-[42px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm font-mono"
                />
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-xs font-semibold text-[#424245]">
                Dấu ngăn cách Tiêu đề (Title Separator — giống Yoast SEO)
              </p>
              <div className="flex flex-wrap gap-2">
                {SEPARATORS.map((sep) => (
                  <button
                    key={sep}
                    type="button"
                    onClick={() => setConfig((p) => ({ ...p, titleSeparator: sep }))}
                    className={`size-10 rounded-xl border text-base font-semibold cursor-pointer ${
                      config.titleSeparator === sep
                        ? 'border-[#0071e3] bg-[#0071e3] text-white'
                        : 'border-[#d2d2d7] bg-[#f5f5f7] text-[#1d1d1f]'
                    }`}
                  >
                    {sep}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <label className="font-semibold text-[#424245]">Tiêu đề SEO mặc định *</label>
                <span className="text-[#6e6e73]">{config.defaultTitle.length}/60 ký tự khuyến nghị</span>
              </div>
              <input
                type="text"
                maxLength={120}
                value={config.defaultTitle}
                onChange={(e) => setConfig((p) => ({ ...p, defaultTitle: e.target.value }))}
                className="w-full min-h-[42px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
              />
              <SeoLengthBar length={config.defaultTitle.length} minGood={35} maxGood={60} maxHard={75} />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <label className="font-semibold text-[#424245]">Meta Description mặc định *</label>
                <span className="text-[#6e6e73]">
                  {config.defaultDescription.length}/160 ký tự khuyến nghị
                </span>
              </div>
              <textarea
                rows={3}
                maxLength={320}
                value={config.defaultDescription}
                onChange={(e) => setConfig((p) => ({ ...p, defaultDescription: e.target.value }))}
                className="w-full rounded-xl border border-[#d2d2d7] bg-white p-3 text-sm"
              />
              <SeoLengthBar
                length={config.defaultDescription.length}
                minGood={120}
                maxGood={160}
                maxHard={190}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#424245]">
                Từ khóa mặc định (phân tách bằng dấu phẩy)
              </label>
              <input
                type="text"
                value={config.defaultKeywords}
                onChange={(e) => setConfig((p) => ({ ...p, defaultKeywords: e.target.value }))}
                className="w-full min-h-[42px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
              />
            </div>

            {/* Webmaster Verification & Global Robots */}
            <div className="rounded-2xl bg-[#f5f5f7] p-4 space-y-4">
              <p className="text-xs font-semibold text-[#1d1d1f]">
                Xác minh Webmaster & Lập chỉ mục toàn trang
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#424245]">
                    Google Search Console Verification Code
                  </label>
                  <input
                    type="text"
                    value={config.googleSiteVerification ?? ''}
                    onChange={(e) =>
                      setConfig((p) => ({ ...p, googleSiteVerification: e.target.value }))
                    }
                    placeholder="VD: xYz123abc..."
                    className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#424245]">
                    Bing Webmaster Verification Code
                  </label>
                  <input
                    type="text"
                    value={config.bingSiteVerification ?? ''}
                    onChange={(e) =>
                      setConfig((p) => ({ ...p, bingSiteVerification: e.target.value }))
                    }
                    placeholder="VD: 123456ABCDEF..."
                    className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-5 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1d1d1f] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.robotsIndex}
                    onChange={(e) => setConfig((p) => ({ ...p, robotsIndex: e.target.checked }))}
                    className="size-4 accent-[#0071e3]"
                  />
                  Cho phép Google lập chỉ mục (<code>index</code>)
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1d1d1f] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.robotsFollow}
                    onChange={(e) => setConfig((p) => ({ ...p, robotsFollow: e.target.checked }))}
                    className="size-4 accent-[#0071e3]"
                  />
                  Cho phép theo dõi liên kết (<code>follow</code>)
                </label>
              </div>
            </div>
          </section>

          <aside className="xl:col-span-5">
            <div className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <SeoSnippetBox
                siteName={config.siteName}
                siteUrl={config.siteUrl}
                path="/"
                title={config.defaultTitle}
                description={config.defaultDescription}
                focusKeyword={config.pages[0]?.focusKeyword}
                ogImage={config.defaultOgImage}
                noindex={!config.robotsIndex}
              />
            </div>
          </aside>
        </div>
      )}

      {/* =================================================================
          TAB 3: PER-PAGE SEO (YOAST SNIPPET EDITOR)
         ================================================================= */}
      {tab === 'pages' && selectedPage && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <aside className="rounded-[28px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-2 xl:col-span-3 h-fit">
            <h2 className="text-sm font-semibold text-[#1d1d1f] mb-3">Chọn Trang cần tối ưu</h2>
            {config.pages.map((pg) => {
              const res = analyzeSeo({
                title: pg.metaTitle,
                description: pg.metaDescription,
                focusKeyword: pg.focusKeyword,
                slugOrPath: pg.path,
                ogImage: pg.ogImage || config.defaultOgImage,
                noindex: pg.noindex,
              });
              const active = pg.key === selectedPage.key;
              return (
                <button
                  key={pg.key}
                  type="button"
                  onClick={() => setSelectedPageKey(pg.key)}
                  className={`w-full rounded-2xl border p-3 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-[#0071e3] bg-[#e8f2fc]/45'
                      : 'border-[#e8e8ed] bg-[#fafafc] hover:border-[#d2d2d7]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#1d1d1f]">{pg.label}</span>
                    <SeoScoreBadge score={res.score} status={res.status} />
                  </div>
                  <code className="mt-1 block text-[11px] text-[#6e6e73]">{pg.path}</code>
                </button>
              );
            })}
          </aside>

          <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-5 xl:col-span-9">
            <SeoSnippetBox
              siteName={config.siteName}
              siteUrl={config.siteUrl}
              path={selectedPage.path}
              title={selectedPage.metaTitle}
              description={selectedPage.metaDescription}
              focusKeyword={selectedPage.focusKeyword}
              ogImage={selectedPage.ogImage || config.defaultOgImage}
              noindex={selectedPage.noindex || !config.robotsIndex}
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#424245]">
                  Từ khóa trọng tâm (Focus Keyword)
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={selectedPage.focusKeyword ?? ''}
                  onChange={(e) =>
                    updatePageField(selectedPage.key, { focusKeyword: e.target.value })
                  }
                  placeholder="VD: smartphone chính hãng"
                  className="w-full min-h-[42px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#424245]">
                  Canonical URL tùy chỉnh (để trống = tự động)
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={selectedPage.canonicalUrl ?? ''}
                  onChange={(e) =>
                    updatePageField(selectedPage.key, {
                      canonicalUrl: e.target.value || undefined,
                    })
                  }
                  placeholder={`${config.siteUrl}${selectedPage.path}`}
                  className="w-full min-h-[42px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs font-mono"
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <label className="font-semibold text-[#424245]">Tiêu đề SEO (Meta Title) *</label>
                <span className="text-[#6e6e73]">{selectedPage.metaTitle.length}/60</span>
              </div>
              <input
                type="text"
                maxLength={120}
                value={selectedPage.metaTitle}
                onChange={(e) => updatePageField(selectedPage.key, { metaTitle: e.target.value })}
                className="w-full min-h-[42px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm font-medium"
              />
              <SeoLengthBar length={selectedPage.metaTitle.length} minGood={35} maxGood={60} maxHard={75} />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <label className="font-semibold text-[#424245]">Meta Description *</label>
                <span className="text-[#6e6e73]">{selectedPage.metaDescription.length}/160</span>
              </div>
              <textarea
                rows={3}
                maxLength={320}
                value={selectedPage.metaDescription}
                onChange={(e) =>
                  updatePageField(selectedPage.key, { metaDescription: e.target.value })
                }
                className="w-full rounded-xl border border-[#d2d2d7] bg-white p-3 text-sm"
              />
              <SeoLengthBar
                length={selectedPage.metaDescription.length}
                minGood={120}
                maxGood={160}
                maxHard={190}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#424245]">
                  Ảnh chia sẻ Open Graph (1200×630 khuyến nghị)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={selectedPage.ogImage ?? ''}
                    onChange={(e) =>
                      updatePageField(selectedPage.key, { ogImage: e.target.value || undefined })
                    }
                    placeholder="/axist-logo.png hoặc https://..."
                    className="w-full min-h-[40px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs font-mono"
                  />
                  <input
                    ref={ogFileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) =>
                      void handleUploadOgImage(e.target.files, (url) =>
                        updatePageField(selectedPage.key, { ogImage: url }),
                      )
                    }
                  />
                  <button
                    type="button"
                    disabled={uploadingOg}
                    onClick={() => ogFileRef.current?.click()}
                    className="shrink-0 inline-flex items-center justify-center min-h-[40px] px-3 rounded-xl border border-[#d2d2d7] bg-white text-xs cursor-pointer"
                  >
                    {uploadingOg ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-end gap-5 pb-2">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1d1d1f] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedPage.noindex)}
                    onChange={(e) =>
                      updatePageField(selectedPage.key, { noindex: e.target.checked })
                    }
                    className="size-4 accent-[#0071e3]"
                  />
                  Ẩn khỏi Google (<code>noindex</code>)
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1d1d1f] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedPage.nofollow)}
                    onChange={(e) =>
                      updatePageField(selectedPage.key, { nofollow: e.target.checked })
                    }
                    className="size-4 accent-[#0071e3]"
                  />
                  Chặn bot theo link (<code>nofollow</code>)
                </label>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* =================================================================
          TAB 4: PER-PRODUCT SEO OPTIMIZER
         ================================================================= */}
      {tab === 'products' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <aside className="rounded-[28px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-3 xl:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#1d1d1f]">
                Sản phẩm ({filteredProducts.length})
              </h2>
              <button
                type="button"
                disabled={bulkOptimizing}
                onClick={() => void handleBulkOptimizeProducts()}
                className="inline-flex items-center gap-1 rounded-full bg-[#e8f2fc] px-3 py-1 text-[11px] font-semibold text-[#0066cc] border-0 cursor-pointer"
              >
                <Wand2 className="size-3" />
                {bulkOptimizing ? 'Đang tối ưu...' : 'Tự động tối ưu hàng loạt'}
              </button>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#6e6e73]" />
              <input
                type="text"
                value={prodSearch}
                onChange={(e) => setProdSearch(e.target.value)}
                placeholder="Tìm tên sản phẩm, thương hiệu, slug..."
                className="w-full min-h-[40px] rounded-full border border-[#d2d2d7] bg-[#f5f5f7] pl-9 pr-3 text-xs"
              />
            </div>

            <div className="max-h-[540px] overflow-y-auto space-y-2 pr-1">
              {filteredProducts.map((prod) => {
                const effTitle = prod.seo?.metaTitle || `${prod.name} — ${config.siteName}`;
                const effDesc =
                  prod.seo?.metaDescription || prod.tagline || prod.description || '';
                const img = prod.seo?.ogImage || prod.variants[0]?.images?.[0];
                const scoreRes = analyzeSeo({
                  title: effTitle,
                  description: effDesc,
                  focusKeyword: prod.seo?.focusKeyword,
                  slugOrPath: `/products/${prod.slug}`,
                  ogImage: img,
                  noindex: prod.seo?.noindex,
                });
                const isSel = editingProdId === prod._id;
                return (
                  <button
                    key={prod._id}
                    type="button"
                    onClick={() => openProductSeoEditor(prod)}
                    className={`w-full rounded-2xl border p-3 text-left transition-colors cursor-pointer ${
                      isSel
                        ? 'border-[#0071e3] bg-[#e8f2fc]/45'
                        : 'border-[#e8e8ed] bg-[#fafafc] hover:border-[#d2d2d7]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-[#1d1d1f]">
                        {prod.name}
                      </span>
                      <SeoScoreBadge score={scoreRes.score} status={scoreRes.status} />
                    </div>
                    <p className="mt-1 truncate text-[11px] text-[#6e6e73]">
                      {prod.seo?.focusKeyword
                        ? `Từ khóa: ${prod.seo.focusKeyword}`
                        : 'Chưa có Focus Keyword'}
                    </p>
                  </button>
                );
              })}
            </div>
          </aside>

          <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] xl:col-span-7">
            {!editingProduct ? (
              <div className="py-20 text-center space-y-2">
                <Package className="mx-auto size-10 text-[#86868b]" />
                <p className="text-sm font-semibold text-[#1d1d1f]">
                  Chọn một sản phẩm ở cột trái để tối ưu SEO
                </p>
                <p className="text-xs text-[#6e6e73]">
                  Chỉnh sửa Từ khóa trọng tâm, Meta Title, Meta Description và xem trước kết quả Google trực tiếp.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e8e8ed] pb-3">
                  <div>
                    <h3 className="text-base font-semibold text-[#1d1d1f]">
                      SEO Sản phẩm: {editingProduct.name}
                    </h3>
                    <code className="text-[11px] text-[#6e6e73]">
                      /products/{editingProduct._id} · slug: {editingProduct.slug}
                    </code>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const auto = generateOptimizedProductSeo(
                          editingProduct,
                          config.siteName,
                          config.titleSeparator,
                        );
                        setProdSeoDraft(auto);
                        toast.info('Đã điền gợi ý chuẩn SEO (bấm Lưu SEO Sản phẩm để áp dụng).');
                      }}
                      className="sk-btn sk-btn-secondary py-1.5 px-3 text-xs"
                    >
                      <Wand2 className="size-3.5" />
                      Gợi ý tự động
                    </button>
                    <button
                      type="button"
                      disabled={savingProdSeo}
                      onClick={() => void handleSaveProductSeo()}
                      className="sk-btn sk-btn-primary py-1.5 px-4 text-xs"
                    >
                      <Save className="size-3.5" />
                      {savingProdSeo ? 'Đang lưu...' : 'Lưu SEO Sản phẩm'}
                    </button>
                  </div>
                </div>

                <SeoSnippetBox
                  siteName={config.siteName}
                  siteUrl={config.siteUrl}
                  path={`/products/${editingProduct.slug}`}
                  title={
                    prodSeoDraft.metaTitle?.trim() ||
                    `${editingProduct.name} Chính Hãng ${config.titleSeparator} ${config.siteName}`
                  }
                  description={
                    prodSeoDraft.metaDescription?.trim() ||
                    editingProduct.tagline ||
                    editingProduct.description ||
                    ''
                  }
                  focusKeyword={prodSeoDraft.focusKeyword}
                  ogImage={
                    prodSeoDraft.ogImage ||
                    editingProduct.variants.find((v) => v.images?.[0])?.images?.[0] ||
                    config.defaultOgImage
                  }
                  noindex={prodSeoDraft.noindex}
                />

                <div className="space-y-4">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#424245]">
                      Từ khóa trọng tâm (Focus Keyword)
                    </label>
                    <input
                      type="text"
                      maxLength={100}
                      value={prodSeoDraft.focusKeyword ?? ''}
                      onChange={(e) =>
                        setProdSeoDraft((p) => ({ ...p, focusKeyword: e.target.value }))
                      }
                      placeholder={`VD: ${editingProduct.name}`}
                      className="w-full min-h-[40px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <label className="font-semibold text-[#424245]">Tiêu đề SEO (Meta Title)</label>
                      <span className="text-[#6e6e73]">
                        {(prodSeoDraft.metaTitle ?? '').length}/60
                      </span>
                    </div>
                    <input
                      type="text"
                      maxLength={120}
                      value={prodSeoDraft.metaTitle ?? ''}
                      onChange={(e) =>
                        setProdSeoDraft((p) => ({ ...p, metaTitle: e.target.value }))
                      }
                      placeholder={`${editingProduct.name} Chính Hãng ${config.titleSeparator} ${config.siteName}`}
                      className="w-full min-h-[40px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                    />
                    <SeoLengthBar
                      length={(prodSeoDraft.metaTitle ?? '').length}
                      minGood={35}
                      maxGood={60}
                      maxHard={75}
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <label className="font-semibold text-[#424245]">Meta Description</label>
                      <span className="text-[#6e6e73]">
                        {(prodSeoDraft.metaDescription ?? '').length}/160
                      </span>
                    </div>
                    <textarea
                      rows={3}
                      maxLength={320}
                      value={prodSeoDraft.metaDescription ?? ''}
                      onChange={(e) =>
                        setProdSeoDraft((p) => ({ ...p, metaDescription: e.target.value }))
                      }
                      placeholder="Viết mô tả sản phẩm 120–160 ký tự chứa từ khóa trọng tâm và ưu điểm nổi bật..."
                      className="w-full rounded-xl border border-[#d2d2d7] bg-white p-3 text-sm"
                    />
                    <SeoLengthBar
                      length={(prodSeoDraft.metaDescription ?? '').length}
                      minGood={120}
                      maxGood={160}
                      maxHard={190}
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#424245]">
                        Ảnh Open Graph riêng (tùy chọn)
                      </label>
                      <input
                        type="text"
                        value={prodSeoDraft.ogImage ?? ''}
                        onChange={(e) =>
                          setProdSeoDraft((p) => ({ ...p, ogImage: e.target.value }))
                        }
                        placeholder="Mặc định lấy ảnh sản phẩm đầu tiên"
                        className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs font-mono"
                      />
                    </div>
                    <div className="flex items-end pb-2">
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1d1d1f] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(prodSeoDraft.noindex)}
                          onChange={(e) =>
                            setProdSeoDraft((p) => ({ ...p, noindex: e.target.checked }))
                          }
                          className="size-4 accent-[#0071e3]"
                        />
                        Ẩn sản phẩm này khỏi Google & Sitemap (<code>noindex</code>)
                      </label>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* =================================================================
          TAB 5: SOCIAL & SCHEMA JSON-LD
         ================================================================= */}
      {tab === 'schema' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-5 xl:col-span-7">
            <h2 className="text-lg font-semibold text-[#1d1d1f]">
              Mạng Xã Hội (Open Graph / Twitter) & Schema.org Organization
            </h2>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#424245]">
                  Ảnh Open Graph mặc định
                </label>
                <input
                  type="text"
                  value={config.defaultOgImage}
                  onChange={(e) => setConfig((p) => ({ ...p, defaultOgImage: e.target.value }))}
                  className="w-full min-h-[40px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#424245]">
                  Kiểu Twitter Card & Handle
                </label>
                <div className="flex gap-2">
                  <select
                    value={config.twitterCard}
                    onChange={(e) =>
                      setConfig((p) => ({
                        ...p,
                        twitterCard: e.target.value as 'summary_large_image' | 'summary',
                      }))
                    }
                    className="min-h-[40px] rounded-xl border border-[#d2d2d7] bg-white px-2.5 text-xs"
                  >
                    <option value="summary_large_image">Ảnh lớn</option>
                    <option value="summary">Tóm tắt</option>
                  </select>
                  <input
                    type="text"
                    value={config.twitterHandle ?? ''}
                    onChange={(e) => setConfig((p) => ({ ...p, twitterHandle: e.target.value }))}
                    placeholder="@axistphonestore"
                    className="w-full min-h-[40px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-[#f5f5f7] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#1d1d1f]">
                  Dữ liệu có cấu trúc Schema.org (JSON-LD)
                </p>
                <div className="flex flex-wrap gap-4">
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.enableOrganizationSchema}
                      onChange={(e) =>
                        setConfig((p) => ({ ...p, enableOrganizationSchema: e.target.checked }))
                      }
                      className="size-4 accent-[#0071e3]"
                    />
                    Organization & WebSite
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.enableProductSchema}
                      onChange={(e) =>
                        setConfig((p) => ({ ...p, enableProductSchema: e.target.checked }))
                      }
                      className="size-4 accent-[#0071e3]"
                    />
                    Product & Offer VND
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#424245]">
                    Tên Doanh nghiệp / Cửa hàng
                  </label>
                  <input
                    type="text"
                    value={config.organization.name}
                    onChange={(e) =>
                      setConfig((p) => ({
                        ...p,
                        organization: { ...p.organization, name: e.target.value },
                      }))
                    }
                    className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#424245]">
                    Tên pháp lý đầy đủ
                  </label>
                  <input
                    type="text"
                    value={config.organization.legalName ?? ''}
                    onChange={(e) =>
                      setConfig((p) => ({
                        ...p,
                        organization: { ...p.organization, legalName: e.target.value },
                      }))
                    }
                    className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#424245]">
                    Hotline
                  </label>
                  <input
                    type="text"
                    value={config.organization.phone ?? ''}
                    onChange={(e) =>
                      setConfig((p) => ({
                        ...p,
                        organization: { ...p.organization, phone: e.target.value },
                      }))
                    }
                    className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#424245]">
                    Email liên hệ
                  </label>
                  <input
                    type="email"
                    value={config.organization.email ?? ''}
                    onChange={(e) =>
                      setConfig((p) => ({
                        ...p,
                        organization: { ...p.organization, email: e.target.value },
                      }))
                    }
                    className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#424245]">
                    Địa chỉ cửa hàng
                  </label>
                  <input
                    type="text"
                    value={config.organization.streetAddress ?? ''}
                    onChange={(e) =>
                      setConfig((p) => ({
                        ...p,
                        organization: { ...p.organization, streetAddress: e.target.value },
                      }))
                    }
                    className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#424245]">
                    Thành phố
                  </label>
                  <input
                    type="text"
                    value={config.organization.city ?? ''}
                    onChange={(e) =>
                      setConfig((p) => ({
                        ...p,
                        organization: { ...p.organization, city: e.target.value },
                      }))
                    }
                    className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#424245]">
                  Liên kết Mạng xã hội chính thức (<code>sameAs</code>)
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={sameAsDraft}
                    onChange={(e) => setSameAsDraft(e.target.value)}
                    placeholder="https://facebook.com/axistphonestore"
                    className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const u = sameAsDraft.trim();
                      if (!/^https?:\/\//i.test(u)) {
                        toast.error('URL mạng xã hội phải bắt đầu bằng https://');
                        return;
                      }
                      if (!config.organization.sameAs.includes(u)) {
                        setConfig((p) => ({
                          ...p,
                          organization: {
                            ...p.organization,
                            sameAs: [...p.organization.sameAs, u],
                          },
                        }));
                      }
                      setSameAsDraft('');
                    }}
                    className="sk-btn sk-btn-secondary py-1.5 px-3 text-xs shrink-0"
                  >
                    <Plus className="size-3.5" />
                    Thêm
                  </button>
                </div>
                {config.organization.sameAs.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {config.organization.sameAs.map((u) => (
                      <span
                        key={u}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white border border-[#d2d2d7] px-2.5 py-1 text-[11px]"
                      >
                        <span className="max-w-[220px] truncate font-mono">{u}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setConfig((p) => ({
                              ...p,
                              organization: {
                                ...p.organization,
                                sameAs: p.organization.sameAs.filter((item) => item !== u),
                              },
                            }))
                          }
                          className="text-[#e30000] bg-transparent border-0 p-0 cursor-pointer"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          <aside className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-3 xl:col-span-5">
            <div className="flex items-center gap-2">
              <Code2 className="size-4 text-[#0071e3]" />
              <h3 className="text-sm font-semibold text-[#1d1d1f]">
                Xem trước JSON-LD xuất ra trình duyệt
              </h3>
            </div>
            <pre className="max-h-[460px] overflow-auto rounded-2xl bg-[#1d1d1f] p-4 text-[11px] leading-relaxed text-[#f5f5f7] font-mono">
              {liveSchemaJson}
            </pre>
          </aside>
        </div>
      )}

      {/* =================================================================
          TAB 6: SITEMAP, ROBOTS.TXT & 301/302 REDIRECT MANAGER
         ================================================================= */}
      {tab === 'technical' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Sitemap & Robots.txt */}
          <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-5 xl:col-span-6">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#1d1d1f]">
                  XML Sitemap & Robots.txt động
                </h2>
                <p className="text-xs text-[#6e6e73]">
                  Tự động đồng bộ danh mục và sản phẩm từ MongoDB cho Googlebot.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.enableSitemap}
                  onChange={(e) => setConfig((p) => ({ ...p, enableSitemap: e.target.checked }))}
                  className="size-4 accent-[#0071e3]"
                />
                Bật XML Sitemap
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <a
                href="/sitemap.xml"
                target="_blank"
                rel="noreferrer"
                className="sk-btn sk-btn-secondary py-1.5 px-3 text-xs no-underline"
              >
                <ExternalLink className="size-3.5" />
                Mở /sitemap.xml
              </a>
              <a
                href="/robots.txt"
                target="_blank"
                rel="noreferrer"
                className="sk-btn sk-btn-secondary-neutral py-1.5 px-3 text-xs no-underline"
              >
                <ExternalLink className="size-3.5" />
                Mở /robots.txt
              </a>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#424245]">
                Quy tắc bổ sung cho <code>robots.txt</code>
              </label>
              <textarea
                rows={4}
                value={config.robotsTxtExtra ?? ''}
                onChange={(e) => setConfig((p) => ({ ...p, robotsTxtExtra: e.target.value }))}
                placeholder={'VD:\nDisallow: /design-system\nCrawl-delay: 2'}
                className="w-full rounded-xl border border-[#d2d2d7] bg-white p-3 text-xs font-mono"
              />
            </div>

            <div>
              <p className="mb-1.5 text-xs font-semibold text-[#424245]">Xem trước robots.txt thực tế</p>
              <pre className="rounded-2xl bg-[#1d1d1f] p-4 text-xs leading-relaxed text-[#f5f5f7] font-mono overflow-x-auto">
                {liveRobotsPreview}
              </pre>
            </div>
          </section>

          {/* 301 / 302 Redirect Manager */}
          <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-5 xl:col-span-6">
            <div>
              <h2 className="text-base font-semibold text-[#1d1d1f]">
                Quản lý Chuyển hướng 301 / 302 (Redirect Manager)
              </h2>
              <p className="text-xs text-[#6e6e73]">
                Bảo toàn thứ hạng SEO khi đổi đường dẫn URL sản phẩm hoặc trang chiến dịch cũ.
              </p>
            </div>

            <div className="rounded-2xl bg-[#f5f5f7] p-4 space-y-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                <input
                  type="text"
                  value={redirFrom}
                  onChange={(e) => setRedirFrom(e.target.value)}
                  placeholder="/duong-dan-cu"
                  className="sm:col-span-5 min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs font-mono"
                />
                <input
                  type="text"
                  value={redirTo}
                  onChange={(e) => setRedirTo(e.target.value)}
                  placeholder="/products hoặc /duong-dan-moi"
                  className="sm:col-span-5 min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs font-mono"
                />
                <select
                  value={redirCode}
                  onChange={(e) => setRedirCode(Number(e.target.value) === 302 ? 302 : 301)}
                  className="sm:col-span-2 min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-2 text-xs font-mono"
                >
                  <option value={301}>301</option>
                  <option value={302}>302</option>
                </select>
              </div>
              <button
                type="button"
                onClick={addRedirect}
                className="sk-btn sk-btn-primary py-1.5 px-4 text-xs"
              >
                <Plus className="size-3.5" />
                Thêm quy tắc chuyển hướng
              </button>
            </div>

            {config.redirects.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#d2d2d7] p-6 text-center text-xs text-[#6e6e73]">
                Chưa có quy tắc chuyển hướng nào.
              </div>
            ) : (
              <div className="space-y-2">
                {config.redirects.map((rule) => (
                  <div
                    key={rule.id}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-[#e8e8ed] bg-[#fafafc] px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                      <span className="rounded-full bg-[#e8f2fc] px-2 py-0.5 text-[10px] font-mono font-semibold text-[#0066cc]">
                        {rule.statusCode}
                      </span>
                      <code className="text-[#1d1d1f] truncate">{rule.fromPath}</code>
                      <ArrowRight className="size-3 text-[#6e6e73] shrink-0" />
                      <code className="text-[#0066cc] truncate">{rule.toPath}</code>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        onChange={(e) =>
                          setConfig((p) => ({
                            ...p,
                            redirects: p.redirects.map((r) =>
                              r.id === rule.id ? { ...r, enabled: e.target.checked } : r,
                            ),
                          }))
                        }
                        title="Bật/tắt quy tắc"
                        className="size-4 accent-[#0071e3]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setConfig((p) => ({
                            ...p,
                            redirects: p.redirects.filter((r) => r.id !== rule.id),
                          }))
                        }
                        className="rounded-lg p-1 text-[#e30000] hover:bg-[#fdecec] bg-transparent border-0 cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
