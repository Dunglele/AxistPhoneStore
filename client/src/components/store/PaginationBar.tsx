import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PaginationBarProps {
  page: number;
  pageSize: number;
  total: number;
  hasNext?: boolean;
  unitLabel?: string;
  pageSizeOptions?: number[];
  onPageChange: (nextPage: number) => void;
  onPageSizeChange?: (nextSize: number) => void;
  className?: string;
}

function buildPageNumbers(current: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(totalPages - 1, current + 1);

  if (start > 2) pages.push('ellipsis');
  for (let p = start; p <= end; p += 1) {
    pages.push(p);
  }
  if (end < totalPages - 1) pages.push('ellipsis');
  pages.push(totalPages);
  return pages;
}

export function PaginationBar({
  page,
  pageSize,
  total,
  hasNext,
  unitLabel = 'mục',
  pageSizeOptions,
  onPageChange,
  onPageSizeChange,
  className = '',
}: PaginationBarProps) {
  if (total <= 0) return null;

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startItem = (safePage - 1) * pageSize + 1;
  const endItem = Math.min(safePage * pageSize, total);
  const canPrev = safePage > 1;
  const canNext = hasNext !== undefined ? hasNext : safePage < totalPages;
  const pageNumbers = buildPageNumbers(safePage, totalPages);

  return (
    <nav
      aria-label="Phân trang danh sách"
      className={`flex flex-col gap-3 border-t border-[#e8e8ed] bg-[#fafafc] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between ${className}`}
    >
      <div className="flex flex-wrap items-center gap-3 text-xs text-[#6e6e73]">
        <span>
          Hiển thị <strong className="text-[#1d1d1f]">{startItem}–{endItem}</strong> trên{' '}
          <strong className="text-[#1d1d1f]">{total}</strong> {unitLabel}
        </span>

        {pageSizeOptions && onPageSizeChange && (
          <label className="inline-flex items-center gap-1.5">
            <span>Hiển thị:</span>
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              aria-label="Số mục mỗi trang"
              className="h-8 rounded-lg border border-[#d2d2d7] bg-white px-2 text-xs font-medium text-[#1d1d1f]"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt} / trang
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={!canPrev}
            onClick={() => onPageChange(safePage - 1)}
            className="inline-flex h-8 items-center gap-1 rounded-full border border-[#d2d2d7] bg-white px-3 text-xs font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="size-3.5" aria-hidden="true" />
            Trước
          </button>

          <div className="hidden items-center gap-1 sm:flex">
            {pageNumbers.map((item, idx) =>
              item === 'ellipsis' ? (
                <span key={`el-${idx}`} className="px-1.5 text-xs text-[#86868b]">
                  …
                </span>
              ) : (
                <button
                  key={item}
                  type="button"
                  aria-current={item === safePage ? 'page' : undefined}
                  onClick={() => onPageChange(item)}
                  className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full px-2 text-xs font-semibold cursor-pointer border-0 ${
                    item === safePage
                      ? 'bg-[#1d1d1f] text-white'
                      : 'bg-transparent text-[#424245] hover:bg-[#e8e8ed]'
                  }`}
                >
                  {item}
                </button>
              ),
            )}
          </div>

          <span className="px-2 text-xs font-medium text-[#424245] sm:hidden">
            {safePage} / {totalPages}
          </span>

          <button
            type="button"
            disabled={!canNext}
            onClick={() => onPageChange(safePage + 1)}
            className="inline-flex h-8 items-center gap-1 rounded-full border border-[#d2d2d7] bg-white px-3 text-xs font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
          >
            Sau
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </nav>
  );
}
