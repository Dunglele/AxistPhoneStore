import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Cloud,
  ExternalLink,
  Headphones,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, parseApiError } from '../../api/client';
import type { HeroCarouselConfigDTO, UserDTO } from '../../contracts/types';
import { hasPermission, ROLE_LABELS } from '../../contracts/permissions';
import { formatDateTimeVN } from '../../contracts/format';
import {
  fetchUploadStatus,
  isCloudinaryConfigured,
  uploadProductImage,
} from '../../services/imageUpload';
import {
  ErrorState,
  PageSkeleton,
  PermissionDeniedState,
} from '../../components/store/FeedbackStates';
import { StorefrontShelvesEditor } from './StorefrontShelvesEditor';

const DEFAULT_CONFIG: HeroCarouselConfigDTO = {
  mode: 'random',
  images: [],
  imageOpacity: 0.34,
  scrimOpacity: 0.72,
  autoplayMs: 5500,
  heroTitle: 'Cửa Hàng',
  heroSubtitle: 'Cách tốt nhất để chọn mua smartphone chính hãng, minh bạch từng IMEI.',
};

const CURATED_TECH_PRESETS = [
  'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=1800&q=80',
  'https://images.unsplash.com/photo-1556656793-08538906a9f8?auto=format&fit=crop&w=1800&q=80',
  'https://images.unsplash.com/photo-1519389950473-47ba0277781c?auto=format&fit=crop&w=1800&q=80',
  'https://images.unsplash.com/photo-1491933382434-500287f9b54b?auto=format&fit=crop&w=1800&q=80',
];

const OPACITY_PRESETS: Array<{ label: string; imageOpacity: number; scrimOpacity: number }> = [
  { label: 'Tinh tế (Mặc định)', imageOpacity: 0.34, scrimOpacity: 0.72 },
  { label: 'Rõ ảnh hơn', imageOpacity: 0.55, scrimOpacity: 0.55 },
  { label: 'Nổi bật đậm', imageOpacity: 0.78, scrimOpacity: 0.38 },
  { label: 'Tối giản siêu nhẹ', imageOpacity: 0.18, scrimOpacity: 0.84 },
];

