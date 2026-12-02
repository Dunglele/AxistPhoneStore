import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Edit3,
  Package,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { api, parseApiError } from '../../api/client';
import type {
  CategoryAttributeDef,
  CategoryDTO,
  ProductDTO,
  ProductVariantDTO,
  UserDTO,
} from '../../contracts/types';
import { hasPermission, ROLE_LABELS } from '../../contracts/permissions';
import { formatVnd } from '../../contracts/format';
import { StatusBadge } from '../../components/store/StatusBadge';
import {
  EmptyState,
  ErrorState,
  PageSkeleton,
  PermissionDeniedState,
} from '../../components/store/FeedbackStates';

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
  imagesText: string;
  active: boolean;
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
    imagesText: '',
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
    imagesText: Array.isArray(v.images) ? v.images.join('\n') : '',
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
      errors[`variants[${idx}].price`] = 'Giá bán phải là số nguyên VND không âm (không âm, không thập phân).';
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

export function ProductsPage() {
  const { user } = useOutletContext<{ user: UserDTO }>();
  const canRead = hasPermission(user, 'products:write') || hasPermission(user, 'categories:read');
  const canWrite = hasPermission(user, 'products:write');

  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  // Editor modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<ProductDTO | null>(null);
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [pendingCategorySwitch, setPendingCategorySwitch] = useState<string | null>(null);
  const [violator, setViolator] = useState('');
  const [tagline, setTagline] = useState('');
  const [description, setDescription] = useState('');
  const [cardTheme, setCardTheme] = useState<'light' | 'dark'>('light');
  const [isFeatured, setIsFeatured] = useState(false);
  const [active, setActive] = useState(true);
  const [specifications, setSpecifications] = useState<Record<string, unknown>>({});
  const [arrayTagInputs, setArrayTagInputs] = useState<Record<string, string>>({});
  const [variants, setVariants] = useState<DraftVariant[]>([]);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formBannerError, setFormBannerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [prodRes, catRes] = await Promise.all([
        api.get('/products', { params: { active: 'all', includeInactive: 'true', limit: 100 } }),
        api.get('/categories', { params: { active: 'all', limit: 100 } }),
      ]);
      setProducts(Array.isArray(prodRes.data?.data) ? (prodRes.data.data as ProductDTO[]) : []);
      setCategories(Array.isArray(catRes.data?.data) ? (catRes.data.data as CategoryDTO[]) : []);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (canRead) {
      void loadData();
    } else {
      setLoading(false);
    }
  }, [canRead, loadData]);

  useEffect(() => {
    if (!editorOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) setEditorOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editorOpen, saving]);

  const activeCategories = useMemo(
    () => categories.filter((c) => c.active),
    [categories],
  );

  const selectedCategory = useMemo(
    () => categories.find((c) => c._id === categoryId) ?? null,
    [categories, categoryId],
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'all' && p.categoryId !== categoryFilter) return false;
      if (statusFilter === 'active' && !p.active) return false;
      if (statusFilter === 'inactive' && p.active) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.variants.some((v) => v.sku.toLowerCase().includes(q))
      );
    });
  }, [products, search, categoryFilter, statusFilter]);

  const liveVariantErrors = useMemo(() => validateVariantsDraft(variants), [variants]);
  const combinedErrors = useMemo(
    () => ({ ...fieldErrors, ...liveVariantErrors }),
    [fieldErrors, liveVariantErrors],
  );

  function openCreate() {
    const defaultCat = activeCategories[0]?._id ?? '';
    setEditing(null);
    setName('');
    setBrand('');
    setCategoryId(defaultCat);
    setPendingCategorySwitch(null);
    setViolator('');
    setTagline('');
    setDescription('');
    setCardTheme('light');
    setIsFeatured(false);
    setActive(true);
    setSpecifications({});
    setArrayTagInputs({});
    setVariants([createEmptyVariant()]);
    setFieldErrors({});
    setFormBannerError(null);
    setEditorOpen(true);
  }

  function openEdit(prod: ProductDTO) {
    setEditing(prod);
    setName(prod.name);
    setBrand(prod.brand);
    setCategoryId(prod.categoryId);
    setPendingCategorySwitch(null);
    setViolator(prod.violator ?? '');
    setTagline(prod.tagline ?? '');
    setDescription(prod.description ?? '');
    setCardTheme(prod.cardTheme ?? 'light');
    setIsFeatured(Boolean(prod.isFeatured));
    setActive(prod.active);
    setSpecifications({ ...prod.specifications });
    setArrayTagInputs({});
    setVariants(toDraftVariants(prod.variants));
    setFieldErrors({});
    setFormBannerError(null);
    setEditorOpen(true);
  }

  function handleCategoryChange(nextCatId: string) {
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
  }

  function confirmCategorySwitch(clearSpecs: boolean) {
    if (!pendingCategorySwitch) return;
    setCategoryId(pendingCategorySwitch);
    if (clearSpecs) {
      setSpecifications({});
    }
    setPendingCategorySwitch(null);
  }

  function updateSpec(key: string, value: unknown) {
    setSpecifications((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => {
      if (!prev[`specifications.${key}`]) return prev;
      const next = { ...prev };
      delete next[`specifications.${key}`];
      return next;
    });
  }

  function updateVariant(id: string, patch: Partial<DraftVariant>) {
    setVariants((prev) => prev.map((v) => (v.id === id ? { ...v, ...patch } : v)));
  }

  function addArrayTag(attrKey: string, rawVal: string) {
    const tag = rawVal.trim();
    if (!tag) return;
    const current = Array.isArray(specifications[attrKey])
      ? (specifications[attrKey] as string[])
      : [];
    if (!current.includes(tag)) {
      updateSpec(attrKey, [...current, tag]);
    }
    setArrayTagInputs((prev) => ({ ...prev, [attrKey]: '' }));
  }

  function removeArrayTag(attrKey: string, tag: string) {
    const current = Array.isArray(specifications[attrKey])
      ? (specifications[attrKey] as string[])
      : [];
    updateSpec(
      attrKey,
      current.filter((item) => item !== tag),
    );
  }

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

    // Build clean specifications matching current category schema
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
      images: v.imagesText
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter(Boolean),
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
      setEditorOpen(false);
      await loadData();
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

  if (!canRead) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Bạn không có quyền truy cập quản lý Sản phẩm"
          roleLabel={ROLE_LABELS[user.role] ?? user.role}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 px-4 lg:px-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#0071e3]">
            UI06 · Product & Embedded SKU Variants
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#1d1d1f] sm:text-[28px]">
            Sản phẩm & Biến thể SKU
          </h1>
          <p className="mt-1 text-[15px] text-[#6e6e73]">
            Biểu mẫu thông số kỹ thuật tự động thay đổi theo danh mục. Mỗi biến thể sở hữu một mã SKU duy nhất toàn hệ thống.
          </p>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={openCreate}
            disabled={activeCategories.length === 0}
            className="sk-btn sk-btn-primary shrink-0"
          >
            <Plus className="size-4" aria-hidden="true" />
            Thêm sản phẩm mới
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-[24px] bg-white p-4 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] md:grid-cols-12">
        <div className="relative md:col-span-6">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[#86868b]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm tên sản phẩm, thương hiệu hoặc mã SKU..."
            className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-white pl-10 pr-4 text-[15px] text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20"
          />
        </div>
        <select
          aria-label="Lọc theo danh mục"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="h-11 rounded-xl border border-[#d2d2d7] bg-white px-3.5 text-[15px] text-[#1d1d1f] md:col-span-3"
        >
          <option value="all">Tất cả danh mục</option>
          {categories.map((c) => (
            <option key={c._id} value={c._id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Lọc trạng thái kinh doanh"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
          className="h-11 rounded-xl border border-[#d2d2d7] bg-white px-3.5 text-[15px] text-[#1d1d1f] md:col-span-3"
        >
          <option value="all">Tất cả trạng thái</option>
          <option value="active">Đang kinh doanh</option>
          <option value="inactive">Đã ngừng bán</option>
        </select>
      </div>

      {/* Product Table */}
      {loading ? (
        <PageSkeleton variant="table" />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadData()} />
      ) : filteredProducts.length === 0 ? (
        <EmptyState
          icon={<Package className="size-7" aria-hidden="true" />}
          title="Không tìm thấy sản phẩm"
          description="Thử xóa bộ lọc tìm kiếm hoặc tạo sản phẩm mới cùng danh sách SKU."
          action={
            canWrite && activeCategories.length > 0 ? (
              <button type="button" onClick={openCreate} className="sk-btn sk-btn-primary">
                <Plus className="size-4" aria-hidden="true" />
                Thêm sản phẩm
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="overflow-hidden rounded-[28px] bg-white shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#e8e8ed] bg-[#fafafc] text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
                  <th className="px-5 py-3.5">Sản phẩm</th>
                  <th className="px-4 py-3.5">Danh mục</th>
                  <th className="px-4 py-3.5">Biến thể / SKU</th>
                  <th className="px-4 py-3.5">Giá thấp nhất</th>
                  <th className="px-4 py-3.5">Tồn khả dụng</th>
                  <th className="px-4 py-3.5">Trạng thái</th>
                  {canWrite && <th className="px-5 py-3.5 text-right">Thao tác</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e8e8ed]">
                {filteredProducts.map((p) => {
                  const thumb = p.variants.find((v) => v.images?.[0])?.images?.[0];
                  return (
                    <tr key={p._id} className="hover:bg-[#f5f5f7]/60">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3.5">
                          <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[#f5f5f7]">
                            {thumb ? (
                              <img
                                src={thumb}
                                alt={p.name}
                                className="size-10 object-contain"
                                loading="lazy"
                              />
                            ) : (
                              <Package className="size-5 text-[#86868b]" aria-hidden="true" />
                            )}
                          </div>
                          <div>
                            <p className="font-semibold text-[#1d1d1f]">{p.name}</p>
                            <p className="text-xs text-[#6e6e73]">
                              {p.brand} ·{' '}
                              {p.trackingMode === 'serialized' ? 'IMEI/Serial' : 'Số lượng'}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4 text-[#424245]">
                        {p.categoryName ?? categories.find((c) => c._id === p.categoryId)?.name ?? '—'}
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex flex-wrap gap-1.5">
                          {p.variants.slice(0, 3).map((v) => (
                            <span
                              key={v.sku}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#f5f5f7] px-2 py-0.5 font-mono text-xs text-[#1d1d1f]"
                            >
                              {v.colorHex && (
                                <span
                                  className="size-2.5 rounded-full border border-black/15"
                                  style={{ backgroundColor: v.colorHex }}
                                  aria-hidden="true"
                                />
                              )}
                              {v.sku}
                            </span>
                          ))}
                          {p.variants.length > 3 && (
                            <span className="rounded-lg bg-[#e8e8ed] px-2 py-0.5 text-xs font-semibold text-[#424245]">
                              +{p.variants.length - 3}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-4 font-semibold text-[#1d1d1f]">
                        {formatVnd(p.minPrice ?? p.variants[0]?.price ?? '0')}
                      </td>
                      <td className="px-4 py-4">
                        <span className="font-semibold text-[#1d1d1f]">
                          {p.availableStock ?? 0}
                        </span>
                      </td>
                      <td className="px-4 py-4">
                        <StatusBadge
                          status={p.active ? 'active' : 'inactive'}
                          label={p.active ? 'Đang bán' : 'Ngừng bán'}
                        />
                      </td>
                      {canWrite && (
                        <td className="px-5 py-4 text-right">
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            className="sk-btn sk-btn-secondary px-3.5 py-1.5 text-xs"
                          >
                            <Edit3 className="size-3.5" aria-hidden="true" />
                            Sửa
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Product Modal */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 backdrop-blur-xs sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="prod-editor-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setEditorOpen(false);
          }}
        >
          <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-[28px] bg-[#f5f5f7] shadow-[2px_12px_36px_rgba(0,0,0,0.22)]">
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
                onClick={() => !saving && setEditorOpen(false)}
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
                        combinedErrors.categoryId ? 'border-[#e30000]' : 'border-[#d2d2d7] focus:border-[#0071e3]'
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

                {/* Warning when switching category on a draft with specifications */}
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
                        className="rounded-full bg-white px-3 py-1.5 text-xs font-medium text-[#424245] cursor-pointer"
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

              {/* Section 2: Dynamic Specifications from Category */}
              <div className="rounded-[24px] bg-white p-5 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-[#1d1d1f]">
                      2. Thông số kỹ thuật động ({selectedCategory?.name ?? 'Chưa chọn danh mục'})
                    </h3>
                    <p className="text-xs text-[#6e6e73]">
                      Sinh tự động từ <code className="font-mono">category.attributes[]</code> (schema v{selectedCategory?.schemaVersion ?? 1}).
                    </p>
                  </div>
                </div>

                {!selectedCategory ? (
                  <p className="text-sm text-[#6e6e73]">
                    Vui lòng chọn danh mục ở mục 1 để hiển thị các trường thông số tương ứng.
                  </p>
                ) : selectedCategory.attributes.length === 0 ? (
                  <p className="text-sm text-[#6e6e73]">
                    Danh mục này chưa khai báo thuộc tính kỹ thuật động.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {[...selectedCategory.attributes]
                      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0))
                      .map((attr) => renderDynamicSpecControl(attr))}
                  </div>
                )}
              </div>

              {/* Section 3: Embedded Variants / SKU Editor */}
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
                  {variants.map((v, idx) => {
                    const skuErr = combinedErrors[`variants[${idx}].sku`];
                    const colorErr = combinedErrors[`variants[${idx}].color`];
                    const priceErr = combinedErrors[`variants[${idx}].price`];
                    const origErr = combinedErrors[`variants[${idx}].originalPrice`];
                    const wmErr = combinedErrors[`variants[${idx}].warrantyMonths`];
                    return (
                      <div
                        key={v.id}
                        className="rounded-2xl border border-[#e8e8ed] bg-[#fafafc] p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-[#6e6e73]">
                              Biến thể #{idx + 1}
                            </span>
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
                                onChange={(e) => updateVariant(v.id, { active: e.target.checked })}
                                className="size-4 accent-[#0071e3]"
                              />
                              Đang bán
                            </label>
                            {variants.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setVariants((prev) => prev.filter((item) => item.id !== v.id))
                                }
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
                              onChange={(e) =>
                                updateVariant(v.id, { sku: e.target.value.toUpperCase() })
                              }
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
                              onChange={(e) => updateVariant(v.id, { color: e.target.value })}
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
                            <label className="mb-1 block text-xs font-medium text-[#424245]">
                              Mã màu Hex
                            </label>
                            <div className="flex items-center gap-2">
                              <input
                                type="color"
                                value={/^#[0-9a-fA-F]{6}$/.test(v.colorHex) ? v.colorHex : '#1d1d1f'}
                                onChange={(e) => updateVariant(v.id, { colorHex: e.target.value })}
                                aria-label={`Chọn màu cho biến thể ${idx + 1}`}
                                className="h-11 w-12 shrink-0 cursor-pointer rounded-xl border border-[#d2d2d7] bg-white p-1"
                              />
                              <input
                                type="text"
                                value={v.colorHex}
                                onChange={(e) => updateVariant(v.id, { colorHex: e.target.value })}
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
                              onChange={(e) => updateVariant(v.id, { price: e.target.value })}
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
                              onChange={(e) =>
                                updateVariant(v.id, { originalPrice: e.target.value })
                              }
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
                            <label className="mb-1 block text-xs font-medium text-[#424245]">
                              Dung lượng (GB)
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={v.storageGb}
                              onChange={(e) => updateVariant(v.id, { storageGb: e.target.value })}
                              placeholder="256"
                              className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm text-[#1d1d1f]"
                            />
                          </div>

                          <div>
                            <label className="mb-1 block text-xs font-medium text-[#424245]">
                              Bảo hành (tháng)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={120}
                              value={v.warrantyMonths}
                              onChange={(e) =>
                                updateVariant(v.id, { warrantyMonths: e.target.value })
                              }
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

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <div>
                            <label className="mb-1 block text-xs font-medium text-[#424245]">
                              Tình trạng hàng
                            </label>
                            <select
                              value={v.conditionGrade}
                              onChange={(e) =>
                                updateVariant(v.id, {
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

                          <div className="sm:col-span-2">
                            <label className="mb-1 block text-xs font-medium text-[#424245]">
                              URL hình ảnh (mỗi dòng hoặc dấu phẩy một URL)
                            </label>
                            <input
                              type="text"
                              value={v.imagesText}
                              onChange={(e) => updateVariant(v.id, { imagesText: e.target.value })}
                              placeholder="https://... hoặc /images/iphone.png"
                              className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm text-[#1d1d1f]"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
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
                  onClick={() => setEditorOpen(false)}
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
      )}
    </div>
  );
}
