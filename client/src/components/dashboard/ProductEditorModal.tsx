import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, ChevronDown, ChevronUp, Globe, Plus, Trash2, Wand2, X } from 'lucide-react';
import { api, parseApiError } from '../../api/client';
import type {
  CategoryAttributeDef,
  CategoryDTO,
  ProductDTO,
  ProductSeoDTO,
  ProductVariantDTO,
} from '../../contracts/types';
import { formatVnd } from '../../contracts/format';
import { VariantImageEditor } from './VariantImageEditor';
import { SeoLengthBar, SeoSnippetBox } from './SeoSnippetBox';
import { generateOptimizedProductSeo } from '../../features/seo/seoAnalyzer';
import { useSeoConfig } from '../../features/seo/SeoContext';

interface DraftVariant {
  id: string;
  sku: string;
  color: string;
  colorHex: string;
  storageGb: string;
  ramGb: string;
  conditionGrade: 'new' | 'used_a' | 'used_b';
  price: string;
  originalPrice: string;
  warrantyMonths: string;
  images: string[];
  active: boolean;
}

interface ProductEditorModalProps {
  editing: ProductDTO | null;
  categories: CategoryDTO[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

function makeVarId(): string {
  return `var_${Math.random().toString(36).slice(2, 10)}`;
}

function createEmptyVariant(): DraftVariant {
  return {
    id: makeVarId(),
    sku: '',
    color: 'Đen Titan',
    colorHex: '#1d1d1f',
    storageGb: '256',
    ramGb: '',
    conditionGrade: 'new',
    price: '24990000',
    originalPrice: '',
    warrantyMonths: '12',
    images: [],
    active: true,
  };
}

function toDraftVariants(variants: ProductVariantDTO[]): DraftVariant[] {
  return variants.map((v) => ({
    id: makeVarId(),
    sku: v.sku,
    color: v.color,
    colorHex: v.colorHex ?? '#1d1d1f',
    storageGb: v.storageGb !== undefined ? String(v.storageGb) : '',
    ramGb: v.ramGb !== undefined ? String(v.ramGb) : '',
    conditionGrade: v.conditionGrade ?? 'new',
    price: v.price,
    originalPrice: v.originalPrice ?? '',
    warrantyMonths: String(v.warrantyMonths ?? 12),
    images: Array.isArray(v.images) ? v.images.filter(Boolean) : [],
    active: v.active,
  }));
}

function validateVariantsDraft(variants: DraftVariant[]): Record<string, string> {
  const errors: Record<string, string> = {};
  if (variants.length === 0) {
    errors.variants = 'Sản phẩm phải có ít nhất 1 biến thể SKU.';
    return errors;
  }

  const seenSkus = new Map<string, number>();

  variants.forEach((v, idx) => {
    const sku = v.sku.trim().toUpperCase();
    if (!sku) {
      errors[`variants[${idx}].sku`] = 'Mã SKU là bắt buộc.';
    } else if (!/^[A-Z0-9][A-Z0-9_-]{1,63}$/.test(sku)) {
      errors[`variants[${idx}].sku`] = 'SKU chỉ gồm chữ hoa, số, "-" hoặc "_".';
    } else if (seenSkus.has(sku)) {
      errors[`variants[${idx}].sku`] = `SKU "${sku}" bị trùng với biến thể #${seenSkus.get(sku)! + 1}.`;
    } else {
      seenSkus.set(sku, idx);
    }

    if (!v.color.trim()) {
      errors[`variants[${idx}].color`] = 'Màu sắc là bắt buộc.';
    }

    const rawPrice = v.price.trim();
    if (!rawPrice || !/^\d+$/.test(rawPrice) || Number(rawPrice) < 0) {
      errors[`variants[${idx}].price`] =
        'Giá bán phải là số nguyên VND không âm (không âm, không thập phân).';
    }

    if (v.originalPrice.trim() && !/^\d+$/.test(v.originalPrice.trim())) {
      errors[`variants[${idx}].originalPrice`] = 'Giá gốc phải là số nguyên VND không âm.';
    }

    const wm = Number(v.warrantyMonths);
    if (!Number.isInteger(wm) || wm < 0 || wm > 120) {
      errors[`variants[${idx}].warrantyMonths`] = 'Bảo hành từ 0 đến 120 tháng.';
    }
  });

  return errors;
}

interface VariantCardProps {
  variant: DraftVariant;
  index: number;
  canRemove: boolean;
  skuErr?: string;
  colorErr?: string;
  priceErr?: string;
  origErr?: string;
  wmErr?: string;
  onUpdate: (id: string, patch: Partial<DraftVariant>) => void;
  onRemove: (id: string) => void;
}

const VariantCard = memo(function VariantCard({
  variant: v,
  index: idx,
  canRemove,
  skuErr,
  colorErr,
  priceErr,
  origErr,
  wmErr,
  onUpdate,
  onRemove,
}: VariantCardProps) {
  const handleImagesChange = useCallback(
    (nextImages: string[]) => {
      onUpdate(v.id, { images: nextImages });
    },
    [onUpdate, v.id],
  );

  return (
    <div className="rounded-2xl border border-[#e8e8ed] bg-[#fafafc] p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-[#6e6e73]">Biến thể #{idx + 1}</span>
          {v.price && /^\d+$/.test(v.price) && (
            <span className="rounded-full bg-[#e8f2fc] px-2.5 py-0.5 text-xs font-semibold text-[#0066cc]">
              {formatVnd(v.price)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[#1d1d1f]">
            <input
              type="checkbox"
              checked={v.active}
              onChange={(e) => onUpdate(v.id, { active: e.target.checked })}
              className="size-4 accent-[#0071e3]"
            />
            Đang bán
          </label>
          {canRemove && (
            <button
              type="button"
              onClick={() => onRemove(v.id)}
              aria-label={`Xóa biến thể ${idx + 1}`}
              className="inline-flex size-8 items-center justify-center rounded-lg bg-white text-[#e30000] hover:bg-[#fdecec] cursor-pointer"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-medium text-[#424245]">
            Mã SKU <span className="text-[#e30000]">*</span>
          </label>
          <input
            type="text"
            value={v.sku}
            onChange={(e) => onUpdate(v.id, { sku: e.target.value.toUpperCase() })}
            placeholder="IP16PM-256-TITAN-DEN"
            className={`h-11 w-full rounded-xl border bg-white px-3 font-mono text-sm text-[#1d1d1f] ${
              skuErr ? 'border-[#e30000]' : 'border-[#d2d2d7] focus:border-[#0071e3]'
            }`}
          />
          {skuErr && (
            <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
              {skuErr}
            </p>
          )}
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[#424245]">
            Màu sắc <span className="text-[#e30000]">*</span>
          </label>
          <input
            type="text"
            value={v.color}
            onChange={(e) => onUpdate(v.id, { color: e.target.value })}
            placeholder="Titan Đen"
            className={`h-11 w-full rounded-xl border bg-white px-3 text-sm text-[#1d1d1f] ${
              colorErr ? 'border-[#e30000]' : 'border-[#d2d2d7] focus:border-[#0071e3]'
            }`}
          />
          {colorErr && (
            <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
              {colorErr}
            </p>
          )}
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[#424245]">Mã màu Hex</label>
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={/^#[0-9a-fA-F]{6}$/.test(v.colorHex) ? v.colorHex : '#1d1d1f'}
              onChange={(e) => onUpdate(v.id, { colorHex: e.target.value })}
              aria-label={`Chọn màu cho biến thể ${idx + 1}`}
              className="h-11 w-12 shrink-0 cursor-pointer rounded-xl border border-[#d2d2d7] bg-white p-1"
            />
            <input
              type="text"
              value={v.colorHex}
              onChange={(e) => onUpdate(v.id, { colorHex: e.target.value })}
              placeholder="#1d1d1f"
              className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-white px-2.5 font-mono text-xs text-[#1d1d1f]"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-[#424245]">
            Giá bán (VND) <span className="text-[#e30000]">*</span>
          </label>
          <input
            type="text"
            inputMode="numeric"
            value={v.price}
            onChange={(e) => onUpdate(v.id, { price: e.target.value })}
            placeholder="29990000"
            className={`h-11 w-full rounded-xl border bg-white px-3 text-sm text-[#1d1d1f] ${
              priceErr ? 'border-[#e30000]' : 'border-[#d2d2d7] focus:border-[#0071e3]'
            }`}
          />
          {priceErr && (
            <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
              {priceErr}
            </p>
          )}
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[#424245]">
            Giá niêm yết (VND)
          </label>
          <input
            type="text"
            inputMode="numeric"
            value={v.originalPrice}
            onChange={(e) => onUpdate(v.id, { originalPrice: e.target.value })}
            placeholder="34990000"
            className={`h-11 w-full rounded-xl border bg-white px-3 text-sm text-[#1d1d1f] ${
              origErr ? 'border-[#e30000]' : 'border-[#d2d2d7]'
            }`}
          />
          {origErr && (
            <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
              {origErr}
            </p>
          )}
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[#424245]">Dung lượng (GB)</label>
          <input
            type="number"
            min={0}
            value={v.storageGb}
            onChange={(e) => onUpdate(v.id, { storageGb: e.target.value })}
            placeholder="256"
            className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm text-[#1d1d1f]"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[#424245]">Bảo hành (tháng)</label>
          <input
            type="number"
            min={0}
            max={120}
            value={v.warrantyMonths}
            onChange={(e) => onUpdate(v.id, { warrantyMonths: e.target.value })}
            className={`h-11 w-full rounded-xl border bg-white px-3 text-sm text-[#1d1d1f] ${
              wmErr ? 'border-[#e30000]' : 'border-[#d2d2d7]'
            }`}
          />
          {wmErr && (
            <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
              {wmErr}
            </p>
          )}
        </div>
      </div>

      <div className="space-y-3">
        <div className="max-w-xs">
          <label className="mb-1 block text-xs font-medium text-[#424245]">Tình trạng hàng</label>
          <select
            value={v.conditionGrade}
            onChange={(e) =>
              onUpdate(v.id, {
                conditionGrade: e.target.value as 'new' | 'used_a' | 'used_b',
              })
            }
            className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm text-[#1d1d1f]"
          >
            <option value="new">Máy mới 100% (new)</option>
            <option value="used_a">Máy cũ loại A (used_a)</option>
            <option value="used_b">Máy cũ loại B (used_b)</option>
          </select>
        </div>

        <VariantImageEditor
          images={v.images}
          variantIndex={idx}
          onChange={handleImagesChange}
        />
      </div>
    </div>
  );
});

export function ProductEditorModal({
  editing,
  categories,
  onClose,
  onSaved,
}: ProductEditorModalProps) {
  const activeCategories = useMemo(() => categories.filter((c) => c.active), [categories]);

  const [name, setName] = useState(() => editing?.name ?? '');
  const [brand, setBrand] = useState(() => editing?.brand ?? '');
  const [categoryId, setCategoryId] = useState(
    () => editing?.categoryId ?? activeCategories[0]?._id ?? '',
  );
  const [pendingCategorySwitch, setPendingCategorySwitch] = useState<string | null>(null);
  const [violator, setViolator] = useState(() => editing?.violator ?? '');
  const [tagline, setTagline] = useState(() => editing?.tagline ?? '');
  const [description, setDescription] = useState(() => editing?.description ?? '');
  const [cardTheme, setCardTheme] = useState<'light' | 'dark'>(
    () => editing?.cardTheme ?? 'light',
  );
  const [isFeatured, setIsFeatured] = useState(() => Boolean(editing?.isFeatured));
  const [active, setActive] = useState(() => editing?.active ?? true);
  const [specifications, setSpecifications] = useState<Record<string, unknown>>(() =>
    editing ? { ...editing.specifications } : {},
  );
  const [arrayTagInputs, setArrayTagInputs] = useState<Record<string, string>>({});
  const [variants, setVariants] = useState<DraftVariant[]>(() =>
    editing ? toDraftVariants(editing.variants) : [createEmptyVariant()],
  );
  const { config: seoGlobal } = useSeoConfig();
  const [seoOpen, setSeoOpen] = useState(false);
  const [seoDraft, setSeoDraft] = useState<ProductSeoDTO>(() => ({
    focusKeyword: editing?.seo?.focusKeyword ?? '',
    metaTitle: editing?.seo?.metaTitle ?? '',
    metaDescription: editing?.seo?.metaDescription ?? '',
    ogImage: editing?.seo?.ogImage ?? '',
    canonicalUrl: editing?.seo?.canonicalUrl ?? '',
    noindex: Boolean(editing?.seo?.noindex),
  }));

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formBannerError, setFormBannerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saving, onClose]);

  const selectedCategory = useMemo(
    () => categories.find((c) => c._id === categoryId) ?? null,
    [categories, categoryId],
  );

  const sortedAttributes = useMemo(() => {
    if (!selectedCategory) return [];
    return [...selectedCategory.attributes].sort(
      (a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0),
    );
  }, [selectedCategory]);

  const liveVariantErrors = useMemo(() => validateVariantsDraft(variants), [variants]);
  const combinedErrors = useMemo(
    () => ({ ...fieldErrors, ...liveVariantErrors }),
    [fieldErrors, liveVariantErrors],
  );

  const updateVariant = useCallback((id: string, patch: Partial<DraftVariant>) => {
    setVariants((prev) => prev.map((v) => (v.id === id ? { ...v, ...patch } : v)));
  }, []);

  const removeVariant = useCallback((id: string) => {
    setVariants((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleCategoryChange = (nextCatId: string) => {
    if (nextCatId === categoryId) return;
    const hasSpecValues = Object.values(specifications).some(
      (v) => v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0),
    );
    if (hasSpecValues) {
      setPendingCategorySwitch(nextCatId);
      return;
    }
    setCategoryId(nextCatId);
    setSpecifications({});
  };

  const confirmCategorySwitch = (clearSpecs: boolean) => {
    if (!pendingCategorySwitch) return;
    setCategoryId(pendingCategorySwitch);
    if (clearSpecs) setSpecifications({});
    setPendingCategorySwitch(null);
  };

  const updateSpec = (key: string, value: unknown) => {
    setSpecifications((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => {
      if (!prev[`specifications.${key}`]) return prev;
      const next = { ...prev };
      delete next[`specifications.${key}`];
      return next;
    });
  };

  const addArrayTag = (attrKey: string, rawVal: string) => {
    const tag = rawVal.trim();
    if (!tag) return;
    const current = Array.isArray(specifications[attrKey])
      ? (specifications[attrKey] as string[])
      : [];
    if (!current.includes(tag)) {
      updateSpec(attrKey, [...current, tag]);
    }
    setArrayTagInputs((prev) => ({ ...prev, [attrKey]: '' }));
  };

  const removeArrayTag = (attrKey: string, tag: string) => {
    const current = Array.isArray(specifications[attrKey])
      ? (specifications[attrKey] as string[])
      : [];
    updateSpec(
      attrKey,
      current.filter((item) => item !== tag),
    );
  };

  function validateBeforeSubmit(): Record<string, string> {
    const errs: Record<string, string> = {};
    if (!name.trim()) errs.name = 'Tên sản phẩm là bắt buộc.';
    if (!brand.trim()) errs.brand = 'Thương hiệu là bắt buộc.';
    if (!categoryId) errs.categoryId = 'Vui lòng chọn danh mục sản phẩm.';

    if (selectedCategory) {
      for (const attr of selectedCategory.attributes) {
        const val = specifications[attr.key];
        const isEmpty =
          val === undefined ||
          val === null ||
          val === '' ||
          (Array.isArray(val) && val.length === 0);
        if (attr.required && isEmpty && attr.type !== 'boolean') {
          errs[`specifications.${attr.key}`] = `Thuộc tính "${attr.label}" là bắt buộc.`;
        }
        if (attr.type === 'number' && !isEmpty && !Number.isFinite(Number(val))) {
          errs[`specifications.${attr.key}`] = `"${attr.label}" phải là giá trị số hợp lệ.`;
        }
      }
    }

    return { ...errs, ...validateVariantsDraft(variants) };
  }

  async function handleSave() {
    setFormBannerError(null);
    const validationErrors = validateBeforeSubmit();
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      setFormBannerError('Vui lòng hoàn thiện các trường bắt buộc và sửa lỗi biến thể SKU.');
      return;
    }

    const cleanSpecs: Record<string, unknown> = {};
    if (selectedCategory) {
      for (const attr of selectedCategory.attributes) {
        const val = specifications[attr.key];
        if (attr.type === 'boolean') {
          if (val !== undefined) cleanSpecs[attr.key] = Boolean(val);
        } else if (attr.type === 'number') {
          if (val !== undefined && val !== '' && Number.isFinite(Number(val))) {
            cleanSpecs[attr.key] = Number(val);
          }
        } else if (attr.type === 'array') {
          if (Array.isArray(val) && val.length > 0) {
            cleanSpecs[attr.key] = val;
          }
        } else if (typeof val === 'string' && val.trim()) {
          cleanSpecs[attr.key] = val.trim();
        }
      }
    }

    const payloadVariants = variants.map((v) => ({
      sku: v.sku.trim().toUpperCase(),
      color: v.color.trim(),
      colorHex: v.colorHex.trim() || undefined,
      storageGb: v.storageGb.trim() ? Number(v.storageGb) : undefined,
      ramGb: v.ramGb.trim() ? Number(v.ramGb) : undefined,
      conditionGrade: v.conditionGrade,
      price: v.price.trim(),
      originalPrice: v.originalPrice.trim() || undefined,
      warrantyMonths: Number(v.warrantyMonths),
      images: v.images.map((s) => s.trim()).filter(Boolean),
      active: v.active,
    }));

    const payload = {
      name: name.trim(),
      brand: brand.trim(),
      categoryId,
      violator: violator.trim() || undefined,
      tagline: tagline.trim() || undefined,
      description: description.trim() || undefined,
      cardTheme,
      isFeatured,
      active,
      specifications: cleanSpecs,
      variants: payloadVariants,
      seo: {
        focusKeyword: seoDraft.focusKeyword?.trim() || undefined,
        metaTitle: seoDraft.metaTitle?.trim() || undefined,
        metaDescription: seoDraft.metaDescription?.trim() || undefined,
        ogImage: seoDraft.ogImage?.trim() || undefined,
        canonicalUrl: seoDraft.canonicalUrl?.trim() || undefined,
        noindex: Boolean(seoDraft.noindex),
      },
    };

    setSaving(true);
    try {
      if (editing) {
        await api.patch(`/products/${editing._id}`, payload);
        toast.success(`Đã cập nhật sản phẩm "${name.trim()}".`);
      } else {
        await api.post('/products', payload);
        toast.success(`Đã tạo sản phẩm "${name.trim()}" cùng ${payloadVariants.length} SKU.`);
      }
      onClose();
      await onSaved();
    } catch (err) {
      const parsed = parseApiError(err);
      setFieldErrors(parsed.fieldErrors ?? {});
      setFormBannerError(parsed.message);
      toast.error(parsed.message);
    } finally {
      setSaving(false);
    }
  }

  function renderDynamicSpecControl(attr: CategoryAttributeDef) {
    const errKey = `specifications.${attr.key}`;
    const err = combinedErrors[errKey];
    const val = specifications[attr.key];

    return (
      <div key={attr.key} className="space-y-1.5">
        <label className="block text-xs font-semibold text-[#424245]">
          {attr.label}
          {attr.unit ? ` (${attr.unit})` : ''}
          {attr.required && <span className="ml-0.5 text-[#e30000]">*</span>}
        </label>

        {attr.type === 'boolean' ? (
          <label className="inline-flex h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-[#d2d2d7] bg-white px-3.5 text-sm text-[#1d1d1f]">
            <input
              type="checkbox"
              checked={Boolean(val)}
              onChange={(e) => updateSpec(attr.key, e.target.checked)}
              className="size-4 accent-[#0071e3]"
            />
            Có hỗ trợ {attr.label}
          </label>
        ) : attr.type === 'enum' ? (
          <select
            value={String(val ?? '')}
            onChange={(e) => updateSpec(attr.key, e.target.value)}
            className={`h-11 w-full rounded-xl border bg-white px-3.5 text-sm text-[#1d1d1f] ${
              err ? 'border-[#e30000]' : 'border-[#d2d2d7] focus:border-[#0071e3]'
            }`}
          >
            <option value="">-- Chọn {attr.label} --</option>
            {(attr.options ?? []).map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        ) : attr.type === 'array' ? (
          <div
            className={`rounded-xl border bg-white p-3 space-y-2.5 ${
              err ? 'border-[#e30000]' : 'border-[#d2d2d7]'
            }`}
          >
            {attr.options && attr.options.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {attr.options.map((opt) => {
                  const arr = Array.isArray(val) ? (val as string[]) : [];
                  const selected = arr.includes(opt);
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() =>
                        updateSpec(
                          attr.key,
                          selected ? arr.filter((x) => x !== opt) : [...arr, opt],
                        )
                      }
                      className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
                        selected
                          ? 'bg-[#0071e3] text-white'
                          : 'bg-[#f5f5f7] text-[#1d1d1f] hover:bg-[#e8e8ed]'
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex gap-2">
              <input
                type="text"
                value={arrayTagInputs[attr.key] ?? ''}
                onChange={(e) =>
                  setArrayTagInputs((prev) => ({ ...prev, [attr.key]: e.target.value }))
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    addArrayTag(attr.key, arrayTagInputs[attr.key] ?? '');
                  }
                }}
                placeholder="Nhập giá trị rồi nhấn Enter..."
                className="h-9 flex-1 rounded-lg border border-[#d2d2d7] px-3 text-xs text-[#1d1d1f]"
              />
              <button
                type="button"
                onClick={() => addArrayTag(attr.key, arrayTagInputs[attr.key] ?? '')}
                className="rounded-lg bg-[#f5f5f7] px-3 text-xs font-semibold text-[#1d1d1f] hover:bg-[#e8e8ed] cursor-pointer"
              >
                Thêm
              </button>
            </div>

            {Array.isArray(val) && val.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {(val as string[]).map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 rounded-full bg-[#e8f2fc] px-2.5 py-0.5 text-xs font-medium text-[#0066cc]"
                  >
                    {tag}
                    <button
                      type="button"
                      onClick={() => removeArrayTag(attr.key, tag)}
                      aria-label={`Bỏ ${tag}`}
                      className="text-[#0066cc] hover:text-[#e30000] cursor-pointer"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="relative">
            <input
              type={attr.type === 'number' ? 'number' : 'text'}
              value={val === undefined || val === null ? '' : String(val)}
              onChange={(e) => updateSpec(attr.key, e.target.value)}
              placeholder={`Nhập ${attr.label.toLowerCase()}...`}
              className={`h-11 w-full rounded-xl border bg-white px-3.5 pr-14 text-sm text-[#1d1d1f] ${
                err ? 'border-[#e30000]' : 'border-[#d2d2d7] focus:border-[#0071e3]'
              }`}
            />
            {attr.unit && (
              <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-[#6e6e73]">
                {attr.unit}
              </span>
            )}
          </div>
        )}

        {err && (
          <p role="alert" className="text-xs font-medium text-[#e30000]">
            {err}
          </p>
        )}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="prod-editor-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-[28px] bg-[#f5f5f7] shadow-[2px_12px_36px_rgba(0,0,0,0.22)]"
        style={{ contain: 'layout style' }}
      >
        <div className="flex items-center justify-between gap-4 border-b border-[#e8e8ed] bg-white px-6 py-4">
          <div>
            <h2 id="prod-editor-title" className="text-xl font-semibold text-[#1d1d1f]">
              {editing ? `Chỉnh sửa: ${editing.name}` : 'Thêm sản phẩm & SKU mới'}
            </h2>
            <p className="text-xs text-[#6e6e73]">
              Chọn danh mục để sinh form thông số kỹ thuật động và khai báo các biến thể SKU.
            </p>
          </div>
          <button
            type="button"
            onClick={() => !saving && onClose()}
            aria-label="Đóng hộp thoại"
            className="sk-iconcontrol cursor-pointer"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {formBannerError && (
            <div
              role="alert"
              className="rounded-2xl bg-[#fdecec] px-4 py-3 text-sm font-medium text-[#c40000]"
            >
              {formBannerError}
            </div>
          )}

          {/* Section 1: Product Basic Info */}
          <div className="rounded-[24px] bg-white p-5 shadow-xs space-y-4">
            <h3 className="text-base font-semibold text-[#1d1d1f]">1. Thông tin chung</h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label htmlFor="prod-name" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                  Tên sản phẩm <span className="text-[#e30000]">*</span>
                </label>
                <input
                  id="prod-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="iPhone 16 Pro Max"
                  className={`h-11 w-full rounded-xl border px-3.5 text-[15px] text-[#1d1d1f] ${
                    combinedErrors.name ? 'border-[#e30000]' : 'border-[#d2d2d7] focus:border-[#0071e3]'
                  }`}
                />
                {combinedErrors.name && (
                  <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
                    {combinedErrors.name}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="prod-brand" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                  Thương hiệu <span className="text-[#e30000]">*</span>
                </label>
                <input
                  id="prod-brand"
                  type="text"
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  placeholder="Apple, Samsung, Xiaomi..."
                  className={`h-11 w-full rounded-xl border px-3.5 text-[15px] text-[#1d1d1f] ${
                    combinedErrors.brand ? 'border-[#e30000]' : 'border-[#d2d2d7] focus:border-[#0071e3]'
                  }`}
                />
                {combinedErrors.brand && (
                  <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
                    {combinedErrors.brand}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="prod-cat" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                  Danh mục động <span className="text-[#e30000]">*</span>
                </label>
                <select
                  id="prod-cat"
                  value={categoryId}
                  onChange={(e) => handleCategoryChange(e.target.value)}
                  className={`h-11 w-full rounded-xl border bg-white px-3.5 text-[15px] text-[#1d1d1f] ${
                    combinedErrors.categoryId
                      ? 'border-[#e30000]'
                      : 'border-[#d2d2d7] focus:border-[#0071e3]'
                  }`}
                >
                  <option value="">-- Chọn danh mục --</option>
                  {activeCategories.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.name} ({c.attributes.length} thuộc tính)
                    </option>
                  ))}
                </select>
                {combinedErrors.categoryId && (
                  <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
                    {combinedErrors.categoryId}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="prod-violator" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                  Nhãn nổi bật (Violator)
                </label>
                <input
                  id="prod-violator"
                  type="text"
                  value={violator}
                  onChange={(e) => setViolator(e.target.value)}
                  placeholder="Mới, Bán chạy, Ưu đãi..."
                  className="h-11 w-full rounded-xl border border-[#d2d2d7] px-3.5 text-[15px] text-[#1d1d1f]"
                />
              </div>

              <div>
                <label htmlFor="prod-theme" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                  Giao diện thẻ Storefront
                </label>
                <select
                  id="prod-theme"
                  value={cardTheme}
                  onChange={(e) => setCardTheme(e.target.value as 'light' | 'dark')}
                  className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-white px-3.5 text-[15px] text-[#1d1d1f]"
                >
                  <option value="light">Sáng (Light Card)</option>
                  <option value="dark">Tối (Dark Editorial Card)</option>
                </select>
              </div>
            </div>

            {pendingCategorySwitch && (
              <div
                role="alert"
                className="flex flex-col gap-3 rounded-2xl border border-[#f56300]/30 bg-[#fff4eb] p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-2.5 text-sm text-[#b64400]">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">
                      Bạn đang đổi danh mục khi sản phẩm đã có thông số kỹ thuật!
                    </p>
                    <p className="text-xs">
                      Các thuộc tính không thuộc danh mục mới sẽ bị bỏ qua khi lưu. Bạn muốn xóa sạch thông số cũ hay giữ lại các khóa trùng?
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => confirmCategorySwitch(true)}
                    className="rounded-full bg-[#b64400] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                  >
                    Đổi & xóa thông số cũ
                  </button>
                  <button
                    type="button"
                    onClick={() => confirmCategorySwitch(false)}
                    className="rounded-full border border-[#b64400] px-3.5 py-1.5 text-xs font-semibold text-[#b64400] cursor-pointer"
                  >
                    Đổi & giữ khóa trùng
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingCategorySwitch(null)}
                    className="rounded-full bg-white px-3.5 py-1.5 text-xs font-medium text-[#424245] cursor-pointer"
                  >
                    Hủy
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="prod-tagline" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                  Câu giới thiệu ngắn (Tagline)
                </label>
                <input
                  id="prod-tagline"
                  type="text"
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  placeholder="Thiết kế Titan cấp độ hàng không vũ trụ."
                  className="h-11 w-full rounded-xl border border-[#d2d2d7] px-3.5 text-sm text-[#1d1d1f]"
                />
              </div>
              <div>
                <label htmlFor="prod-desc" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                  Mô tả chi tiết
                </label>
                <input
                  id="prod-desc"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Thông tin nổi bật của sản phẩm..."
                  className="h-11 w-full rounded-xl border border-[#d2d2d7] px-3.5 text-sm text-[#1d1d1f]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-6 pt-1">
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-[#1d1d1f]">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="size-4 accent-[#0071e3]"
                />
                Đang kinh doanh (active)
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-[#1d1d1f]">
                <input
                  type="checkbox"
                  checked={isFeatured}
                  onChange={(e) => setIsFeatured(e.target.checked)}
                  className="size-4 accent-[#0071e3]"
                />
                Hiển thị trên kệ nổi bật trang chủ
              </label>
            </div>
          </div>

          {/* Section 2: Dynamic Specifications */}
          <div className="rounded-[24px] bg-white p-5 shadow-xs space-y-4">
            <div>
              <h3 className="text-base font-semibold text-[#1d1d1f]">
                2. Thông số kỹ thuật động ({selectedCategory?.name ?? 'Chưa chọn danh mục'})
              </h3>
              <p className="text-xs text-[#6e6e73]">
                Sinh tự động từ <code className="font-mono">category.attributes[]</code> (schema v{selectedCategory?.schemaVersion ?? 1}).
              </p>
            </div>

            {!selectedCategory ? (
              <p className="text-sm text-[#6e6e73]">
                Vui lòng chọn danh mục ở mục 1 để hiển thị các trường thông số tương ứng.
              </p>
            ) : sortedAttributes.length === 0 ? (
              <p className="text-sm text-[#6e6e73]">
                Danh mục này chưa khai báo thuộc tính kỹ thuật động.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {sortedAttributes.map((attr) => renderDynamicSpecControl(attr))}
              </div>
            )}
          </div>

          {/* Section 3: Embedded Variants / SKU Editor (Memoized VariantCards) */}
          <div className="rounded-[24px] bg-white p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-[#1d1d1f]">
                  3. Danh sách Biến thể / SKU ({variants.length})
                </h3>
                <p className="text-xs text-[#6e6e73]">
                  Mã SKU phải duy nhất trong sản phẩm và toàn hệ thống. Giá nhập bằng số nguyên VND.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setVariants((prev) => [...prev, createEmptyVariant()])}
                className="sk-btn sk-btn-secondary px-3.5 py-2 text-xs"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                Thêm biến thể SKU
              </button>
            </div>

            {combinedErrors.variants && (
              <p role="alert" className="text-xs font-medium text-[#e30000]">
                {combinedErrors.variants}
              </p>
            )}

            <div className="space-y-4">
              {variants.map((v, idx) => (
                <VariantCard
                  key={v.id}
                  variant={v}
                  index={idx}
                  canRemove={variants.length > 1}
                  skuErr={combinedErrors[`variants[${idx}].sku`]}
                  colorErr={combinedErrors[`variants[${idx}].color`]}
                  priceErr={combinedErrors[`variants[${idx}].price`]}
                  origErr={combinedErrors[`variants[${idx}].originalPrice`]}
                  wmErr={combinedErrors[`variants[${idx}].warrantyMonths`]}
                  onUpdate={updateVariant}
                  onRemove={removeVariant}
                />
              ))}
            </div>
          </div>

          {/* Section 4: Yoast-style Product SEO Box */}
          <div className="rounded-[24px] bg-white p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setSeoOpen((o) => !o)}
                className="flex items-center gap-2 text-left bg-transparent border-0 p-0 cursor-pointer"
              >
                <Globe className="size-4 text-[#0071e3]" aria-hidden="true" />
                <div>
                  <h3 className="text-base font-semibold text-[#1d1d1f]">
                    4. Tối ưu SEO sản phẩm (Yoast / Rank Math)
                  </h3>
                  <p className="text-xs text-[#6e6e73]">
                    Thiết lập Từ khóa trọng tâm, Tiêu đề SEO, Meta Description và xem trước kết quả Google.
                  </p>
                </div>
                {seoOpen ? (
                  <ChevronUp className="size-4 text-[#6e6e73] ml-1" />
                ) : (
                  <ChevronDown className="size-4 text-[#6e6e73] ml-1" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  const auto = generateOptimizedProductSeo(
                    {
                      name: name || 'Smartphone',
                      brand: brand || 'Axist',
                      tagline,
                      minPrice: variants[0]?.price,
                      variants: variants.map((v) => ({
                        sku: v.sku,
                        color: v.color,
                        price: v.price,
                        warrantyMonths: Number(v.warrantyMonths) || 12,
                        images: v.images,
                        active: v.active,
                      })),
                      seo: seoDraft,
                    },
                    seoGlobal.siteName,
                    seoGlobal.titleSeparator,
                  );
                  setSeoDraft(auto);
                  setSeoOpen(true);
                  toast.info('Đã tạo gợi ý SEO chuẩn cho sản phẩm.');
                }}
                className="sk-btn sk-btn-secondary py-1.5 px-3 text-xs"
              >
                <Wand2 className="size-3.5" aria-hidden="true" />
                Tự động điền SEO
              </button>
            </div>

            {seoOpen && (
              <div className="space-y-4 pt-2 border-t border-[#e8e8ed]">
                <SeoSnippetBox
                  siteName={seoGlobal.siteName}
                  siteUrl={seoGlobal.siteUrl}
                  path={`/products/${editing?.slug || name.toLowerCase().replace(/\s+/g, '-')}`}
                  title={
                    seoDraft.metaTitle?.trim() ||
                    `${name || 'Sản phẩm'} Chính Hãng ${seoGlobal.titleSeparator} ${seoGlobal.siteName}`
                  }
                  description={seoDraft.metaDescription?.trim() || tagline || description || ''}
                  focusKeyword={seoDraft.focusKeyword}
                  ogImage={seoDraft.ogImage || variants[0]?.images?.[0] || seoGlobal.defaultOgImage}
                  noindex={seoDraft.noindex}
                />

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#424245]">
                      Từ khóa trọng tâm (Focus Keyword)
                    </label>
                    <input
                      type="text"
                      maxLength={100}
                      value={seoDraft.focusKeyword ?? ''}
                      onChange={(e) =>
                        setSeoDraft((p) => ({ ...p, focusKeyword: e.target.value }))
                      }
                      placeholder={`VD: ${name || 'iPhone 16 Pro Max'}`}
                      className="w-full min-h-[40px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#424245]">
                      Ảnh Open Graph (để trống = lấy ảnh biến thể đầu)
                    </label>
                    <input
                      type="text"
                      value={seoDraft.ogImage ?? ''}
                      onChange={(e) => setSeoDraft((p) => ({ ...p, ogImage: e.target.value }))}
                      placeholder="https://..."
                      className="w-full min-h-[40px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs font-mono"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <label className="font-semibold text-[#424245]">Tiêu đề SEO (Meta Title)</label>
                    <span className="text-[#6e6e73]">{(seoDraft.metaTitle ?? '').length}/60</span>
                  </div>
                  <input
                    type="text"
                    maxLength={120}
                    value={seoDraft.metaTitle ?? ''}
                    onChange={(e) => setSeoDraft((p) => ({ ...p, metaTitle: e.target.value }))}
                    className="w-full min-h-[40px] rounded-xl border border-[#d2d2d7] bg-white px-3 text-xs"
                  />
                  <SeoLengthBar
                    length={(seoDraft.metaTitle ?? '').length}
                    minGood={35}
                    maxGood={60}
                    maxHard={75}
                  />
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <label className="font-semibold text-[#424245]">Meta Description</label>
                    <span className="text-[#6e6e73]">
                      {(seoDraft.metaDescription ?? '').length}/160
                    </span>
                  </div>
                  <textarea
                    rows={2}
                    maxLength={320}
                    value={seoDraft.metaDescription ?? ''}
                    onChange={(e) =>
                      setSeoDraft((p) => ({ ...p, metaDescription: e.target.value }))
                    }
                    className="w-full rounded-xl border border-[#d2d2d7] bg-white p-2.5 text-xs"
                  />
                  <SeoLengthBar
                    length={(seoDraft.metaDescription ?? '').length}
                    minGood={120}
                    maxGood={160}
                    maxHard={190}
                  />
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1d1d1f] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(seoDraft.noindex)}
                    onChange={(e) => setSeoDraft((p) => ({ ...p, noindex: e.target.checked }))}
                    className="size-4 accent-[#0071e3]"
                  />
                  Ẩn sản phẩm này khỏi Google &amp; XML Sitemap (<code>noindex</code>)
                </label>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[#e8e8ed] bg-white px-6 py-4">
          <p className="text-xs text-[#6e6e73]">
            {Object.keys(liveVariantErrors).length > 0
              ? `Có ${Object.keys(liveVariantErrors).length} lỗi trong danh sách biến thể SKU.`
              : `${variants.length} biến thể sẵn sàng lưu.`}
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="sk-btn sk-btn-secondary-neutral"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={saving || Object.keys(liveVariantErrors).length > 0}
              onClick={() => void handleSave()}
              className="sk-btn sk-btn-primary"
            >
              {saving ? 'Đang lưu…' : editing ? 'Lưu cập nhật' : 'Tạo sản phẩm'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
