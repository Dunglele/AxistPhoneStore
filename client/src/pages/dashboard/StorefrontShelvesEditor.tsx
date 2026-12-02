import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, parseApiError } from '../../api/client';
import type {
  CategoryDTO,
  ProductDTO,
  ShelfCardIconName,
  ShelfCardSlotDTO,
  ShelfEditorialCardDTO,
  ShelfProductSource,
  StorefrontShelfDTO,
  StorefrontShelvesConfigDTO,
} from '../../contracts/types';
import { formatDateTimeVN, formatVnd } from '../../contracts/format';
import { uploadProductImage } from '../../services/imageUpload';
import { DynamicShelfSection } from '../../components/store/DynamicShelfSection';
import {
  cloneShelvesConfig,
  createNewEditorialCard,
  createShelfTemplate,
  DEFAULT_STOREFRONT_SHELVES_CONFIG,
  SHELF_ICON_OPTIONS,
} from '../../components/store/storefrontShelvesDefaults';
import { ErrorState, PageSkeleton } from '../../components/store/FeedbackStates';

const SOURCE_LABELS: Record<ShelfProductSource, string> = {
  none: 'Chỉ thẻ tùy chỉnh (không đổ sản phẩm)',
  featured: 'Sản phẩm nổi bật (isFeatured)',
  all: 'Tất cả sản phẩm đang bán',
  used: 'Máy thu cũ kiểm định',
  category: 'Theo danh mục cụ thể',
  manual: 'Chọn thủ công từng sản phẩm',
};

const CARD_COLOR_PRESETS: Array<{
  label: string;
  theme: 'light' | 'dark';
  bg: string;
  text?: string;
  iconColor?: string;
}> = [
  { label: 'Trắng Apple', theme: 'light', bg: '#ffffff', text: '', iconColor: '#0071e3' },
  { label: 'Đen Graphite', theme: 'dark', bg: '#1d1d1f', text: '', iconColor: '#2997ff' },
  { label: 'Đen Tuyền', theme: 'dark', bg: '#000000', text: '', iconColor: '#ffffff' },
  { label: 'Xanh Nhạt', theme: 'light', bg: '#e8f2fc', text: '#00224d', iconColor: '#0071e3' },
  { label: 'Xanh Lá', theme: 'light', bg: '#e8f6ea', text: '#103819', iconColor: '#008009' },
  { label: 'Cam Ấm', theme: 'light', bg: '#fff4eb', text: '#571f00', iconColor: '#b64400' },
  { label: 'Tím Pastel', theme: 'light', bg: '#efe8fb', text: '#420052', iconColor: '#6e3bc7' },
  { label: 'Hồng Phấn', theme: 'light', bg: '#fde4ef', text: '#5a122c', iconColor: '#810831' },
];

interface EditorialCardFormProps {
  card: ShelfEditorialCardDTO;
  isHalfLocked?: boolean;
  labelPrefix: string;
  onChange: (next: ShelfEditorialCardDTO) => void;
}

