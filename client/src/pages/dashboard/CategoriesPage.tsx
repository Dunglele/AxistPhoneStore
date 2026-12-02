import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { toast } from 'sonner';
import {
  ArrowDown,
  ArrowUp,
  Edit3,
  Eye,
  Filter,
  FolderTree,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api, parseApiError } from '../../api/client';
import type {
  AttributeType,
  CategoryAttributeDef,
  CategoryDTO,
  TrackingMode,
  UserDTO,
} from '../../contracts/types';
import { hasPermission, ROLE_LABELS } from '../../contracts/permissions';
import { StatusBadge } from '../../components/store/StatusBadge';
import {
  ConfirmActionModal,
  EmptyState,
  ErrorState,
  PageSkeleton,
  PermissionDeniedState,
} from '../../components/store/FeedbackStates';

interface DraftAttribute {
  id: string;
  key: string;
  label: string;
  type: AttributeType;
  unit: string;
  optionsText: string;
  required: boolean;
  filterable: boolean;
}

const ATTR_TYPE_LABELS: Record<AttributeType, string> = {
  string: 'Chuỗi văn bản (string)',
  number: 'Số học (number)',
  boolean: 'Đúng / Sai (boolean)',
  enum: 'Danh sách chọn một (enum)',
  array: 'Danh sách nhiều giá trị (array)',
};

const DANGEROUS_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

function makeAttrId(): string {
  return `attr_${Math.random().toString(36).slice(2, 10)}`;
}

function slugifyVN(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function toDraftAttributes(attrs: CategoryAttributeDef[]): DraftAttribute[] {
  return [...attrs]
    .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0))
    .map((a) => ({
      id: makeAttrId(),
      key: a.key,
      label: a.label,
      type: a.type,
      unit: a.unit ?? '',
      optionsText: Array.isArray(a.options) ? a.options.join(', ') : '',
      required: Boolean(a.required),
      filterable: Boolean(a.filterable),
    }));
}

