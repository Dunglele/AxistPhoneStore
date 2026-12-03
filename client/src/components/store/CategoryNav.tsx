import { Link } from 'react-router-dom';
import { Laptop, RefreshCw, Smartphone, Tablet, Watch, Zap } from 'lucide-react';
import type { CategoryDTO } from '../../contracts/types';

interface CategoryNavProps {
  categories: CategoryDTO[];
  activeCategoryId?: string;
}

function getCategoryArtwork(category: CategoryDTO): string | null {
  const key = `${category.code} ${category.slug} ${category.name}`.toLowerCase();
  if (key.includes('used') || key.includes('thu-cu') || key.includes('thu cũ')) {
    return 'https://res.cloudinary.com/nwg4jdeq/image/upload/v1796230931/axist-phone-store/products/xqrnjshckgvjmgtmtuqe.png';
  }
  if (key.includes('phone') || key.includes('smartphone')) {
    return 'https://res.cloudinary.com/nwg4jdeq/image/upload/v1796231005/axist-phone-store/products/uzendp0jmrkecbvc3vyv.png';
  }
  if (key.includes('watch') || key.includes('đồng hồ')) {
    return 'https://res.cloudinary.com/nwg4jdeq/image/upload/v1796229987/axist-phone-store/products/logwhnuzhpkztxvu9upv.png';
  }
  if (key.includes('tablet') || key.includes('bảng')) {
    return 'https://res.cloudinary.com/nwg4jdeq/image/upload/v1796269139/axist-phone-store/products/ttznuqkpmtfr5yh0qvpg.png';
  }
  if (key.includes('acc') || key.includes('phu-kien') || key.includes('phụ kiện')) {
    return 'https://res.cloudinary.com/nwg4jdeq/image/upload/v1796269302/axist-phone-store/products/btlifogiwhhgtjz3pf4r.png';
  }
  return null;
}

function getFallbackIcon(category: CategoryDTO) {
  const key = `${category.code} ${category.slug} ${category.name}`.toLowerCase();
  if (key.includes('used') || key.includes('thu-cu')) return <RefreshCw className="size-9 text-[#1d1d1f]" />;
  if (key.includes('watch')) return <Watch className="size-9 text-[#1d1d1f]" />;
  if (key.includes('tablet')) return <Tablet className="size-9 text-[#1d1d1f]" />;
  if (key.includes('acc') || key.includes('phu-kien')) return <Zap className="size-9 text-[#1d1d1f]" />;
  if (key.includes('laptop')) return <Laptop className="size-9 text-[#1d1d1f]" />;
  return <Smartphone className="size-9 text-[#1d1d1f]" />;
}

export function CategoryNav({ categories, activeCategoryId }: CategoryNavProps) {
  const visible = categories.filter((c) => c.active !== false);
  if (visible.length === 0) return null;

  return (
    <nav id="shelf-1" aria-label="Danh mục sản phẩm" className="sk-categorynav-wrap">
      <div className="sk-categorynav-scroller">
        {visible.map((cat) => {
          const art = cat.iconUrl || getCategoryArtwork(cat);
          const isActive = activeCategoryId === cat._id;
          return (
            <Link
              key={cat._id}
              to={`/products?categoryId=${encodeURIComponent(cat._id)}`}
              aria-current={isActive ? 'page' : undefined}
              className={`sk-categorynav-item ${isActive ? 'bg-white shadow-sm' : ''}`}
            >
              <span className="sk-categorynav-icon">
                {art ? (
                  <img
                    src={art}
                    alt=""
                    width={76}
                    height={76}
                    loading="lazy"
                    className="max-h-[72px] max-w-[76px] w-auto rounded-xl object-contain"
                  />
                ) : (
                  <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white shadow-xs">
                    {getFallbackIcon(cat)}
                  </span>
                )}
              </span>
              <span className="sk-categorynav-label">{cat.name}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