function isValidUrlInput(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') || trimmed.startsWith('data:image/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function buildRandomSlides(seed: number): string[] {
  return [0, 1, 2, 3].map(
    (idx) => `https://picsum.photos/seed/axist-preview-${seed + idx}/1600/720`,
  );
}

export function StorefrontSettingsPage() {
  const { user } = useOutletContext<{ user: UserDTO }>();
  const canManage =
    hasPermission(user, 'products:write') ||
    hasPermission(user, 'categories:write') ||
    hasPermission(user, 'users:manage');

  const [config, setConfig] = useState<HeroCarouselConfigDTO>(DEFAULT_CONFIG);
  const [savedConfig, setSavedConfig] = useState<HeroCarouselConfigDTO>(DEFAULT_CONFIG);
  const [activeTab, setActiveTab] = useState<'shelves' | 'hero'>('shelves');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Image adder state (2 modes: URL paste or Cloudinary-ready upload)
  const [inputMode, setInputMode] = useState<'url' | 'upload'>('url');
  const [urlDraft, setUrlDraft] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Live preview carousel state
  const [previewSeed, setPreviewSeed] = useState(() => Math.floor(Math.random() * 9000) + 100);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [previewPaused, setPreviewPaused] = useState(false);
  const [previewFallbacks, setPreviewFallbacks] = useState<Record<number, boolean>>({});

  const [cloudinaryReady, setCloudinaryReady] = useState(() => isCloudinaryConfigured());

  useEffect(() => {
    let active = true;
    void fetchUploadStatus().then((st) => {
      if (active) setCloudinaryReady(st.configured);
    });
    return () => {
      active = false;
    };
  }, []);

  const loadConfig = useCallback(async () => {
    if (!canManage) return;
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/storefront/hero');
      const cfg: HeroCarouselConfigDTO = {
        mode: data?.data?.mode === 'custom' ? 'custom' : 'random',
        images: Array.isArray(data?.data?.images) ? data.data.images : [],
        imageOpacity:
          typeof data?.data?.imageOpacity === 'number'
            ? data.data.imageOpacity
            : DEFAULT_CONFIG.imageOpacity,
        scrimOpacity:
          typeof data?.data?.scrimOpacity === 'number'
            ? data.data.scrimOpacity
            : DEFAULT_CONFIG.scrimOpacity,
        autoplayMs:
          typeof data?.data?.autoplayMs === 'number'
            ? data.data.autoplayMs
            : DEFAULT_CONFIG.autoplayMs,
        heroTitle:
          typeof data?.data?.heroTitle === 'string' && data.data.heroTitle.trim()
            ? data.data.heroTitle
            : DEFAULT_CONFIG.heroTitle,
        heroSubtitle:
          typeof data?.data?.heroSubtitle === 'string' && data.data.heroSubtitle.trim()
            ? data.data.heroSubtitle
            : DEFAULT_CONFIG.heroSubtitle,
        updatedAt: data?.data?.updatedAt,
      };
      setConfig(cfg);
      setSavedConfig(cfg);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [canManage]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const previewSlides = useMemo(() => {
    if (config.mode === 'custom' && config.images.length > 0) {
      return config.images;
    }
    return buildRandomSlides(previewSeed);
  }, [config.mode, config.images, previewSeed]);

  useEffect(() => {
    setPreviewIndex((prev) => (prev >= previewSlides.length ? 0 : prev));
  }, [previewSlides.length]);

  useEffect(() => {
    if (previewPaused || previewSlides.length <= 1) return;
    const timer = window.setInterval(() => {
      setPreviewIndex((prev) => (prev + 1) % previewSlides.length);
    }, config.autoplayMs);
    return () => window.clearInterval(timer);
  }, [previewPaused, previewSlides.length, config.autoplayMs]);

  const isDirty = useMemo(() => {
    return (
      config.mode !== savedConfig.mode ||
      config.imageOpacity !== savedConfig.imageOpacity ||
      config.scrimOpacity !== savedConfig.scrimOpacity ||
      config.autoplayMs !== savedConfig.autoplayMs ||
      (config.heroTitle ?? '') !== (savedConfig.heroTitle ?? '') ||
      (config.heroSubtitle ?? '') !== (savedConfig.heroSubtitle ?? '') ||
      JSON.stringify(config.images) !== JSON.stringify(savedConfig.images)
    );
  }, [config, savedConfig]);

  const lowContrastRisk = config.imageOpacity >= 0.7 && config.scrimOpacity <= 0.3;

  function addImageUrls(rawLines: string[]) {
    const merged = [...config.images];
    let added = 0;
    for (const raw of rawLines) {
      const cleaned = raw.trim();
      if (!cleaned) continue;
      if (merged.length >= 10) {
        toast.warning('Tối đa 10 ảnh trong carousel Hero.');
        break;
      }
      if (!merged.includes(cleaned)) {
        merged.push(cleaned);
        added += 1;
      }
    }
    if (added > 0) {
      setConfig((prev) => ({ ...prev, mode: 'custom', images: merged }));
      setPreviewIndex(merged.length - 1);
      toast.success(`Đã thêm ${added} ảnh vào Hero Carousel.`);
    } else {
      toast.info('Ảnh này đã tồn tại trong danh sách.');
    }
  }

  function handleAddPastedUrls() {
    const lines = urlDraft
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      setUrlError('Vui lòng dán ít nhất 1 đường dẫn ảnh hợp lệ (https://...).');
      return;
    }
    const invalid = lines.find((l) => !isValidUrlInput(l));
    if (invalid) {
      setUrlError(`Link ảnh không hợp lệ: "${invalid.slice(0, 60)}"`);
      return;
    }
    setUrlError(null);
    setUrlDraft('');
    addImageUrls(lines);
  }

  async function handleUploadFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    const remainingSlots = Math.max(0, 10 - config.images.length);
    if (remainingSlots === 0) {
      toast.warning('Carousel đã đủ tối đa 10 ảnh. Hãy xóa bớt trước khi tải thêm.');
      return;
    }

    setUploading(true);
    try {
      const uploadedUrls: string[] = [];
      for (const file of files.slice(0, remainingSlots)) {
        const res = await uploadProductImage(file, 'hero');
        uploadedUrls.push(res.url);
      }
      addImageUrls(uploadedUrls);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Tải ảnh thất bại.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  function moveImage(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= config.images.length) return;
    const next = [...config.images];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setConfig((prev) => ({ ...prev, images: next }));
    setPreviewIndex(target);
  }

  function removeImage(index: number) {
    const next = config.images.filter((_, idx) => idx !== index);
    setConfig((prev) => ({
      ...prev,
      images: next,
      mode: next.length === 0 ? 'random' : prev.mode,
    }));
  }

  async function handleSave() {
    if (config.mode === 'custom' && config.images.length === 0) {
      toast.error('Cần tối thiểu 1 ảnh khi chọn chế độ Ảnh tùy chỉnh.');
      return;
    }
    const cleanTitle = (config.heroTitle ?? '').trim();
    const cleanSub = (config.heroSubtitle ?? '').trim();
    if (!cleanTitle) {
      toast.error('Tiêu đề chính Hero không được để trống.');
      return;
    }
    if (!cleanSub) {
      toast.error('Mô tả phụ Hero không được để trống.');
      return;
    }
    setSaving(true);
    try {
      const { data } = await api.patch('/storefront/hero', {
        mode: config.mode,
        images: config.images,
        imageOpacity: config.imageOpacity,
        scrimOpacity: config.scrimOpacity,
        autoplayMs: config.autoplayMs,
        heroTitle: cleanTitle,
        heroSubtitle: cleanSub,
      });
      const updated: HeroCarouselConfigDTO = data?.data ?? config;
      setConfig(updated);
      setSavedConfig(updated);
      toast.success('Đã lưu cấu hình Hero Carousel & độ trong suốt lên trang chủ.');
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setSaving(false);
    }
  }

  if (!canManage) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Không có quyền cấu hình Giao diện Trang chủ"
          description="Chỉ Quản trị viên hoặc Quản lý mới được chỉnh sửa ảnh Hero Carousel và độ trong suốt nền trang chủ."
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
        <ErrorState
          title="Không thể tải cấu hình Hero Carousel"
          message={error}
          onRetry={() => void loadConfig()}
        />
      </div>
    );
  }

  const scrimEdge = Math.min(0.98, Math.round(config.scrimOpacity * 1.16 * 100) / 100);
  const scrimCenter = Math.round(config.scrimOpacity * 0.78 * 100) / 100;
  const scrimTop = Math.round(config.scrimOpacity * 0.62 * 100) / 100;
  const scrimMid = config.scrimOpacity;

  return (
    <div className="px-4 lg:px-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#0071e3]">
            Quản trị Storefront · Cấu hình trực tiếp
          </p>
          <h1 className="mt-1 text-[28px] font-semibold tracking-tight text-[#1d1d1f]">
            Giao diện Trang chủ & Kệ (sk-shelf)
          </h1>
          <p className="text-sm text-[#6e6e73]">
            Tùy biến toàn bộ các section kệ <code>sk-shelf</code>, ảnh nền Hero Carousel và độ trong suốt trực tiếp.
          </p>
        </div>

        {/* Section Switcher Tabs */}
        <div
          role="tablist"
          aria-label="Khu vực cấu hình Storefront"
          className="inline-flex rounded-full bg-[#e8e8ed] p-1 self-start sm:self-center"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'shelves'}
            onClick={() => setActiveTab('shelves')}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold border-0 cursor-pointer transition-colors ${
              activeTab === 'shelves'
                ? 'bg-white text-[#1d1d1f] shadow-xs'
                : 'bg-transparent text-[#6e6e73] hover:text-[#1d1d1f]'
            }`}
          >
            <Layers className="size-3.5" aria-hidden="true" />
            Các Section Kệ (sk-shelf)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'hero'}
            onClick={() => setActiveTab('hero')}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold border-0 cursor-pointer transition-colors ${
              activeTab === 'hero'
                ? 'bg-white text-[#1d1d1f] shadow-xs'
                : 'bg-transparent text-[#6e6e73] hover:text-[#1d1d1f]'
            }`}
          >
            <ImageIcon className="size-3.5" aria-hidden="true" />
            Hero Carousel & Độ mờ
          </button>
        </div>
      </div>

      {activeTab === 'shelves' ? (
        <StorefrontShelvesEditor />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Link to="/" target="_blank" className="sk-btn sk-btn-secondary-neutral min-h-[44px] no-underline">
              <ExternalLink className="size-4" aria-hidden="true" />
              Xem Trang chủ
            </Link>
            <button
              type="button"
              onClick={() => {
                setConfig(DEFAULT_CONFIG);
                toast.info('Đã khôi phục thông số mặc định (bấm Lưu để áp dụng).');
              }}
              className="sk-btn sk-btn-secondary-neutral min-h-[44px]"
            >
              <RotateCcw className="size-4" aria-hidden="true" />
              Mặc định
            </button>
            <button
              type="button"
              disabled={saving || !isDirty}
              onClick={() => void handleSave()}
              className="sk-btn sk-btn-primary min-h-[44px] disabled:opacity-50"
            >
              <Save className="size-4" aria-hidden="true" />
              {saving ? 'Đang lưu...' : isDirty ? 'Lưu lên Trang chủ' : 'Đã đồng bộ'}
            </button>
          </div>

      {/* LIVE INTERACTIVE PREVIEW */}
      <section
        aria-label="Xem trước trực tiếp Hero Carousel"
        className="rounded-[28px] bg-white p-4 sm:p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex size-2.5 rounded-full bg-[#008009]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[#1d1d1f]">
              Xem trước trực tiếp SK-Store Hero
            </h2>
            <span className="rounded-full bg-[#f5f5f7] px-2.5 py-0.5 text-[11px] font-medium text-[#6e6e73]">
              Ảnh: {Math.round(config.imageOpacity * 100)}% · Lớp mờ chữ: {Math.round(config.scrimOpacity * 100)}%
            </span>
          </div>
          {savedConfig.updatedAt && (
            <span className="text-[11px] text-[#6e6e73]">
              Cập nhật lần cuối: {formatDateTimeVN(savedConfig.updatedAt)}
            </span>
          )}
        </div>

        <div
          className="sk-store-hero-wrap rounded-[22px] border border-[#e8e8ed]"
          style={
            {
              '--hero-image-opacity': String(config.imageOpacity),
              '--hero-scrim-edge': String(scrimEdge),
              '--hero-scrim-center': String(scrimCenter),
              '--hero-scrim-top': String(scrimTop),
              '--hero-scrim-mid': String(scrimMid),
            } as React.CSSProperties
          }
        >
          <div className="sk-hero-carousel-bg" aria-hidden="true">
            {previewSlides.map((url, idx) => {
              const src = previewFallbacks[idx]
                ? CURATED_TECH_PRESETS[idx % CURATED_TECH_PRESETS.length]
                : url;
              return (
                <img
                  key={`${config.mode}-${previewSeed}-${idx}-${url.slice(0, 32)}`}
                  src={src}
                  alt=""
                  className={`sk-hero-carousel-slide ${idx === previewIndex ? 'is-active' : ''}`}
                  onError={() =>
                    setPreviewFallbacks((prev) => ({
                      ...prev,
                      [idx]: true,
                    }))
                  }
                />
              );
            })}
          </div>
          <div className="sk-hero-carousel-scrim" aria-hidden="true" />

          <div className="relative z-[2] px-6 py-12 sm:px-10 sm:py-16 flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
            <div>
              <p className="text-5xl sm:text-6xl font-semibold tracking-tight text-[#1d1d1f]">
                {config.heroTitle || DEFAULT_CONFIG.heroTitle}
              </p>
            </div>
            <div className="max-w-sm md:text-right flex flex-col md:items-end">
              <p className="text-lg sm:text-xl font-semibold leading-snug text-[#1d1d1f]">
                {config.heroSubtitle || DEFAULT_CONFIG.heroSubtitle}
              </p>
              <div className="mt-3 flex items-center gap-2.5">
                <span className="flex size-8 items-center justify-center rounded-full bg-white text-[#1d1d1f] shadow-xs">
                  <Headphones className="size-4" aria-hidden="true" />
                </span>
                <div className="text-left">
                  <p className="text-[11px] font-semibold text-[#1d1d1f]">Cần trợ giúp chọn máy?</p>
                  <span className="text-[11px] inline-flex items-center gap-0.5 text-[#0066cc]">
                    Kết nối với Chuyên Gia
                    <ArrowUpRight className="size-3" aria-hidden="true" />
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="relative z-[3] px-6 pb-4 flex items-center justify-end gap-2">
            {previewSlides.map((_, idx) => (
              <button
                key={`dot-${idx}`}
                type="button"
                aria-label={`Xem slide ${idx + 1}`}
                onClick={() => setPreviewIndex(idx)}
                className={`sk-hero-dot ${idx === previewIndex ? 'is-active' : ''}`}
              />
            ))}
            <button
              type="button"
              onClick={() => setPreviewPaused((p) => !p)}
              className="sk-hero-ctrl-btn"
              aria-label={previewPaused ? 'Tiếp tục xem trước' : 'Tạm dừng xem trước'}
            >
              {previewPaused ? <Play className="size-3" /> : <Pause className="size-3" />}
            </button>
            {config.mode === 'random' && (
              <button
                type="button"
                onClick={() => {
                  setPreviewFallbacks({});
                  setPreviewSeed((s) => s + Math.floor(Math.random() * 500) + 7);
                  setPreviewIndex(0);
                }}
                className="sk-hero-ctrl-btn"
              >
                <Shuffle className="size-3" aria-hidden="true" />
                Thử ảnh ngẫu nhiên khác
              </button>
            )}
          </div>
        </div>
      </section>

      {/* CONTROLS GRID */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Opacity & Playback Controls */}
        <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-5 xl:col-span-5">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-2xl bg-[#e8f2fc] text-[#0071e3]">
              <SlidersHorizontal className="size-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-lg font-semibold text-[#1d1d1f]">Độ trong suốt & Chuyển động</h2>
              <p className="text-xs text-[#6e6e73]">
                Kéo thanh trượt để tinh chỉnh độ nổi bật của ảnh nền và độ rõ chữ trên Hero.
              </p>
            </div>
          </div>

          {/* Hero Title & Subtitle Copy Editor */}
          <div className="space-y-3 rounded-2xl bg-[#f5f5f7] p-4">
            <p className="text-xs font-semibold text-[#1d1d1f]">Nội dung chữ trên Hero</p>
            <div>
              <div className="mb-1 flex items-center justify-between text-[11px] text-[#6e6e73]">
                <label htmlFor="hero-heading-input" className="font-medium text-[#424245]">
                  Tiêu đề chính (<code>#store-hero-heading</code>) *
                </label>
                <span>{(config.heroTitle ?? '').length}/80</span>
              </div>
              <input
                id="hero-heading-input"
                type="text"
                maxLength={80}
                value={config.heroTitle ?? ''}
                onChange={(e) => setConfig((prev) => ({ ...prev, heroTitle: e.target.value }))}
                placeholder="VD: Cửa Hàng"
                className="w-full min-h-[42px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm font-semibold text-[#1d1d1f]"
              />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between text-[11px] text-[#6e6e73]">
                <label htmlFor="hero-sub-input" className="font-medium text-[#424245]">
                  Mô tả phụ (<code>.sk-hero-sub</code>) *
                </label>
                <span>{(config.heroSubtitle ?? '').length}/220</span>
              </div>
              <textarea
                id="hero-sub-input"
                rows={2}
                maxLength={220}
                value={config.heroSubtitle ?? ''}
                onChange={(e) => setConfig((prev) => ({ ...prev, heroSubtitle: e.target.value }))}
                placeholder="VD: Cách tốt nhất để chọn mua smartphone chính hãng, minh bạch từng IMEI."
                className="w-full rounded-xl border border-[#d2d2d7] bg-white p-2.5 text-sm text-[#1d1d1f]"
              />
            </div>
          </div>

          {/* Quick Presets */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#424245]">Bộ preset nhanh</p>
            <div className="flex flex-wrap gap-2">
              {OPACITY_PRESETS.map((preset) => {
                const active =
                  Math.abs(config.imageOpacity - preset.imageOpacity) < 0.02 &&
                  Math.abs(config.scrimOpacity - preset.scrimOpacity) < 0.02;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        imageOpacity: preset.imageOpacity,
                        scrimOpacity: preset.scrimOpacity,
                      }))
                    }
                    className={`rounded-full px-3 py-1.5 text-xs font-medium border cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#1d1d1f] text-white border-[#1d1d1f]'
                        : 'bg-[#f5f5f7] text-[#424245] border-transparent hover:bg-[#e8e8ed]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Slider 1: Image Opacity */}
          <div className="space-y-2 rounded-2xl bg-[#f5f5f7] p-4">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="hero-img-opacity" className="font-semibold text-[#1d1d1f]">
                Độ hiển thị ảnh nền (Image Opacity)
              </label>
              <span className="font-mono font-semibold text-[#0071e3]">
                {Math.round(config.imageOpacity * 100)}%
              </span>
            </div>
            <input
              id="hero-img-opacity"
              type="range"
              min={5}
              max={100}
              step={1}
              value={Math.round(config.imageOpacity * 100)}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  imageOpacity: Number(e.target.value) / 100,
                }))
              }
              className="w-full accent-[#0071e3] cursor-pointer"
            />
            <div className="flex justify-between text-[11px] text-[#6e6e73]">
              <span>5% (Rất mờ)</span>
              <span>34% (Chuẩn StoreKit)</span>
              <span>100% (Nguyên bản)</span>
            </div>
          </div>

          {/* Slider 2: Scrim Overlay Opacity */}
          <div className="space-y-2 rounded-2xl bg-[#f5f5f7] p-4">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="hero-scrim-opacity" className="font-semibold text-[#1d1d1f]">
                Độ phủ lớp sương mờ chữ (Scrim Opacity)
              </label>
              <span className="font-mono font-semibold text-[#0071e3]">
                {Math.round(config.scrimOpacity * 100)}%
              </span>
            </div>
            <input
              id="hero-scrim-opacity"
              type="range"
              min={0}
              max={95}
              step={1}
              value={Math.round(config.scrimOpacity * 100)}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  scrimOpacity: Number(e.target.value) / 100,
                }))
              }
              className="w-full accent-[#0071e3] cursor-pointer"
            />
            <div className="flex justify-between text-[11px] text-[#6e6e73]">
              <span>0% (Trong suốt hoàn toàn)</span>
              <span>72% (Cân bằng)</span>
              <span>95% (Phủ sáng mạnh)</span>
            </div>
          </div>

          {lowContrastRisk && (
            <div className="rounded-2xl bg-[#fff4eb] border border-[#f56300]/30 px-4 py-3 flex items-start gap-2.5 text-xs text-[#b64400]">
              <AlertTriangle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">
                <strong>Lưu ý tương phản chữ:</strong> Độ hiển thị ảnh nền đang cao trong khi lớp phủ chữ thấp — có thể làm giảm độ dễ đọc của tiêu đề <em>Cửa Hàng</em> với ảnh tối màu.
              </p>
            </div>
          )}

          {/* Slider 3: Autoplay Speed */}
          <div className="space-y-2 rounded-2xl bg-[#f5f5f7] p-4">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="hero-autoplay" className="font-semibold text-[#1d1d1f]">
                Thời gian tự chuyển slide
              </label>
              <span className="font-mono font-semibold text-[#1d1d1f]">
                {(config.autoplayMs / 1000).toFixed(1)} giây
              </span>
            </div>
            <input
              id="hero-autoplay"
              type="range"
              min={2500}
              max={15000}
              step={500}
              value={config.autoplayMs}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  autoplayMs: Number(e.target.value),
                }))
              }
              className="w-full accent-[#0071e3] cursor-pointer"
            />
            <div className="flex justify-between text-[11px] text-[#6e6e73]">
              <span>2.5s (Nhanh)</span>
              <span>5.5s (Mặc định)</span>
              <span>15s (Chậm)</span>
            </div>
          </div>
        </section>

        {/* Right: Carousel Source & Images Manager */}
        <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-5 xl:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-2xl bg-[#f2ecfb] text-[#5c2d91]">
                <ImageIcon className="size-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-lg font-semibold text-[#1d1d1f]">Nguồn ảnh Hero Carousel</h2>
                <p className="text-xs text-[#6e6e73]">
                  Chọn dùng ảnh ngẫu nhiên tự động hoặc quản lý danh sách ảnh banner riêng (tối đa 10 ảnh).
                </p>
              </div>
            </div>

            {/* Mode Segmented Toggle */}
            <div role="radiogroup" aria-label="Chế độ nguồn ảnh" className="inline-flex rounded-full bg-[#f5f5f7] p-1">
              <button
                type="button"
                role="radio"
                aria-checked={config.mode === 'random'}
                onClick={() => setConfig((prev) => ({ ...prev, mode: 'random' }))}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                  config.mode === 'random'
                    ? 'bg-white text-[#1d1d1f] shadow-xs'
                    : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                }`}
              >
                Ảnh ngẫu nhiên
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={config.mode === 'custom'}
                onClick={() => setConfig((prev) => ({ ...prev, mode: 'custom' }))}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                  config.mode === 'custom'
                    ? 'bg-white text-[#1d1d1f] shadow-xs'
                    : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                }`}
              >
                Ảnh tùy chỉnh ({config.images.length})
              </button>
            </div>
          </div>

          {/* Quick-add preset buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => addImageUrls(CURATED_TECH_PRESETS)}
              className="sk-btn sk-btn-secondary py-1.5 px-3 text-xs"
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
              Thêm 4 ảnh công nghệ mẫu (Unsplash)
            </button>
            <button
              type="button"
              onClick={() => {
                const randSeed = Math.floor(Math.random() * 90000) + 1000;
                addImageUrls([`https://picsum.photos/seed/axist-banner-${randSeed}/1600/720`]);
              }}
              className="sk-btn sk-btn-secondary-neutral py-1.5 px-3 text-xs"
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              Thêm 1 ảnh ngẫu nhiên (Picsum)
            </button>
          </div>

          {/* Dual-mode Adder (Paste URL or Upload Cloudinary-ready) */}
          <div className="rounded-2xl border border-[#e8e8ed] bg-[#fafafc] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-full bg-[#e8e8ed] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setInputMode('url')}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium cursor-pointer ${
                    inputMode === 'url' ? 'bg-white text-[#1d1d1f] shadow-2xs' : 'text-[#6e6e73]'
                  }`}
                >
                  <Link2 className="size-3.5" aria-hidden="true" />
                  1. Dán link ảnh
                </button>
                <button
                  type="button"
                  onClick={() => setInputMode('upload')}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium cursor-pointer ${
                    inputMode === 'upload' ? 'bg-white text-[#1d1d1f] shadow-2xs' : 'text-[#6e6e73]'
                  }`}
                >
                  <Upload className="size-3.5" aria-hidden="true" />
                  2. Tải ảnh lên
                </button>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] text-[#6e6e73]">
                <Cloud className="size-3.5 text-[#0071e3]" aria-hidden="true" />
                {cloudinaryReady ? 'Cloudinary đã kết nối' : 'Sẵn sàng Cloudinary (tối ưu cục bộ)'}
              </span>
            </div>

            {inputMode === 'url' ? (
              <div className="space-y-2">
                <textarea
                  rows={2}
                  value={urlDraft}
                  onChange={(e) => {
                    setUrlDraft(e.target.value);
                    if (urlError) setUrlError(null);
                  }}
                  placeholder="Dán 1 hoặc nhiều link ảnh (mỗi dòng 1 link https://...)"
                  className="w-full rounded-xl border border-[#d2d2d7] bg-white p-3 text-xs font-mono"
                />
                {urlError && <p className="text-xs text-[#e30000]">{urlError}</p>}
                <button
                  type="button"
                  onClick={handleAddPastedUrls}
                  className="sk-btn sk-btn-primary py-2 px-4 text-xs"
                >
                  Thêm vào Carousel
                </button>
              </div>
            ) : (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  void handleUploadFiles(e.dataTransfer.files);
                }}
                className={`rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
                  dragOver
                    ? 'border-[#0071e3] bg-[#e8f2fc]/60'
                    : 'border-[#d2d2d7] bg-white hover:border-[#0071e3]/60'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                  multiple
                  className="hidden"
                  onChange={(e) => void handleUploadFiles(e.target.files)}
                />
                <Upload className="mx-auto size-6 text-[#0071e3] mb-2" aria-hidden="true" />
                <p className="text-xs font-semibold text-[#1d1d1f]">
                  Kéo thả ảnh banner (khuyến nghị 1600×720) hoặc bấm chọn file
                </p>
                <p className="mt-1 text-[11px] text-[#6e6e73]">
                  Hỗ trợ JPG, PNG, WebP, AVIF (tối đa 8MB/ảnh · tổng 10 slide)
                </p>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-3 sk-btn sk-btn-secondary py-1.5 px-4 text-xs"
                >
                  {uploading ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                      Đang xử lý ảnh...
                    </>
                  ) : (
                    'Chọn ảnh từ máy tính'
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Slide Thumbnail Gallery */}
          {config.images.length === 0 ? (
            <div className="rounded-2xl bg-[#f5f5f7] p-6 text-center text-xs text-[#6e6e73]">
              Chưa có ảnh tùy chỉnh nào. Trang chủ hiện đang dùng ảnh ngẫu nhiên (Picsum Photos + Unsplash fallback). Bạn vẫn có thể lưu thay đổi <strong>Độ trong suốt</strong> ngay cả ở chế độ ảnh ngẫu nhiên.
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs text-[#6e6e73]">
                <span>
                  Danh sách slide tùy chỉnh ({config.images.length}/10) — bấm vào ảnh để xem trước trên Hero
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setConfig((prev) => ({ ...prev, images: [], mode: 'random' }))
                  }
                  className="text-xs font-medium text-[#e30000] hover:underline bg-transparent border-0 cursor-pointer"
                >
                  Xóa tất cả
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {config.images.map((url, idx) => {
                  const isCurrent = config.mode === 'custom' && idx === previewIndex;
                  return (
                    <div
                      key={`${idx}-${url.slice(0, 32)}`}
                      className={`group rounded-2xl border p-2.5 transition-colors ${
                        isCurrent
                          ? 'border-[#0071e3] bg-[#e8f2fc]/40'
                          : 'border-[#e8e8ed] bg-white hover:border-[#d2d2d7]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setConfig((prev) => ({ ...prev, mode: 'custom' }));
                          setPreviewIndex(idx);
                        }}
                        className="relative block w-full aspect-[16/7] overflow-hidden rounded-xl bg-[#f5f5f7] border-0 p-0 cursor-pointer"
                      >
                        <img
                          src={url}
                          alt={`Hero slide ${idx + 1}`}
                          className="h-full w-full object-cover"
                        />
                        <span className="absolute left-2 top-2 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-semibold text-white">
                          Slide #{idx + 1}
                        </span>
                      </button>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="truncate text-[11px] font-mono text-[#6e6e73] max-w-[160px]">
                          {url.startsWith('data:image/') ? 'Ảnh tải lên cục bộ' : url}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveImage(idx, -1)}
                            aria-label="Di chuyển sang trái"
                            className="rounded-lg p-1.5 text-[#424245] hover:bg-[#f5f5f7] disabled:opacity-30 cursor-pointer border-0 bg-transparent"
                          >
                            <ArrowLeft className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === config.images.length - 1}
                            onClick={() => moveImage(idx, 1)}
                            aria-label="Di chuyển sang phải"
                            className="rounded-lg p-1.5 text-[#424245] hover:bg-[#f5f5f7] disabled:opacity-30 cursor-pointer border-0 bg-transparent"
                          >
                            <ArrowRight className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeImage(idx)}
                            aria-label={`Xóa slide ${idx + 1}`}
                            className="rounded-lg p-1.5 text-[#e30000] hover:bg-[#fdecec] cursor-pointer border-0 bg-transparent"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      </div>
        </>
      )}
    </div>
  );
}
