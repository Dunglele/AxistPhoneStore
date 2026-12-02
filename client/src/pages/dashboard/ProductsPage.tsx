import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Edit3, Package, Plus, Search } from 'lucide-react';
import { api, parseApiError } from '../../api/client';
import type { CategoryDTO, ProductDTO, UserDTO } from '../../contracts/types';
import { hasPermission, ROLE_LABELS } from '../../contracts/permissions';
import { formatVnd } from '../../contracts/format';
import { StatusBadge } from '../../components/store/StatusBadge';
import {
  EmptyState,
  ErrorState,
  PageSkeleton,
  PermissionDeniedState,
} from '../../components/store/FeedbackStates';
import { PaginationBar } from '../../components/store/PaginationBar';
import { ProductEditorModal } from '../../components/dashboard/ProductEditorModal';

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
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Isolated editor modal trigger (typing inside modal causes ZERO re-renders here!)
  const [editorState, setEditorState] = useState<{ open: boolean; editing: ProductDTO | null }>({
    open: false,
    editing: null,
  });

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

  const activeCategories = useMemo(
    () => categories.filter((c) => c.active),
    [categories],
  );

  const categoryNameById = useMemo(
    () => new Map(categories.map((c) => [c._id, c.name])),
    [categories],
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

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / pageSize));
  const safePage = Math.min(page, totalPages);

  const paginatedProducts = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredProducts.slice(start, start + pageSize);
  }, [filteredProducts, safePage, pageSize]);

  const closeEditor = useCallback(() => {
    setEditorState({ open: false, editing: null });
  }, []);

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
            onClick={() => setEditorState({ open: true, editing: null })}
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
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Tìm tên sản phẩm, thương hiệu hoặc mã SKU..."
            className="h-11 w-full rounded-xl border border-[#d2d2d7] bg-white pl-10 pr-4 text-[15px] text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20"
          />
        </div>
        <select
          aria-label="Lọc theo danh mục"
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setPage(1);
          }}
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
          onChange={(e) => {
            setStatusFilter(e.target.value as 'all' | 'active' | 'inactive');
            setPage(1);
          }}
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
              <button
                type="button"
                onClick={() => setEditorState({ open: true, editing: null })}
                className="sk-btn sk-btn-primary"
              >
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
                {paginatedProducts.map((p) => {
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
                        {p.categoryName ?? categoryNameById.get(p.categoryId) ?? '—'}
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
                            onClick={() => setEditorState({ open: true, editing: p })}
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
          <PaginationBar
            page={safePage}
            pageSize={pageSize}
            total={filteredProducts.length}
            unitLabel="sản phẩm"
            pageSizeOptions={[10, 20, 50]}
            onPageChange={setPage}
            onPageSizeChange={(next) => {
              setPageSize(next);
              setPage(1);
            }}
          />
        </div>
      )}

      {/* Isolated, zero-lag Product Editor Modal */}
      {editorState.open && (
        <ProductEditorModal
          key={editorState.editing?._id ?? 'create'}
          editing={editorState.editing}
          categories={categories}
          onClose={closeEditor}
          onSaved={loadData}
        />
      )}
    </div>
  );
}