function EditorialCardForm({
  card,
  isHalfLocked = false,
  labelPrefix,
  onChange,
}: EditorialCardFormProps) {
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function handleUpload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const res = await uploadProductImage(files[0], 'general');
      onChange({ ...card, imageSrc: res.url });
      toast.success('Đã tải ảnh thẻ thành công.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Tải ảnh thất bại.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <div className="space-y-3 rounded-2xl border border-[#e8e8ed] bg-[#fafafc] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-[#1d1d1f]">{labelPrefix}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {CARD_COLOR_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              title={preset.label}
              onClick={() =>
                onChange({
                  ...card,
                  theme: preset.theme,
                  backgroundColor: preset.bg,
                  textColor: preset.text || undefined,
                  iconColor: preset.iconColor || card.iconColor,
                })
              }
              className="size-5 rounded-full border border-black/15 cursor-pointer transition-transform hover:scale-110"
              style={{ backgroundColor: preset.bg }}
            />
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {!isHalfLocked && (
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#424245]">Kích thước thẻ</label>
            <select
              value={card.size}
              onChange={(e) =>
                onChange({ ...card, size: e.target.value as 'default' | 'wide' | 'half' })
              }
              className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-2.5 text-xs text-[#1d1d1f]"
            >
              <option value="default">Chuẩn (400×500)</option>
              <option value="wide">Rộng (480×500)</option>
            </select>
          </div>
        )}

        <div>
          <label className="mb-1 block text-[11px] font-medium text-[#424245]">Tông nền (Theme)</label>
          <select
            value={card.theme}
            onChange={(e) => onChange({ ...card, theme: e.target.value as 'light' | 'dark' })}
            className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-2.5 text-xs text-[#1d1d1f]"
          >
            <option value="light">Sáng (Light)</option>
            <option value="dark">Tối (Dark)</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-medium text-[#424245]">Biểu tượng (Icon)</label>
          <select
            value={card.icon ?? 'none'}
            onChange={(e) =>
              onChange({
                ...card,
                icon: e.target.value === 'none' ? undefined : (e.target.value as ShelfCardIconName),
              })
            }
            className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-2.5 text-xs text-[#1d1d1f]"
          >
            {SHELF_ICON_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-medium text-[#424245]">Nút góc dưới phải</label>
          <select
            value={card.indicator ?? 'chevron'}
            onChange={(e) =>
              onChange({ ...card, indicator: e.target.value as 'chevron' | 'plus' | 'external' })
            }
            className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-2.5 text-xs text-[#1d1d1f]"
          >
            <option value="chevron">Mũi tên phải (›)</option>
            <option value="plus">Dấu cộng (+)</option>
            <option value="external">Mở rộng (↗)</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-medium text-[#424245]">Màu nền (Hex)</label>
          <div className="flex items-center gap-1.5">
            <input
              type="color"
              value={card.backgroundColor || (card.theme === 'dark' ? '#1d1d1f' : '#ffffff')}
              onChange={(e) => onChange({ ...card, backgroundColor: e.target.value })}
              className="h-[38px] w-10 shrink-0 rounded-lg border border-[#d2d2d7] bg-white p-0.5 cursor-pointer"
            />
            <input
              type="text"
              value={card.backgroundColor ?? ''}
              onChange={(e) =>
                onChange({ ...card, backgroundColor: e.target.value || undefined })
              }
              placeholder="Mặc định"
              className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-2.5 text-xs font-mono"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-medium text-[#424245]">Màu chữ (Hex)</label>
          <div className="flex items-center gap-1.5">
            <input
              type="color"
              value={card.textColor || (card.theme === 'dark' ? '#ffffff' : '#1d1d1f')}
              onChange={(e) => onChange({ ...card, textColor: e.target.value })}
              className="h-[38px] w-10 shrink-0 rounded-lg border border-[#d2d2d7] bg-white p-0.5 cursor-pointer"
            />
            <input
              type="text"
              value={card.textColor ?? ''}
              onChange={(e) => onChange({ ...card, textColor: e.target.value || undefined })}
              placeholder="Tự động"
              className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-2.5 text-xs font-mono"
            />
          </div>
        </div>

        {card.icon && card.icon !== 'none' && (
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#424245]">Màu icon (Hex)</label>
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                value={card.iconColor || '#0071e3'}
                onChange={(e) => onChange({ ...card, iconColor: e.target.value })}
                className="h-[38px] w-10 shrink-0 rounded-lg border border-[#d2d2d7] bg-white p-0.5 cursor-pointer"
              />
              <input
                type="text"
                value={card.iconColor ?? ''}
                onChange={(e) => onChange({ ...card, iconColor: e.target.value || undefined })}
                placeholder="#0071e3"
                className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-2.5 text-xs font-mono"
              />
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-[11px] font-medium text-[#424245]">
            Nhãn trên (Eyebrow)
          </label>
          <div className="flex gap-1.5">
            <input
              type="text"
              maxLength={80}
              value={card.eyebrow ?? ''}
              onChange={(e) => onChange({ ...card, eyebrow: e.target.value || undefined })}
              placeholder="VD: THU CŨ ĐỔI MỚI"
              className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-2.5 text-xs"
            />
            <select
              value={card.eyebrowTone ?? 'default'}
              onChange={(e) =>
                onChange({ ...card, eyebrowTone: e.target.value as 'default' | 'orange' })
              }
              title="Màu nhãn Eyebrow"
              className="min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-2 text-xs"
            >
              <option value="default">Thường</option>
              <option value="orange">Cam</option>
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-medium text-[#424245]">
            Đường dẫn khi bấm (Link)
          </label>
          <input
            type="text"
            maxLength={300}
            value={card.to ?? ''}
            onChange={(e) => onChange({ ...card, to: e.target.value || undefined })}
            placeholder="VD: /products hoặc /contact"
            className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-2.5 text-xs font-mono"
          />
        </div>
      </div>

      <div>
        <label className="mb-1 block text-[11px] font-medium text-[#424245]">
          Tiêu đề thẻ *
        </label>
        <input
          type="text"
          maxLength={160}
          value={card.title}
          onChange={(e) => onChange({ ...card, title: e.target.value })}
          placeholder="Nhập tiêu đề nổi bật trên thẻ..."
          className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs font-semibold text-[#1d1d1f]"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-[11px] font-medium text-[#424245]">Mô tả</label>
          <textarea
            rows={2}
            maxLength={320}
            value={card.description ?? ''}
            onChange={(e) => onChange({ ...card, description: e.target.value || undefined })}
            placeholder="Mô tả ngắn hiển thị bên dưới tiêu đề..."
            className="w-full rounded-xl border border-[#d2d2d7] bg-white p-2.5 text-xs"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-medium text-[#424245]">
            Dòng giá / Nhấn mạnh phụ (PriceText)
          </label>
          <input
            type="text"
            maxLength={80}
            value={card.priceText ?? ''}
            onChange={(e) => onChange({ ...card, priceText: e.target.value || undefined })}
            placeholder="VD: Bảo hành tối thiểu 6 tháng"
            className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-2.5 text-xs"
          />
          {!isHalfLocked && card.size !== 'half' && (
            <div className="mt-2">
              <label className="mb-1 block text-[11px] font-medium text-[#424245]">
                Ảnh thẻ (URL hoặc tải lên)
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={card.imageSrc ?? ''}
                  onChange={(e) => onChange({ ...card, imageSrc: e.target.value || undefined })}
                  placeholder="https://... (để trống nếu chỉ dùng chữ/icon)"
                  className="w-full min-h-[38px] rounded-xl border border-[#d2d2d7] bg-white px-2.5 text-xs font-mono"
                />
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                  className="hidden"
                  onChange={(e) => void handleUpload(e.target.files)}
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                  title="Tải ảnh lên"
                  className="shrink-0 inline-flex items-center justify-center min-h-[38px] px-2.5 rounded-xl border border-[#d2d2d7] bg-white text-[#1d1d1f] hover:bg-[#f5f5f7] cursor-pointer"
                >
                  {uploading ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Upload className="size-3.5" />
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function StorefrontShelvesEditor() {
  const [config, setConfig] = useState<StorefrontShelvesConfigDTO>(() =>
    cloneShelvesConfig(DEFAULT_STOREFRONT_SHELVES_CONFIG),
  );
  const [savedConfig, setSavedConfig] = useState<StorefrontShelvesConfigDTO>(() =>
    cloneShelvesConfig(DEFAULT_STOREFRONT_SHELVES_CONFIG),
  );
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Selected target: shelf ID or '__related__' for ProductDetail related sk-shelf
  const [selectedId, setSelectedId] = useState<string>('shelf-latest');
  const [expandedSlotId, setExpandedSlotId] = useState<string | null>(null);
  const [slotZone, setSlotZone] = useState<'leading' | 'trailing'>('leading');
  const [productSearch, setProductSearch] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [shelvesRes, catRes, prodRes] = await Promise.all([
        api.get('/storefront/shelves'),
        api.get('/categories').catch(() => ({ data: [] })),
        api.get('/products', { params: { limit: 60 } }).catch(() => ({ data: [] })),
      ]);
      const payload = shelvesRes.data?.data;
      const loaded: StorefrontShelvesConfigDTO = {
        shelves:
          Array.isArray(payload?.shelves) && payload.shelves.length > 0
            ? payload.shelves
            : cloneShelvesConfig(DEFAULT_STOREFRONT_SHELVES_CONFIG).shelves,
        relatedShelf:
          payload?.relatedShelf ?? cloneShelvesConfig(DEFAULT_STOREFRONT_SHELVES_CONFIG).relatedShelf,
        updatedAt: payload?.updatedAt,
      };
      setConfig(cloneShelvesConfig(loaded));
      setSavedConfig(cloneShelvesConfig(loaded));
      setSelectedId((prev) =>
        prev === '__related__' || loaded.shelves.some((s) => s.id === prev)
          ? prev
          : loaded.shelves[0]?.id ?? '__related__',
      );
      setCategories(Array.isArray(catRes.data) ? catRes.data : (catRes.data?.data ?? []));
      setProducts(Array.isArray(prodRes.data) ? prodRes.data : (prodRes.data?.data ?? []));
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const isDirty = useMemo(() => {
    const normalize = (c: StorefrontShelvesConfigDTO) =>
      JSON.stringify({ shelves: c.shelves, relatedShelf: c.relatedShelf });
    return normalize(config) !== normalize(savedConfig);
  }, [config, savedConfig]);

  const selectedShelf = useMemo(
    () => config.shelves.find((s) => s.id === selectedId) ?? null,
    [config.shelves, selectedId],
  );

  function updateShelf(shelfId: string, updater: (prev: StorefrontShelfDTO) => StorefrontShelfDTO) {
    setConfig((prev) => ({
      ...prev,
      shelves: prev.shelves.map((s) => (s.id === shelfId ? updater(s) : s)),
    }));
  }

  function moveShelf(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= config.shelves.length) return;
    setConfig((prev) => {
      const next = [...prev.shelves];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return { ...prev, shelves: next };
    });
  }

  function duplicateShelf(shelf: StorefrontShelfDTO) {
    if (config.shelves.length >= 15) {
      toast.warning('Tối đa 15 section sk-shelf trên trang chủ.');
      return;
    }
    const uid = Date.now().toString(36);
    const copy: StorefrontShelfDTO = JSON.parse(JSON.stringify(shelf));
    copy.id = `${shelf.id}-copy-${uid}`;
    copy.mainTitle = `${shelf.mainTitle} (Bản sao)`;
    setConfig((prev) => ({ ...prev, shelves: [...prev.shelves, copy] }));
    setSelectedId(copy.id);
    toast.success('Đã nhân bản section kệ.');
  }

  function deleteShelf(shelfId: string) {
    if (config.shelves.length <= 1) {
      toast.warning('Trang chủ cần tối thiểu 1 section sk-shelf.');
      return;
    }
    const remaining = config.shelves.filter((s) => s.id !== shelfId);
    setConfig((prev) => ({ ...prev, shelves: remaining }));
    if (selectedId === shelfId) {
      setSelectedId(remaining[0]?.id ?? '__related__');
    }
    toast.info('Đã xóa section kệ (bấm Lưu để áp dụng lên trang chủ).');
  }

  function addNewShelf(
    preset: 'editorial_products' | 'product_cards' | 'editorial_cards' | 'mixed_bookend',
  ) {
    if (config.shelves.length >= 15) {
      toast.warning('Đã đạt giới hạn tối đa 15 section sk-shelf.');
      return;
    }
    const created = createShelfTemplate(preset);
    setConfig((prev) => ({ ...prev, shelves: [...prev.shelves, created] }));
    setSelectedId(created.id);
    setSlotZone('leading');
    setExpandedSlotId(created.leadingSlots[0]?.id ?? null);
    toast.success(`Đã thêm section "${created.mainTitle}".`);
  }

  function addSlotToSelected(kind: 'editorial' | 'wide' | 'stack') {
    if (!selectedShelf) return;
    const key = slotZone === 'leading' ? 'leadingSlots' : 'trailingSlots';
    const existing = selectedShelf[key];
    if (existing.length >= 12) {
      toast.warning('Mỗi vùng chứa tối đa 12 cột thẻ.');
      return;
    }
    const uid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const newSlot: ShelfCardSlotDTO =
      kind === 'stack'
        ? {
            id: `slot-stack-${uid}`,
            kind: 'stack',
            stackCards: [
              {
                ...createNewEditorialCard('half'),
                backgroundColor: '#e8f2fc',
                textColor: '#00224d',
                icon: 'scan-line',
                iconColor: '#0071e3',
                title: 'Thẻ nhỏ phía trên.',
              },
              {
                ...createNewEditorialCard('half'),
                backgroundColor: '#e8f6ea',
                textColor: '#103819',
                icon: 'shield-check',
                iconColor: '#008009',
                title: 'Thẻ nhỏ phía dưới.',
              },
            ],
          }
        : {
            id: `slot-${uid}`,
            kind: 'editorial',
            card: createNewEditorialCard(kind === 'wide' ? 'wide' : 'default'),
          };

    updateShelf(selectedShelf.id, (prev) => ({
      ...prev,
      [key]: [...prev[key], newSlot],
    }));
    setExpandedSlotId(newSlot.id);
  }

  function moveSlot(slotIndex: number, delta: -1 | 1) {
    if (!selectedShelf) return;
    const key = slotZone === 'leading' ? 'leadingSlots' : 'trailingSlots';
    const list = selectedShelf[key];
    const target = slotIndex + delta;
    if (target < 0 || target >= list.length) return;
    updateShelf(selectedShelf.id, (prev) => {
      const next = [...prev[key]];
      const [moved] = next.splice(slotIndex, 1);
      next.splice(target, 0, moved);
      return { ...prev, [key]: next };
    });
  }

  function removeSlot(slotId: string) {
    if (!selectedShelf) return;
    const key = slotZone === 'leading' ? 'leadingSlots' : 'trailingSlots';
    updateShelf(selectedShelf.id, (prev) => ({
      ...prev,
      [key]: prev[key].filter((sl) => sl.id !== slotId),
    }));
    if (expandedSlotId === slotId) setExpandedSlotId(null);
  }

  function toggleManualProduct(productId: string) {
    if (!selectedShelf) return;
    updateShelf(selectedShelf.id, (prev) => {
      const current = prev.productIds ?? [];
      const exists = current.includes(productId);
      const nextIds = exists
        ? current.filter((id) => id !== productId)
        : [...current, productId].slice(0, 30);
      return { ...prev, productIds: nextIds };
    });
  }

  async function handleSave() {
    for (const shelf of config.shelves) {
      if (!shelf.mainTitle.trim()) {
        toast.error(`Section "${shelf.id}" chưa có tiêu đề chính.`);
        setSelectedId(shelf.id);
        return;
      }
      const allSlots = [...shelf.leadingSlots, ...shelf.trailingSlots];
      for (const sl of allSlots) {
        if (sl.kind === 'editorial' && !sl.card?.title.trim()) {
          toast.error(`Có thẻ tùy chỉnh bị trống tiêu đề trong "${shelf.mainTitle}".`);
          setSelectedId(shelf.id);
          setExpandedSlotId(sl.id);
          return;
        }
        if (sl.kind === 'stack' && sl.stackCards?.some((c) => !c.title.trim())) {
          toast.error(`Có thẻ xếp chồng bị trống tiêu đề trong "${shelf.mainTitle}".`);
          setSelectedId(shelf.id);
          setExpandedSlotId(sl.id);
          return;
        }
      }
    }
    if (!config.relatedShelf.mainTitle.trim()) {
      toast.error('Tiêu đề kệ Sản phẩm liên quan không được để trống.');
      setSelectedId('__related__');
      return;
    }

    setSaving(true);
    try {
      const { data } = await api.patch('/storefront/shelves', {
        shelves: config.shelves,
        relatedShelf: config.relatedShelf,
      });
      const updated: StorefrontShelvesConfigDTO = data?.data ?? config;
      setConfig(cloneShelvesConfig(updated));
      setSavedConfig(cloneShelvesConfig(updated));
      toast.success('Đã lưu toàn bộ cấu hình các section sk-shelf lên Trang chủ.');
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setSaving(false);
    }
  }

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        (p.categoryName ?? '').toLowerCase().includes(q),
    );
  }, [products, productSearch]);

  if (loading) {
    return <PageSkeleton variant="table" />;
  }

  if (error) {
    return (
      <ErrorState
        title="Không thể tải cấu hình các section sk-shelf"
        message={error}
        onRetry={() => void loadAll()}
      />
    );
  }

  const activeSlots = selectedShelf
    ? slotZone === 'leading'
      ? selectedShelf.leadingSlots
      : selectedShelf.trailingSlots
    : [];

  return (
    <div className="space-y-6">
      {/* Action Header Bar */}
      <div className="flex flex-col gap-3 rounded-[28px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-[#e8f2fc] text-[#0071e3]">
            <Layers className="size-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-lg font-semibold text-[#1d1d1f]">
              Quản trị tất cả Section Kệ (<code className="text-sm font-mono">sk-shelf</code>)
            </h2>
            <p className="text-xs text-[#6e6e73]">
              Chỉnh sửa tiêu đề, sắp xếp thứ tự, bật/tắt, chọn nguồn sản phẩm và tùy biến từng thẻ Editorial / thẻ xếp chồng.
              {savedConfig.updatedAt && (
                <span className="ml-2 text-[#424245]">
                  · Cập nhật: {formatDateTimeVN(savedConfig.updatedAt)}
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link to="/" target="_blank" className="sk-btn sk-btn-secondary-neutral min-h-[42px] no-underline">
            <ExternalLink className="size-4" aria-hidden="true" />
            Xem Trang chủ
          </Link>
          <button
            type="button"
            onClick={() => {
              const def = cloneShelvesConfig(DEFAULT_STOREFRONT_SHELVES_CONFIG);
              setConfig(def);
              setSelectedId(def.shelves[0].id);
              toast.info('Đã khôi phục cấu hình kệ mặc định (bấm Lưu để áp dụng).');
            }}
            className="sk-btn sk-btn-secondary-neutral min-h-[42px]"
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            Mặc định
          </button>
          <button
            type="button"
            disabled={saving || !isDirty}
            onClick={() => void handleSave()}
            className="sk-btn sk-btn-primary min-h-[42px] disabled:opacity-50"
          >
            <Save className="size-4" aria-hidden="true" />
            {saving ? 'Đang lưu...' : isDirty ? 'Lưu lên Trang chủ' : 'Đã đồng bộ'}
          </button>
        </div>
      </div>

      {/* LIVE WYSIWYG PREVIEW OF SELECTED SHELF */}
      {selectedShelf && (
        <section className="rounded-[28px] bg-white p-4 sm:p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex size-2.5 rounded-full ${selectedShelf.enabled ? 'bg-[#008009]' : 'bg-[#86868b]'}`}
                aria-hidden="true"
              />
              <h3 className="text-sm font-semibold text-[#1d1d1f]">
                Xem trước trực tiếp: {selectedShelf.mainTitle}
              </h3>
              {!selectedShelf.enabled && (
                <span className="rounded-full bg-[#f5f5f7] px-2.5 py-0.5 text-[11px] font-medium text-[#6e6e73]">
                  Đang ẩn khỏi Trang chủ
                </span>
              )}
            </div>
            <span className="text-[11px] text-[#6e6e73]">
              Kéo ngang để xem đầy đủ các thẻ giống hệt Storefront
            </span>
          </div>
          <div
            className="rounded-[22px] border border-[#e8e8ed] bg-[#f5f5f7] pt-6 overflow-hidden"
            style={{ '--store-gutter': '24px' } as CSSProperties}
          >
            <DynamicShelfSection
              shelf={selectedShelf}
              products={products}
              categories={categories}
              previewMode
              className="!pb-2"
            />
          </div>
        </section>
      )}

      {/* MAIN 2-COLUMN WORKSPACE */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* LEFT COLUMN: SHELVES LIST & TEMPLATES */}
        <aside className="rounded-[28px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4 xl:col-span-4 h-fit">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-[#1d1d1f]">
                Danh sách Section ({config.shelves.length}/15)
              </h3>
              <p className="text-[11px] text-[#6e6e73]">
                Thứ tự từ trên xuống dưới trên Trang chủ
              </p>
            </div>
          </div>

          {/* Shelf List */}
          <div className="space-y-2">
            {config.shelves.map((shelf, idx) => {
              const active = selectedId === shelf.id;
              const customCount = shelf.leadingSlots.length + shelf.trailingSlots.length;
              return (
                <div
                  key={shelf.id}
                  className={`rounded-2xl border p-3 transition-colors ${
                    active
                      ? 'border-[#0071e3] bg-[#e8f2fc]/45'
                      : 'border-[#e8e8ed] bg-[#fafafc] hover:border-[#d2d2d7]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(shelf.id);
                        setExpandedSlotId(null);
                      }}
                      className="min-w-0 flex-1 text-left bg-transparent border-0 p-0 cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-[#1d1d1f] text-[10px] font-semibold text-white">
                          {idx + 1}
                        </span>
                        <span className="truncate text-sm font-semibold text-[#1d1d1f]">
                          {shelf.mainTitle || '(Chưa đặt tên)'}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-[11px] text-[#6e6e73]">
                        {shelf.productSource !== 'none'
                          ? `${SOURCE_LABELS[shelf.productSource]} · `
                          : ''}
                        {customCount > 0 ? `${customCount} cột thẻ tùy chỉnh` : 'Chỉ sản phẩm động'}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        updateShelf(shelf.id, (prev) => ({ ...prev, enabled: !prev.enabled }))
                      }
                      title={shelf.enabled ? 'Đang hiển thị — bấm để ẩn' : 'Đang ẩn — bấm để hiện'}
                      className={`shrink-0 rounded-lg p-1.5 border-0 cursor-pointer ${
                        shelf.enabled
                          ? 'bg-[#e8f6ea] text-[#008009]'
                          : 'bg-[#e8e8ed] text-[#6e6e73]'
                      }`}
                    >
                      {shelf.enabled ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                    </button>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between border-t border-[#e8e8ed]/80 pt-2">
                    <code className="text-[10px] text-[#6e6e73] truncate max-w-[130px]">
                      #{shelf.id}
                    </code>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveShelf(idx, -1)}
                        aria-label="Đưa lên trên"
                        className="rounded-lg p-1 text-[#424245] hover:bg-white disabled:opacity-30 border-0 bg-transparent cursor-pointer"
                      >
                        <ArrowUp className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === config.shelves.length - 1}
                        onClick={() => moveShelf(idx, 1)}
                        aria-label="Đưa xuống dưới"
                        className="rounded-lg p-1 text-[#424245] hover:bg-white disabled:opacity-30 border-0 bg-transparent cursor-pointer"
                      >
                        <ArrowDown className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => duplicateShelf(shelf)}
                        aria-label="Nhân bản section"
                        className="rounded-lg p-1 text-[#424245] hover:bg-white border-0 bg-transparent cursor-pointer"
                      >
                        <Copy className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteShelf(shelf.id)}
                        aria-label="Xóa section"
                        className="rounded-lg p-1 text-[#e30000] hover:bg-[#fdecec] border-0 bg-transparent cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Add New Shelf Templates */}
          <div className="rounded-2xl border border-dashed border-[#d2d2d7] bg-[#fafafc] p-3.5 space-y-2">
            <p className="text-xs font-semibold text-[#1d1d1f] flex items-center gap-1.5">
              <Plus className="size-3.5 text-[#0071e3]" aria-hidden="true" />
              Thêm section sk-shelf mới
            </p>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 xl:grid-cols-1">
              <button
                type="button"
                onClick={() => addNewShelf('editorial_products')}
                className="flex items-center gap-2 rounded-xl border border-[#e8e8ed] bg-white px-3 py-2 text-left text-xs font-medium text-[#1d1d1f] hover:border-[#0071e3] cursor-pointer"
              >
                <Sparkles className="size-3.5 text-[#0071e3] shrink-0" />
                Kệ Sản phẩm Editorial (400×500)
              </button>
              <button
                type="button"
                onClick={() => addNewShelf('product_cards')}
                className="flex items-center gap-2 rounded-xl border border-[#e8e8ed] bg-white px-3 py-2 text-left text-xs font-medium text-[#1d1d1f] hover:border-[#0071e3] cursor-pointer"
              >
                <LayoutGrid className="size-3.5 text-[#008009] shrink-0" />
                Kệ Sản phẩm Swatches (313×500)
              </button>
              <button
                type="button"
                onClick={() => addNewShelf('mixed_bookend')}
                className="flex items-center gap-2 rounded-xl border border-[#e8e8ed] bg-white px-3 py-2 text-left text-xs font-medium text-[#1d1d1f] hover:border-[#0071e3] cursor-pointer"
              >
                <ImageIcon className="size-3.5 text-[#b64400] shrink-0" />
                Kệ Kết hợp (Thẻ chiến dịch + Sản phẩm)
              </button>
              <button
                type="button"
                onClick={() => addNewShelf('editorial_cards')}
                className="flex items-center gap-2 rounded-xl border border-[#e8e8ed] bg-white px-3 py-2 text-left text-xs font-medium text-[#1d1d1f] hover:border-[#0071e3] cursor-pointer"
              >
                <Layers className="size-3.5 text-[#5c2d91] shrink-0" />
                Kệ Dịch vụ / Thẻ Editorial tùy chỉnh
              </button>
            </div>
          </div>

          {/* Product Detail Related sk-shelf entry */}
          <div className="border-t border-[#e8e8ed] pt-3">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#6e6e73]">
              Trang Chi tiết Sản phẩm
            </p>
            <button
              type="button"
              onClick={() => setSelectedId('__related__')}
              className={`w-full rounded-2xl border p-3 text-left transition-colors cursor-pointer ${
                selectedId === '__related__'
                  ? 'border-[#0071e3] bg-[#e8f2fc]/45'
                  : 'border-[#e8e8ed] bg-[#fafafc] hover:border-[#d2d2d7]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[#1d1d1f]">
                  {config.relatedShelf.mainTitle}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    config.relatedShelf.enabled
                      ? 'bg-[#e8f6ea] text-[#008009]'
                      : 'bg-[#e8e8ed] text-[#6e6e73]'
                  }`}
                >
                  {config.relatedShelf.enabled ? 'Đang bật' : 'Đang ẩn'}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-[#6e6e73]">
                Section <code>sk-shelf</code> cuối trang chi tiết sản phẩm · Tối đa {config.relatedShelf.limit} máy
              </p>
            </button>
          </div>
        </aside>

        {/* RIGHT COLUMN: ACTIVE SHELF EDITOR */}
        <section className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-6 xl:col-span-8">
          {selectedId === '__related__' ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e8e8ed] pb-4">
                <div>
                  <h3 className="text-lg font-semibold text-[#1d1d1f]">
                    Kệ “Sản phẩm liên quan” (Trang Chi tiết Sản phẩm)
                  </h3>
                  <p className="text-xs text-[#6e6e73]">
                    Tùy biến section <code>sk-shelf</code> hiển thị ở cuối trang <code>/products/:id</code>.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#1d1d1f] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.relatedShelf.enabled}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        relatedShelf: { ...prev.relatedShelf, enabled: e.target.checked },
                      }))
                    }
                    className="size-4 accent-[#0071e3]"
                  />
                  Hiển thị kệ này
                </label>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#424245]">
                    Tiêu đề chính *
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={config.relatedShelf.mainTitle}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        relatedShelf: { ...prev.relatedShelf, mainTitle: e.target.value },
                      }))
                    }
                    className="w-full min-h-[42px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#424245]">
                    Nhãn nút xem thêm
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={config.relatedShelf.actionLabel}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        relatedShelf: { ...prev.relatedShelf, actionLabel: e.target.value },
                      }))
                    }
                    placeholder="VD: Xem thêm →"
                    className="w-full min-h-[42px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#424245]">
                  Mẫu tiêu đề phụ (dùng <code>{'{category}'}</code> để tự chèn tên danh mục)
                </label>
                <input
                  type="text"
                  maxLength={220}
                  value={config.relatedShelf.secondaryTemplate}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      relatedShelf: { ...prev.relatedShelf, secondaryTemplate: e.target.value },
                    }))
                  }
                  className="w-full min-h-[42px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#424245]">
                    Tiêu đề phụ dự phòng (khi không có danh mục)
                  </label>
                  <input
                    type="text"
                    maxLength={220}
                    value={config.relatedShelf.fallbackSecondary}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        relatedShelf: { ...prev.relatedShelf, fallbackSecondary: e.target.value },
                      }))
                    }
                    className="w-full min-h-[42px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#424245]">
                    Số sản phẩm hiển thị tối đa ({config.relatedShelf.limit})
                  </label>
                  <input
                    type="range"
                    min={2}
                    max={16}
                    value={config.relatedShelf.limit}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        relatedShelf: { ...prev.relatedShelf, limit: Number(e.target.value) },
                      }))
                    }
                    className="mt-2.5 w-full accent-[#0071e3] cursor-pointer"
                  />
                </div>
              </div>
            </div>
          ) : selectedShelf ? (
            <>
              {/* 1. HEADER & METADATA */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e8e8ed] pb-3">
                  <div>
                    <h3 className="text-lg font-semibold text-[#1d1d1f]">
                      1. Tiêu đề & Hiển thị Section
                    </h3>
                    <p className="text-xs text-[#6e6e73]">
                      Tiêu đề 2 sắc độ đặc trưng của Apple StoreKit (<code>.sk-shelf-main</code> + <code>.sk-shelf-sub</code>)
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 rounded-full bg-[#f5f5f7] px-3.5 py-1.5 text-xs font-semibold text-[#1d1d1f] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedShelf.enabled}
                      onChange={(e) =>
                        updateShelf(selectedShelf.id, (prev) => ({
                          ...prev,
                          enabled: e.target.checked,
                        }))
                      }
                      className="size-4 accent-[#0071e3]"
                    />
                    Hiển thị trên Trang chủ
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#424245]">
                      Tiêu đề chính (Đậm #1d1d1f) *
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={selectedShelf.mainTitle}
                      onChange={(e) =>
                        updateShelf(selectedShelf.id, (prev) => ({
                          ...prev,
                          mainTitle: e.target.value,
                        }))
                      }
                      placeholder="VD: Sản phẩm mới nhất."
                      className="w-full min-h-[42px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm font-semibold"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#424245]">
                      Tiêu đề phụ (Xám #6e6e73)
                    </label>
                    <input
                      type="text"
                      maxLength={200}
                      value={selectedShelf.secondaryTitle ?? ''}
                      onChange={(e) =>
                        updateShelf(selectedShelf.id, (prev) => ({
                          ...prev,
                          secondaryTitle: e.target.value || undefined,
                        }))
                      }
                      placeholder="VD: Hiệu năng đỉnh cao, minh bạch từng IMEI."
                      className="w-full min-h-[42px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#424245]">
                      Nhãn liên kết góc phải
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={selectedShelf.actionLabel ?? ''}
                      onChange={(e) =>
                        updateShelf(selectedShelf.id, (prev) => ({
                          ...prev,
                          actionLabel: e.target.value || undefined,
                        }))
                      }
                      placeholder="VD: Xem tất cả →"
                      className="w-full min-h-[40px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#424245]">
                      Đường dẫn liên kết
                    </label>
                    <input
                      type="text"
                      maxLength={300}
                      value={selectedShelf.actionTo ?? ''}
                      onChange={(e) =>
                        updateShelf(selectedShelf.id, (prev) => ({
                          ...prev,
                          actionTo: e.target.value || undefined,
                        }))
                      }
                      placeholder="VD: /products"
                      className="w-full min-h-[40px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#424245]">
                      Bước cuộn ngang ({selectedShelf.scrollStep ?? 420}px)
                    </label>
                    <input
                      type="number"
                      min={200}
                      max={800}
                      step={10}
                      value={selectedShelf.scrollStep ?? 420}
                      onChange={(e) =>
                        updateShelf(selectedShelf.id, (prev) => ({
                          ...prev,
                          scrollStep: Math.min(800, Math.max(200, Number(e.target.value) || 420)),
                        }))
                      }
                      className="w-full min-h-[40px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* 2. DYNAMIC PRODUCT STREAM */}
              <div className="space-y-4 rounded-2xl bg-[#f5f5f7] p-4 sm:p-5">
                <div>
                  <h3 className="text-sm font-semibold text-[#1d1d1f]">
                    2. Nguồn Sản Phẩm Động (từ MongoDB)
                  </h3>
                  <p className="text-xs text-[#6e6e73]">
                    Chọn đổ danh sách sản phẩm thực tế vào giữa kệ hoặc để “Chỉ thẻ tùy chỉnh” cho kệ dịch vụ / chính sách.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="sm:col-span-2 lg:col-span-1">
                    <label className="mb-1 block text-[11px] font-semibold text-[#424245]">
                      Nguồn dữ liệu sản phẩm
                    </label>
                    <select
                      value={selectedShelf.productSource}
                      onChange={(e) =>
                        updateShelf(selectedShelf.id, (prev) => ({
                          ...prev,
                          productSource: e.target.value as ShelfProductSource,
                        }))
                      }
                      className="w-full min-h-[40px] rounded-xl border border-[#d2d2d7] bg-white px-2.5 text-xs font-medium text-[#1d1d1f]"
                    >
                      {(Object.keys(SOURCE_LABELS) as ShelfProductSource[]).map((key) => (
                        <option key={key} value={key}>
                          {SOURCE_LABELS[key]}
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedShelf.productSource !== 'none' && (
                    <>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-[#424245]">
                          Kiểu thẻ sản phẩm
                        </label>
                        <select
                          value={selectedShelf.productCardStyle}
                          onChange={(e) =>
                            updateShelf(selectedShelf.id, (prev) => ({
                              ...prev,
                              productCardStyle: e.target.value as 'editorial' | 'product',
                              scrollStep: e.target.value === 'product' ? 333 : 420,
                            }))
                          }
                          className="w-full min-h-[40px] rounded-xl border border-[#d2d2d7] bg-white px-2.5 text-xs"
                        >
                          <option value="editorial">Editorial Card (400×500 tràn ảnh)</option>
                          <option value="product">Product Card (313×500 + swatches)</option>
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-[#424245]">
                          Số lượng tối đa (1–30)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={30}
                          value={selectedShelf.productLimit ?? 12}
                          onChange={(e) =>
                            updateShelf(selectedShelf.id, (prev) => ({
                              ...prev,
                              productLimit: Math.min(30, Math.max(1, Number(e.target.value) || 1)),
                            }))
                          }
                          className="w-full min-h-[40px] rounded-xl border border-[#d2d2d7] bg-white px-2.5 text-xs font-mono"
                        />
                      </div>
                    </>
                  )}
                </div>

                {selectedShelf.productSource !== 'none' &&
                  selectedShelf.productCardStyle === 'editorial' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-semibold text-[#424245]">
                        Tông màu thẻ Editorial:
                      </span>
                      {(
                        [
                          ['auto', 'Tự động xen kẽ Sáng/Tối'],
                          ['light', 'Tất cả Sáng'],
                          ['dark', 'Tất cả Tối'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() =>
                            updateShelf(selectedShelf.id, (prev) => ({
                              ...prev,
                              productEditorialTheme: val,
                            }))
                          }
                          className={`rounded-full px-3 py-1 text-xs font-medium border cursor-pointer ${
                            (selectedShelf.productEditorialTheme ?? 'auto') === val
                              ? 'bg-[#1d1d1f] text-white border-[#1d1d1f]'
                              : 'bg-white text-[#424245] border-[#d2d2d7]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}

                {selectedShelf.productSource === 'category' && (
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#424245]">
                      Chọn danh mục sản phẩm
                    </label>
                    <select
                      value={selectedShelf.categoryId ?? ''}
                      onChange={(e) =>
                        updateShelf(selectedShelf.id, (prev) => ({
                          ...prev,
                          categoryId: e.target.value || undefined,
                        }))
                      }
                      className="w-full min-h-[40px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs"
                    >
                      <option value="">— Chọn 1 danh mục —</option>
                      {categories.map((cat) => (
                        <option key={cat._id} value={cat._id}>
                          {cat.name} ({cat.code})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {selectedShelf.productSource === 'manual' && (
                  <div className="space-y-2.5 rounded-xl border border-[#d2d2d7] bg-white p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#1d1d1f]">
                        Đã chọn {(selectedShelf.productIds ?? []).length} sản phẩm
                      </span>
                      <div className="relative flex-1 max-w-xs">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[#6e6e73]" />
                        <input
                          type="text"
                          value={productSearch}
                          onChange={(e) => setProductSearch(e.target.value)}
                          placeholder="Tìm theo tên hoặc hãng..."
                          className="w-full rounded-full border border-[#d2d2d7] bg-[#f5f5f7] py-1.5 pl-8 pr-3 text-xs"
                        />
                      </div>
                    </div>

                    <div className="max-h-52 overflow-y-auto divide-y divide-[#f5f5f7]">
                      {filteredProducts.map((prod) => {
                        const checked = (selectedShelf.productIds ?? []).includes(prod._id);
                        return (
                          <button
                            key={prod._id}
                            type="button"
                            onClick={() => toggleManualProduct(prod._id)}
                            className={`flex w-full items-center justify-between gap-2 px-2 py-2 text-left text-xs transition-colors border-0 cursor-pointer ${
                              checked ? 'bg-[#e8f2fc]/60' : 'bg-transparent hover:bg-[#f5f5f7]'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`flex size-4 shrink-0 items-center justify-center rounded border ${
                                  checked
                                    ? 'border-[#0071e3] bg-[#0071e3] text-white'
                                    : 'border-[#d2d2d7] bg-white'
                                }`}
                              >
                                {checked && <Check className="size-3" />}
                              </span>
                              <span className="truncate font-medium text-[#1d1d1f]">
                                {prod.name}
                              </span>
                              <span className="shrink-0 text-[10px] text-[#6e6e73]">
                                {prod.brand}
                              </span>
                            </div>
                            <span className="shrink-0 font-mono text-[11px] text-[#424245]">
                              {formatVnd(prod.minPrice ?? prod.variants[0]?.price ?? '0')}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* 3. CUSTOM EDITORIAL & STACKED CARDS */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e8e8ed] pb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[#1d1d1f]">
                      3. Thẻ Nội Dung Tùy Chỉnh (Editorial & Cột Xếp Chồng 2 Tầng)
                    </h3>
                    <p className="text-xs text-[#6e6e73]">
                      Thêm thẻ quảng bá, chính sách hoặc thẻ xếp chồng đặt trước hoặc sau danh sách sản phẩm.
                    </p>
                  </div>

                  <div className="inline-flex rounded-full bg-[#f5f5f7] p-1 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setSlotZone('leading');
                        setExpandedSlotId(null);
                      }}
                      className={`rounded-full px-3 py-1 font-semibold cursor-pointer border-0 ${
                        slotZone === 'leading'
                          ? 'bg-white text-[#1d1d1f] shadow-2xs'
                          : 'bg-transparent text-[#6e6e73]'
                      }`}
                    >
                      Đầu kệ / Chính ({selectedShelf.leadingSlots.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSlotZone('trailing');
                        setExpandedSlotId(null);
                      }}
                      className={`rounded-full px-3 py-1 font-semibold cursor-pointer border-0 ${
                        slotZone === 'trailing'
                          ? 'bg-white text-[#1d1d1f] shadow-2xs'
                          : 'bg-transparent text-[#6e6e73]'
                      }`}
                    >
                      Cuối kệ ({selectedShelf.trailingSlots.length})
                    </button>
                  </div>
                </div>

                {/* Add Slot Buttons */}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => addSlotToSelected('editorial')}
                    className="sk-btn sk-btn-secondary py-1.5 px-3 text-xs"
                  >
                    <Plus className="size-3.5" />
                    Thêm thẻ Editorial (400×500)
                  </button>
                  <button
                    type="button"
                    onClick={() => addSlotToSelected('wide')}
                    className="sk-btn sk-btn-secondary-neutral py-1.5 px-3 text-xs"
                  >
                    <Plus className="size-3.5" />
                    Thêm thẻ Rộng (480×500)
                  </button>
                  <button
                    type="button"
                    onClick={() => addSlotToSelected('stack')}
                    className="sk-btn sk-btn-secondary-neutral py-1.5 px-3 text-xs"
                  >
                    <Plus className="size-3.5" />
                    Thêm cột 2 thẻ xếp chồng (313×240 × 2)
                  </button>
                </div>

                {activeSlots.length === 0 ? (
                  <div className="rounded-2xl bg-[#f5f5f7] p-5 text-center text-xs text-[#6e6e73]">
                    Chưa có thẻ tùy chỉnh nào ở vùng{' '}
                    <strong>{slotZone === 'leading' ? 'Đầu kệ / Chính' : 'Cuối kệ'}</strong>.
                    Bấm các nút phía trên để thêm thẻ Editorial hoặc cột thẻ xếp chồng.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {activeSlots.map((slot, sIdx) => {
                      const isExpanded = expandedSlotId === slot.id;
                      const summaryTitle =
                        slot.kind === 'stack'
                          ? `Cột xếp chồng 2 thẻ: ${(slot.stackCards ?? []).map((c) => c.title).join(' / ')}`
                          : slot.card?.title || '(Thẻ chưa có tiêu đề)';
                      const badgeText =
                        slot.kind === 'stack'
                          ? '2 Thẻ xếp chồng'
                          : slot.card?.size === 'wide'
                            ? 'Rộng 480px'
                            : 'Chuẩn 400px';
                      return (
                        <div
                          key={slot.id}
                          className="rounded-2xl border border-[#e8e8ed] bg-white overflow-hidden"
                        >
                          <div className="flex items-center justify-between gap-2 px-4 py-3 bg-[#fafafc]">
                            <button
                              type="button"
                              onClick={() => setExpandedSlotId(isExpanded ? null : slot.id)}
                              className="flex min-w-0 flex-1 items-center gap-2 text-left bg-transparent border-0 p-0 cursor-pointer"
                            >
                              {isExpanded ? (
                                <ChevronUp className="size-4 shrink-0 text-[#0071e3]" />
                              ) : (
                                <ChevronDown className="size-4 shrink-0 text-[#6e6e73]" />
                              )}
                              <span className="rounded-full bg-[#e8e8ed] px-2 py-0.5 text-[10px] font-semibold text-[#1d1d1f] shrink-0">
                                #{sIdx + 1} · {badgeText}
                              </span>
                              <span className="truncate text-xs font-semibold text-[#1d1d1f]">
                                {summaryTitle}
                              </span>
                            </button>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={sIdx === 0}
                                onClick={() => moveSlot(sIdx, -1)}
                                aria-label="Di chuyển thẻ lên"
                                className="rounded-lg p-1 text-[#424245] hover:bg-white disabled:opacity-30 border-0 bg-transparent cursor-pointer"
                              >
                                <ArrowUp className="size-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={sIdx === activeSlots.length - 1}
                                onClick={() => moveSlot(sIdx, 1)}
                                aria-label="Di chuyển thẻ xuống"
                                className="rounded-lg p-1 text-[#424245] hover:bg-white disabled:opacity-30 border-0 bg-transparent cursor-pointer"
                              >
                                <ArrowDown className="size-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeSlot(slot.id)}
                                aria-label="Xóa thẻ"
                                className="rounded-lg p-1 text-[#e30000] hover:bg-[#fdecec] border-0 bg-transparent cursor-pointer"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="p-4 space-y-4 border-t border-[#e8e8ed]">
                              {slot.kind === 'editorial' && slot.card && (
                                <EditorialCardForm
                                  card={slot.card}
                                  labelPrefix="Cấu hình thẻ Editorial"
                                  onChange={(nextCard) => {
                                    const key =
                                      slotZone === 'leading' ? 'leadingSlots' : 'trailingSlots';
                                    updateShelf(selectedShelf.id, (prev) => ({
                                      ...prev,
                                      [key]: prev[key].map((item) =>
                                        item.id === slot.id ? { ...item, card: nextCard } : item,
                                      ),
                                    }));
                                  }}
                                />
                              )}

                              {slot.kind === 'stack' &&
                                (slot.stackCards ?? []).map((subCard, subIdx) => (
                                  <EditorialCardForm
                                    key={subCard.id}
                                    card={subCard}
                                    isHalfLocked
                                    labelPrefix={
                                      subIdx === 0
                                        ? 'Thẻ nửa chiều cao — Phía trên (313×240)'
                                        : 'Thẻ nửa chiều cao — Phía dưới (313×240)'
                                    }
                                    onChange={(nextCard) => {
                                      const key =
                                        slotZone === 'leading' ? 'leadingSlots' : 'trailingSlots';
                                      updateShelf(selectedShelf.id, (prev) => ({
                                        ...prev,
                                        [key]: prev[key].map((item) => {
                                          if (item.id !== slot.id) return item;
                                          const nextStack = [...(item.stackCards ?? [])];
                                          nextStack[subIdx] = { ...nextCard, size: 'half' };
                                          return { ...item, stackCards: nextStack };
                                        }),
                                      }));
                                    }}
                                  />
                                ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </section>
      </div>
    </div>
  );
}