function parseOptions(text: string): string[] {
  return text
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function validateAttributeDrafts(drafts: DraftAttribute[]): Record<string, string> {
  const errors: Record<string, string> = {};
  const seen = new Map<string, number>();

  drafts.forEach((attr, idx) => {
    const key = attr.key.trim();
    if (!key) {
      errors[`attributes[${idx}].key`] = 'Mã thuộc tính là bắt buộc.';
    } else if (key.startsWith('$') || key.includes('$')) {
      errors[`attributes[${idx}].key`] = 'Không được dùng ký tự "$" trong mã thuộc tính (chặn MongoDB operator injection).';
    } else if (key.includes('.') || DANGEROUS_KEYS.has(key)) {
      errors[`attributes[${idx}].key`] = 'Mã thuộc tính không được chứa dấu "." hoặc từ khóa nguy hiểm.';
    } else if (!/^[a-zA-Z][a-zA-Z0-9_]{0,49}$/.test(key)) {
      errors[`attributes[${idx}].key`] = 'Bắt đầu bằng chữ cái, chỉ gồm chữ, số và dấu "_".';
    } else if (seen.has(key)) {
      const firstIdx = seen.get(key)! + 1;
      errors[`attributes[${idx}].key`] = `Mã thuộc tính "${key}" bị trùng với dòng #${firstIdx}.`;
    } else {
      seen.set(key, idx);
    }

    if (!attr.label.trim()) {
      errors[`attributes[${idx}].label`] = 'Tên hiển thị là bắt buộc.';
    }

    if (attr.type === 'enum' && parseOptions(attr.optionsText).length === 0) {
      errors[`attributes[${idx}].options`] = 'Kiểu enum cần ít nhất 1 lựa chọn (ngăn cách bằng dấu phẩy).';
    }
  });

  return errors;
}

export function CategoriesPage() {
  const { user } = useOutletContext<{ user: UserDTO }>();
  const canRead = hasPermission(user, 'categories:read') || hasPermission(user, 'categories:write');
  const canWrite = hasPermission(user, 'categories:write');

  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | TrackingMode>('all');

  // Editor drawer/modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<CategoryDTO | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [trackingMode, setTrackingMode] = useState<TrackingMode>('serialized');
  const [active, setActive] = useState(true);
  const [attributes, setAttributes] = useState<DraftAttribute[]>([]);

  // Live preview interactive state
  const [previewTab, setPreviewTab] = useState<'both' | 'form' | 'filter'>('both');
  const [previewFormValues, setPreviewFormValues] = useState<Record<string, unknown>>({});
  const [previewFilterValues, setPreviewFilterValues] = useState<Record<string, string>>({});

  // Validation & submit state
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formBannerError, setFormBannerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [breakingModalMessage, setBreakingModalMessage] = useState<string | null>(null);

  const fetchCategories = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/categories', { params: { active: 'all', limit: 100 } });
      setCategories(Array.isArray(data?.data) ? (data.data as CategoryDTO[]) : []);
    } catch (err) {
      setError(parseApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (canRead) {
      void fetchCategories();
    } else {
      setLoading(false);
    }
  }, [canRead, fetchCategories]);

  // Escape to close editor
  useEffect(() => {
    if (!editorOpen || breakingModalMessage) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) setEditorOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editorOpen, saving, breakingModalMessage]);

  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    return categories.filter((c) => {
      if (modeFilter !== 'all' && c.trackingMode !== modeFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.slug.toLowerCase().includes(q)
      );
    });
  }, [categories, search, modeFilter]);

  const liveAttrErrors = useMemo(() => validateAttributeDrafts(attributes), [attributes]);
  const combinedErrors = useMemo(
    () => ({ ...fieldErrors, ...liveAttrErrors }),
    [fieldErrors, liveAttrErrors],
  );

  const previewDefinitions: CategoryAttributeDef[] = useMemo(
    () =>
      attributes
        .filter((a) => a.key.trim() && a.label.trim())
        .map((a, idx) => ({
          key: a.key.trim(),
          label: a.label.trim(),
          type: a.type,
          required: a.required,
          unit: a.unit.trim() || undefined,
          options:
            a.type === 'enum' || a.type === 'array' ? parseOptions(a.optionsText) : undefined,
          filterable: a.filterable,
          displayOrder: idx + 1,
        })),
    [attributes],
  );

  const filterablePreviewAttrs = useMemo(
    () => previewDefinitions.filter((a) => a.filterable),
    [previewDefinitions],
  );

  function openCreate() {
    setEditing(null);
    setName('');
    setCode('');
    setSlug('');
    setDescription('');
    setTrackingMode('serialized');
    setActive(true);
    setAttributes([
      {
        id: makeAttrId(),
        key: 'chipset',
        label: 'Vi xử lý',
        type: 'string',
        unit: '',
        optionsText: '',
        required: true,
        filterable: true,
      },
      {
        id: makeAttrId(),
        key: 'battery_mah',
        label: 'Dung lượng pin',
        type: 'number',
        unit: 'mAh',
        optionsText: '',
        required: false,
        filterable: true,
      },
    ]);
    setPreviewFormValues({});
    setPreviewFilterValues({});
    setFieldErrors({});
    setFormBannerError(null);
    setEditorOpen(true);
  }

  function openEdit(cat: CategoryDTO) {
    setEditing(cat);
    setName(cat.name);
    setCode(cat.code);
    setSlug(cat.slug);
    setDescription(cat.description ?? '');
    setTrackingMode(cat.trackingMode);
    setActive(cat.active);
    setAttributes(toDraftAttributes(cat.attributes || []));
    setPreviewFormValues({});
    setPreviewFilterValues({});
    setFieldErrors({});
    setFormBannerError(null);
    setEditorOpen(true);
  }

  function addAttribute() {
    setAttributes((prev) => [
      ...prev,
      {
        id: makeAttrId(),
        key: '',
        label: '',
        type: 'string',
        unit: '',
        optionsText: '',
        required: false,
        filterable: true,
      },
    ]);
  }

  function updateAttribute(id: string, patch: Partial<DraftAttribute>) {
    setAttributes((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  }

  function removeAttribute(id: string) {
    setAttributes((prev) => prev.filter((a) => a.id !== id));
  }

  function moveAttribute(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= attributes.length) return;
    setAttributes((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  }

  async function submitCategory(confirmBreakingChange = false) {
    setFormBannerError(null);
    const localErrors: Record<string, string> = {};
    if (!name.trim()) localErrors.name = 'Tên danh mục là bắt buộc.';
    const attrValidation = validateAttributeDrafts(attributes);
    const allErrors = { ...localErrors, ...attrValidation };

    if (Object.keys(allErrors).length > 0) {
      setFieldErrors(allErrors);
      setFormBannerError('Vui lòng kiểm tra và sửa các lỗi hiển thị bên dưới trước khi lưu.');
      return;
    }

    const payloadAttributes: CategoryAttributeDef[] = attributes.map((a, idx) => ({
      key: a.key.trim(),
      label: a.label.trim(),
      type: a.type,
      required: a.required,
      unit: a.unit.trim() || undefined,
      options:
        a.type === 'enum' || a.type === 'array' ? parseOptions(a.optionsText) : undefined,
      filterable: a.filterable,
      displayOrder: idx + 1,
    }));

    setSaving(true);
    try {
      if (editing) {
        await api.patch(`/categories/${editing._id}`, {
          name: name.trim(),
          slug: slug.trim() || slugifyVN(name),
          description: description.trim(),
          active,
          attributes: payloadAttributes,
          ...(confirmBreakingChange ? { confirmBreakingChange: true } : {}),
        });
        toast.success(`Đã cập nhật danh mục "${name.trim()}" (schema v${editing.schemaVersion + 1}).`);
      } else {
        await api.post('/categories', {
          name: name.trim(),
          code: code.trim() ? code.trim().toUpperCase() : undefined,
          slug: slug.trim() || slugifyVN(name),
          description: description.trim() || undefined,
          trackingMode,
          active,
          attributes: payloadAttributes,
        });
        toast.success(`Đã tạo danh mục động "${name.trim()}".`);
      }
      setBreakingModalMessage(null);
      setEditorOpen(false);
      await fetchCategories();
    } catch (err) {
      const parsed = parseApiError(err);
      if (parsed.code === 'CATEGORY_SCHEMA_BREAKING_CHANGE' && !confirmBreakingChange) {
        setBreakingModalMessage(parsed.message);
      } else {
        setFieldErrors(parsed.fieldErrors ?? {});
        setFormBannerError(parsed.message);
        toast.error(parsed.message);
      }
    } finally {
      setSaving(false);
    }
  }

  if (!canRead) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Bạn không có quyền xem Danh mục động"
          description="Cần quyền categories:read hoặc categories:write để truy cập cấu hình thuộc tính động."
          roleLabel={ROLE_LABELS[user.role] ?? user.role}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 px-4 lg:px-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#0071e3]">
            UI05 · NoSQL Dynamic Schema Showcase
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#1d1d1f] sm:text-[28px]">
            Danh mục động & Attribute Builder
          </h1>
          <p className="mt-1 text-[15px] text-[#6e6e73]">
            Định nghĩa thuộc tính linh hoạt cho từng loại sản phẩm. Form nhập hàng và bộ lọc cửa hàng tự động sinh từ schema.
          </p>
        </div>

        {canWrite && (
          <button type="button" onClick={openCreate} className="sk-btn sk-btn-primary shrink-0">
            <Plus className="size-4" aria-hidden="true" />
            Tạo danh mục mới
          </button>
        )}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 rounded-[24px] bg-white p-4 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[#86868b]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo tên, mã danh mục hoặc slug..."
            className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-white pl-10 pr-4 text-[15px] text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20"
          />
        </div>
        <select
          aria-label="Lọc theo chế độ theo dõi"
          value={modeFilter}
          onChange={(e) => setModeFilter(e.target.value as 'all' | TrackingMode)}
          className="h-11 rounded-xl border border-[#d2d2d7] bg-white px-3.5 text-[15px] text-[#1d1d1f] focus:border-[#0071e3] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20"
        >
          <option value="all">Tất cả kiểu theo dõi</option>
          <option value="serialized">Theo thiết bị (IMEI / Serial)</option>
          <option value="bulk">Theo số lượng (Phụ kiện Bulk)</option>
        </select>
      </div>

      {/* Main List */}
      {loading ? (
        <PageSkeleton variant="table" />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void fetchCategories()} />
      ) : filteredCategories.length === 0 ? (
        <EmptyState
          icon={<FolderTree className="size-7" aria-hidden="true" />}
          title="Chưa có danh mục phù hợp"
          description="Hãy tạo danh mục đầu tiên với các thuộc tính kỹ thuật động (ví dụ: Smartphone, Smartwatch, Tai nghe)."
          action={
            canWrite ? (
              <button type="button" onClick={openCreate} className="sk-btn sk-btn-primary">
                <Plus className="size-4" aria-hidden="true" />
                Tạo danh mục đầu tiên
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filteredCategories.map((cat) => (
            <article
              key={cat._id}
              className="flex flex-col justify-between rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-lg bg-[#f5f5f7] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#424245]">
                        {cat.code}
                      </span>
                      <StatusBadge
                        status={cat.active ? 'active' : 'inactive'}
                        label={cat.active ? 'Đang hoạt động' : 'Ngừng dùng'}
                      />
                      <span className="rounded-full bg-[#e8f2fc] px-2.5 py-0.5 text-xs font-semibold text-[#0066cc]">
                        schema v{cat.schemaVersion}
                      </span>
                    </div>
                    <h2 className="mt-2 text-xl font-semibold text-[#1d1d1f]">{cat.name}</h2>
                    <p className="mt-0.5 text-xs text-[#6e6e73]">
                      /{cat.slug} ·{' '}
                      {cat.trackingMode === 'serialized'
                        ? 'Theo từng thiết bị (IMEI/Serial)'
                        : 'Theo số lượng (Bulk)'}
                    </p>
                  </div>

                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => openEdit(cat)}
                      className="sk-btn sk-btn-secondary shrink-0 px-3.5 py-2 text-xs"
                    >
                      <Edit3 className="size-3.5" aria-hidden="true" />
                      Chỉnh sửa
                    </button>
                  )}
                </div>

                {cat.description && (
                  <p className="mt-3 text-sm text-[#424245]">{cat.description}</p>
                )}

                <div className="mt-4 border-t border-[#e8e8ed] pt-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#6e6e73]">
                    Định nghĩa thuộc tính động ({cat.attributes.length})
                  </p>
                  {cat.attributes.length === 0 ? (
                    <p className="mt-2 text-xs italic text-[#86868b]">
                      Chưa khai báo thuộc tính kỹ thuật nào.
                    </p>
                  ) : (
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {cat.attributes.map((attr) => (
                        <span
                          key={attr.key}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#f5f5f7] px-2.5 py-1 text-xs text-[#1d1d1f]"
                        >
                          <span className="font-semibold">{attr.label}</span>
                          <span className="font-mono text-[11px] text-[#6e6e73]">
                            ({attr.type}
                            {attr.unit ? ` · ${attr.unit}` : ''})
                          </span>
                          {attr.required && (
                            <span className="font-bold text-[#e30000]" title="Bắt buộc">
                              *
                            </span>
                          )}
                          {attr.filterable && (
                            <Filter
                              className="size-3 text-[#0071e3]"
                              aria-label="Có thể lọc"
                            />
                          )}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Create / Edit Category Modal with Attribute Builder + Live Preview */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 backdrop-blur-xs sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cat-editor-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setEditorOpen(false);
          }}
        >
          <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-[28px] bg-[#f5f5f7] shadow-[2px_12px_36px_rgba(0,0,0,0.22)]">
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-4 border-b border-[#e8e8ed] bg-white px-6 py-4">
              <div>
                <h2 id="cat-editor-title" className="text-xl font-semibold text-[#1d1d1f]">
                  {editing
                    ? `Chỉnh sửa danh mục: ${editing.name}`
                    : 'Tạo danh mục động mới'}
                </h2>
                <p className="text-xs text-[#6e6e73]">
                  Thêm/sắp xếp thuộc tính bên trái — xem trước Form nhập sản phẩm & Bộ lọc Catalog trực tiếp bên phải.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !saving && setEditorOpen(false)}
                aria-label="Đóng cửa sổ"
                className="sk-iconcontrol cursor-pointer"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            {/* Modal Body — 2-column split */}
            <div className="grid flex-1 grid-cols-1 gap-5 overflow-y-auto p-5 lg:grid-cols-12">
              {/* LEFT: Metadata + Attribute Builder */}
              <div className="space-y-5 lg:col-span-7">
                {formBannerError && (
                  <div
                    role="alert"
                    className="rounded-2xl bg-[#fdecec] px-4 py-3 text-sm font-medium text-[#c40000]"
                  >
                    {formBannerError}
                  </div>
                )}

                <div className="rounded-[24px] bg-white p-5 shadow-xs space-y-4">
                  <h3 className="text-base font-semibold text-[#1d1d1f]">Thông tin danh mục</h3>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="cat-name" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                        Tên danh mục <span className="text-[#e30000]">*</span>
                      </label>
                      <input
                        id="cat-name"
                        type="text"
                        value={name}
                        onChange={(e) => {
                          const v = e.target.value;
                          setName(v);
                          if (!editing) {
                            setSlug(slugifyVN(v));
                            setCode(`CAT_${slugifyVN(v).replace(/-/g, '_').toUpperCase()}`);
                          }
                        }}
                        placeholder="Ví dụ: Đồng hồ thông minh"
                        className={`h-11 w-full rounded-xl border px-3.5 text-[15px] text-[#1d1d1f] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20 ${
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
                      <label htmlFor="cat-code" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                        Mã danh mục {editing && '(không thể đổi)'}
                      </label>
                      <input
                        id="cat-code"
                        type="text"
                        value={code}
                        disabled={Boolean(editing)}
                        onChange={(e) => setCode(e.target.value.toUpperCase())}
                        placeholder="CAT_SMARTWATCH"
                        className={`h-11 w-full rounded-xl border px-3.5 font-mono text-sm text-[#1d1d1f] disabled:bg-[#f5f5f7] disabled:text-[#6e6e73] ${
                          combinedErrors.code ? 'border-[#e30000]' : 'border-[#d2d2d7] focus:border-[#0071e3]'
                        }`}
                      />
                      {combinedErrors.code && (
                        <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
                          {combinedErrors.code}
                        </p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="cat-slug" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                        Đường dẫn (slug)
                      </label>
                      <input
                        id="cat-slug"
                        type="text"
                        value={slug}
                        onChange={(e) => setSlug(e.target.value)}
                        placeholder="dong-ho-thong-minh"
                        className="h-11 w-full rounded-xl border border-[#d2d2d7] px-3.5 text-[15px] text-[#1d1d1f] focus:border-[#0071e3] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20"
                      />
                    </div>

                    <div>
                      <label htmlFor="cat-mode" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                        Chế độ theo dõi kho {editing && '(cố định)'}
                      </label>
                      <select
                        id="cat-mode"
                        value={trackingMode}
                        disabled={Boolean(editing)}
                        onChange={(e) => setTrackingMode(e.target.value as TrackingMode)}
                        className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-white px-3.5 text-[15px] text-[#1d1d1f] disabled:bg-[#f5f5f7] disabled:text-[#6e6e73]"
                      >
                        <option value="serialized">Serialized — Theo từng IMEI / Serial</option>
                        <option value="bulk">Bulk — Quản lý theo số lượng</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="cat-desc" className="mb-1.5 block text-xs font-semibold text-[#424245]">
                      Mô tả ngắn
                    </label>
                    <input
                      id="cat-desc"
                      type="text"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Mô tả hiển thị cho nhân viên và cửa hàng..."
                      className="h-11 w-full rounded-xl border border-[#d2d2d7] px-3.5 text-[15px] text-[#1d1d1f] focus:border-[#0071e3] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20"
                    />
                  </div>

                  <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm font-medium text-[#1d1d1f]">
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={(e) => setActive(e.target.checked)}
                      className="size-4 accent-[#0071e3]"
                    />
                    Kích hoạt danh mục (hiển thị trên Catalog và form tạo sản phẩm)
                  </label>
                </div>

                {/* Dynamic Attribute Builder */}
                <div className="rounded-[24px] bg-white p-5 shadow-xs space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-semibold text-[#1d1d1f]">
                        Dynamic Attribute Builder ({attributes.length}/50)
                      </h3>
                      <p className="text-xs text-[#6e6e73]">
                        Mỗi thuộc tính sinh trường nhập trong <code className="font-mono">specifications</code> và bộ lọc public.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={addAttribute}
                      disabled={attributes.length >= 50}
                      className="sk-btn sk-btn-secondary px-3.5 py-2 text-xs"
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                      Thêm thuộc tính
                    </button>
                  </div>

                  {attributes.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[#d2d2d7] p-6 text-center text-sm text-[#6e6e73]">
                      Chưa có thuộc tính nào. Nhấn &ldquo;Thêm thuộc tính&rdquo; để bắt đầu thiết kế schema động.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {attributes.map((attr, idx) => {
                        const keyErr = combinedErrors[`attributes[${idx}].key`];
                        const labelErr = combinedErrors[`attributes[${idx}].label`];
                        const optErr = combinedErrors[`attributes[${idx}].options`];
                        return (
                          <div
                            key={attr.id}
                            className="rounded-2xl border border-[#e8e8ed] bg-[#fafafc] p-4 space-y-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-[#6e6e73]">
                                Thuộc tính #{idx + 1}
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => moveAttribute(idx, -1)}
                                  disabled={idx === 0}
                                  aria-label={`Đưa thuộc tính ${idx + 1} lên trên`}
                                  className="inline-flex size-8 items-center justify-center rounded-lg bg-white text-[#424245] shadow-2xs hover:bg-[#e8e8ed] disabled:opacity-35 cursor-pointer"
                                >
                                  <ArrowUp className="size-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => moveAttribute(idx, 1)}
                                  disabled={idx === attributes.length - 1}
                                  aria-label={`Đưa thuộc tính ${idx + 1} xuống dưới`}
                                  className="inline-flex size-8 items-center justify-center rounded-lg bg-white text-[#424245] shadow-2xs hover:bg-[#e8e8ed] disabled:opacity-35 cursor-pointer"
                                >
                                  <ArrowDown className="size-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeAttribute(attr.id)}
                                  aria-label={`Xóa thuộc tính ${idx + 1}`}
                                  className="inline-flex size-8 items-center justify-center rounded-lg bg-white text-[#e30000] shadow-2xs hover:bg-[#fdecec] cursor-pointer"
                                >
                                  <Trash2 className="size-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                              <div>
                                <label className="mb-1 block text-xs font-medium text-[#424245]">
                                  Key (mã JSON) <span className="text-[#e30000]">*</span>
                                </label>
                                <input
                                  type="text"
                                  value={attr.key}
                                  onChange={(e) => updateAttribute(attr.id, { key: e.target.value })}
                                  placeholder="vd: screen_hz"
                                  className={`h-11 w-full rounded-xl border bg-white px-3 font-mono text-sm text-[#1d1d1f] ${
                                    keyErr ? 'border-[#e30000]' : 'border-[#d2d2d7] focus:border-[#0071e3]'
                                  }`}
                                />
                                {keyErr && (
                                  <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
                                    {keyErr}
                                  </p>
                                )}
                              </div>

                              <div>
                                <label className="mb-1 block text-xs font-medium text-[#424245]">
                                  Nhãn hiển thị <span className="text-[#e30000]">*</span>
                                </label>
                                <input
                                  type="text"
                                  value={attr.label}
                                  onChange={(e) => updateAttribute(attr.id, { label: e.target.value })}
                                  placeholder="vd: Tần số quét"
                                  className={`h-11 w-full rounded-xl border bg-white px-3 text-sm text-[#1d1d1f] ${
                                    labelErr ? 'border-[#e30000]' : 'border-[#d2d2d7] focus:border-[#0071e3]'
                                  }`}
                                />
                                {labelErr && (
                                  <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
                                    {labelErr}
                                  </p>
                                )}
                              </div>

                              <div>
                                <label className="mb-1 block text-xs font-medium text-[#424245]">
                                  Kiểu dữ liệu
                                </label>
                                <select
                                  value={attr.type}
                                  onChange={(e) =>
                                    updateAttribute(attr.id, { type: e.target.value as AttributeType })
                                  }
                                  className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm text-[#1d1d1f]"
                                >
                                  {(Object.keys(ATTR_TYPE_LABELS) as AttributeType[]).map((t) => (
                                    <option key={t} value={t}>
                                      {ATTR_TYPE_LABELS[t]}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <div>
                                <label className="mb-1 block text-xs font-medium text-[#424245]">
                                  Đơn vị (tùy chọn)
                                </label>
                                <input
                                  type="text"
                                  value={attr.unit}
                                  onChange={(e) => updateAttribute(attr.id, { unit: e.target.value })}
                                  placeholder="mAh, Hz, inch, W, g..."
                                  className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm text-[#1d1d1f]"
                                />
                              </div>

                              {(attr.type === 'enum' || attr.type === 'array') && (
                                <div>
                                  <label className="mb-1 block text-xs font-medium text-[#424245]">
                                    Các lựa chọn (ngăn cách dấu phẩy)
                                    {attr.type === 'enum' && <span className="text-[#e30000]"> *</span>}
                                  </label>
                                  <input
                                    type="text"
                                    value={attr.optionsText}
                                    onChange={(e) =>
                                      updateAttribute(attr.id, { optionsText: e.target.value })
                                    }
                                    placeholder="OLED, AMOLED, LTPO"
                                    className={`h-11 w-full rounded-xl border bg-white px-3 text-sm text-[#1d1d1f] ${
                                      optErr ? 'border-[#e30000]' : 'border-[#d2d2d7] focus:border-[#0071e3]'
                                    }`}
                                  />
                                  {optErr && (
                                    <p role="alert" className="mt-1 text-xs font-medium text-[#e30000]">
                                      {optErr}
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-5 pt-1">
                              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#1d1d1f]">
                                <input
                                  type="checkbox"
                                  checked={attr.required}
                                  onChange={(e) =>
                                    updateAttribute(attr.id, { required: e.target.checked })
                                  }
                                  className="size-4 accent-[#0071e3]"
                                />
                                Bắt buộc khi nhập sản phẩm
                              </label>
                              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#1d1d1f]">
                                <input
                                  type="checkbox"
                                  checked={attr.filterable}
                                  onChange={(e) =>
                                    updateAttribute(attr.id, { filterable: e.target.checked })
                                  }
                                  className="size-4 accent-[#0071e3]"
                                />
                                Hiển thị trong Bộ lọc Catalog
                              </label>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* RIGHT: LIVE PREVIEW PANEL (Form + Filter Bar) */}
              <div className="space-y-4 lg:col-span-5">
                <div className="sticky top-0 space-y-4">
                  <div className="rounded-[24px] bg-[#1d1d1f] p-5 text-white shadow-sm">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Sparkles className="size-4 text-[#2997ff]" aria-hidden="true" />
                        <h3 className="text-sm font-semibold">Live Preview (0 dòng JSX riêng)</h3>
                      </div>
                      <div className="flex rounded-full bg-white/10 p-0.5 text-xs">
                        {(
                          [
                            ['both', 'Cả hai'],
                            ['form', 'Form SP'],
                            ['filter', 'Bộ lọc'],
                          ] as const
                        ).map(([tabKey, label]) => (
                          <button
                            key={tabKey}
                            type="button"
                            onClick={() => setPreviewTab(tabKey)}
                            className={`rounded-full px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                              previewTab === tabKey
                                ? 'bg-white text-[#1d1d1f]'
                                : 'text-white/75 hover:text-white'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-white/75">
                      Cả Form nhập sản phẩm và Bộ lọc cửa hàng dưới đây được dựng trực tiếp từ mảng{' '}
                      <code className="font-mono text-[#2997ff]">attributes[]</code> bạn đang soạn.
                    </p>
                  </div>

                  {/* Preview 1: Generated Dynamic Product Form */}
                  {(previewTab === 'both' || previewTab === 'form') && (
                    <div className="rounded-[24px] bg-white p-5 shadow-xs space-y-3.5">
                      <div className="flex items-center gap-2 border-b border-[#e8e8ed] pb-3">
                        <Eye className="size-4 text-[#0071e3]" aria-hidden="true" />
                        <h4 className="text-sm font-semibold text-[#1d1d1f]">
                          1. Xem trước Form Thông số Sản phẩm
                        </h4>
                      </div>

                      {previewDefinitions.length === 0 ? (
                        <p className="text-xs text-[#6e6e73]">
                          Nhập key và nhãn thuộc tính bên trái để xem form tự động sinh ra.
                        </p>
                      ) : (
                        <div className="space-y-3">
                          {previewDefinitions.map((def) => (
                            <div key={def.key}>
                              <label className="mb-1 block text-xs font-semibold text-[#424245]">
                                {def.label}
                                {def.unit ? ` (${def.unit})` : ''}
                                {def.required && <span className="ml-0.5 text-[#e30000]">*</span>}
                              </label>
                              {def.type === 'boolean' ? (
                                <label className="inline-flex items-center gap-2 text-sm text-[#1d1d1f]">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(previewFormValues[def.key])}
                                    onChange={(e) =>
                                      setPreviewFormValues((p) => ({
                                        ...p,
                                        [def.key]: e.target.checked,
                                      }))
                                    }
                                    className="size-4 accent-[#0071e3]"
                                  />
                                  Có hỗ trợ {def.label}
                                </label>
                              ) : def.type === 'enum' ? (
                                <select
                                  value={String(previewFormValues[def.key] ?? '')}
                                  onChange={(e) =>
                                    setPreviewFormValues((p) => ({
                                      ...p,
                                      [def.key]: e.target.value,
                                    }))
                                  }
                                  className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm text-[#1d1d1f]"
                                >
                                  <option value="">-- Chọn {def.label} --</option>
                                  {(def.options ?? []).map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                </select>
                              ) : def.type === 'array' ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {(def.options && def.options.length > 0
                                    ? def.options
                                    : ['Mẫu 1', 'Mẫu 2']
                                  ).map((opt) => {
                                    const current = Array.isArray(previewFormValues[def.key])
                                      ? (previewFormValues[def.key] as string[])
                                      : [];
                                    const selected = current.includes(opt);
                                    return (
                                      <button
                                        key={opt}
                                        type="button"
                                        onClick={() =>
                                          setPreviewFormValues((p) => ({
                                            ...p,
                                            [def.key]: selected
                                              ? current.filter((x) => x !== opt)
                                              : [...current, opt],
                                          }))
                                        }
                                        className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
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
                              ) : (
                                <div className="relative">
                                  <input
                                    type={def.type === 'number' ? 'number' : 'text'}
                                    value={String(previewFormValues[def.key] ?? '')}
                                    onChange={(e) =>
                                      setPreviewFormValues((p) => ({
                                        ...p,
                                        [def.key]: e.target.value,
                                      }))
                                    }
                                    placeholder={`Nhập ${def.label.toLowerCase()}...`}
                                    className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-white px-3 pr-14 text-sm text-[#1d1d1f]"
                                  />
                                  {def.unit && (
                                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-[#6e6e73]">
                                      {def.unit}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Preview 2: Generated Catalog Filter Bar */}
                  {(previewTab === 'both' || previewTab === 'filter') && (
                    <div className="rounded-[24px] bg-white p-5 shadow-xs space-y-3.5">
                      <div className="flex items-center gap-2 border-b border-[#e8e8ed] pb-3">
                        <Filter className="size-4 text-[#0071e3]" aria-hidden="true" />
                        <h4 className="text-sm font-semibold text-[#1d1d1f]">
                          2. Xem trước Bộ lọc Catalog công khai ({filterablePreviewAttrs.length})
                        </h4>
                      </div>

                      {filterablePreviewAttrs.length === 0 ? (
                        <p className="text-xs text-[#6e6e73]">
                          Bật &ldquo;Hiển thị trong Bộ lọc Catalog&rdquo; cho ít nhất 1 thuộc tính để sinh bộ lọc tự động.
                        </p>
                      ) : (
                        <div className="space-y-3">
                          {filterablePreviewAttrs.map((def) => (
                            <div key={def.key} className="rounded-xl bg-[#f5f5f7] p-3">
                              <div className="mb-1.5 flex items-center justify-between">
                                <span className="text-xs font-semibold text-[#1d1d1f]">
                                  {def.label}
                                </span>
                                <code className="font-mono text-[11px] text-[#0066cc]">
                                  spec.{def.key}
                                </code>
                              </div>

                              {def.type === 'number' ? (
                                <div className="grid grid-cols-2 gap-2">
                                  <input
                                    type="number"
                                    placeholder={`Tối thiểu${def.unit ? ` (${def.unit})` : ''}`}
                                    value={previewFilterValues[`${def.key}_min`] ?? ''}
                                    onChange={(e) =>
                                      setPreviewFilterValues((p) => ({
                                        ...p,
                                        [`${def.key}_min`]: e.target.value,
                                      }))
                                    }
                                    className="h-9 rounded-lg border border-[#d2d2d7] bg-white px-2.5 text-xs"
                                  />
                                  <input
                                    type="number"
                                    placeholder={`Tối đa${def.unit ? ` (${def.unit})` : ''}`}
                                    value={previewFilterValues[`${def.key}_max`] ?? ''}
                                    onChange={(e) =>
                                      setPreviewFilterValues((p) => ({
                                        ...p,
                                        [`${def.key}_max`]: e.target.value,
                                      }))
                                    }
                                    className="h-9 rounded-lg border border-[#d2d2d7] bg-white px-2.5 text-xs"
                                  />
                                </div>
                              ) : def.type === 'boolean' ? (
                                <select
                                  value={previewFilterValues[def.key] ?? ''}
                                  onChange={(e) =>
                                    setPreviewFilterValues((p) => ({
                                      ...p,
                                      [def.key]: e.target.value,
                                    }))
                                  }
                                  className="h-9 w-full rounded-lg border border-[#d2d2d7] bg-white px-2.5 text-xs"
                                >
                                  <option value="">Tất cả</option>
                                  <option value="true">Có hỗ trợ</option>
                                  <option value="false">Không hỗ trợ</option>
                                </select>
                              ) : def.type === 'enum' || def.type === 'array' ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {(def.options ?? []).map((opt) => {
                                    const activeVal = previewFilterValues[def.key] === opt;
                                    return (
                                      <button
                                        key={opt}
                                        type="button"
                                        onClick={() =>
                                          setPreviewFilterValues((p) => ({
                                            ...p,
                                            [def.key]: activeVal ? '' : opt,
                                          }))
                                        }
                                        className={`rounded-full px-2.5 py-1 text-xs font-medium cursor-pointer ${
                                          activeVal
                                            ? 'bg-[#0071e3] text-white'
                                            : 'bg-white text-[#1d1d1f]'
                                        }`}
                                      >
                                        {opt}
                                      </button>
                                    );
                                  })}
                                </div>
                              ) : (
                                <input
                                  type="text"
                                  placeholder={`Lọc theo ${def.label.toLowerCase()}...`}
                                  value={previewFilterValues[def.key] ?? ''}
                                  onChange={(e) =>
                                    setPreviewFilterValues((p) => ({
                                      ...p,
                                      [def.key]: e.target.value,
                                    }))
                                  }
                                  className="h-9 w-full rounded-lg border border-[#d2d2d7] bg-white px-2.5 text-xs"
                                />
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e8e8ed] bg-white px-6 py-4">
              <p className="text-xs text-[#6e6e73]">
                {Object.keys(liveAttrErrors).length > 0
                  ? `Đang có ${Object.keys(liveAttrErrors).length} lỗi trong định nghĩa thuộc tính.`
                  : `${previewDefinitions.length} thuộc tính hợp lệ (${filterablePreviewAttrs.length} bộ lọc).`}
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
                  disabled={saving || Object.keys(liveAttrErrors).length > 0}
                  onClick={() => void submitCategory(false)}
                  className="sk-btn sk-btn-primary"
                >
                  {saving
                    ? 'Đang lưu…'
                    : editing
                      ? 'Lưu thay đổi danh mục'
                      : 'Tạo danh mục'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirm breaking schema change */}
      <ConfirmActionModal
        open={Boolean(breakingModalMessage)}
        title="Xác nhận thay đổi kiểu thuộc tính đang sử dụng"
        description={breakingModalMessage ?? ''}
        confirmLabel="Xác nhận tăng schemaVersion"
        destructive
        pending={saving}
        onConfirm={() => void submitCategory(true)}
        onClose={() => setBreakingModalMessage(null)}
      />
    </div>
  );
}
