import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Heart, Smartphone } from 'lucide-react';
import type { ProductDTO, ProductVariantDTO } from '../../contracts/types';
import { formatVnd } from '../../contracts/format';
import { useAuth } from '../../features/auth/AuthContext';

interface ProductCardProps {
  product: ProductDTO;
  layout?: 'shelf' | 'grid';
  className?: string;
}

interface ColorOption {
  color: string;
  colorHex: string;
  variant: ProductVariantDTO;
}

function resolveColorHex(color: string, explicitHex?: string): string {
  if (explicitHex) return explicitHex;
  const lower = color.toLowerCase();
  if (lower.includes('đen') || lower.includes('black')) return '#1f1f21';
  if (lower.includes('trắng') || lower.includes('white')) return '#f2f2f5';
  if (lower.includes('bạc') || lower.includes('silver')) return '#d8d9dd';
  if (lower.includes('sa mạc') || lower.includes('vàng') || lower.includes('gold')) return '#c5a98e';
  if (lower.includes('xanh') || lower.includes('blue')) return '#465b73';
  if (lower.includes('đỏ') || lower.includes('red')) return '#af1e2d';
  return '#86868b';
}

export function ProductCard({ product, layout = 'shelf', className = '' }: ProductCardProps) {
  const { isProductSaved, toggleSavedProduct } = useAuth();
  const saved = isProductSaved(product._id);
  const activeVariants = useMemo(
    () => product.variants.filter((v) => v.active !== false),
    [product.variants],
  );

  // Deduplicate color swatches from embedded variants[] (decision 1.1: adapter on variants[].color)
  const colorOptions = useMemo<ColorOption[]>(() => {
    const map = new Map<string, ColorOption>();
    for (const variant of activeVariants) {
      if (!map.has(variant.color)) {
        map.set(variant.color, {
          color: variant.color,
          colorHex: resolveColorHex(variant.color, variant.colorHex),
          variant,
        });
      }
    }
    return Array.from(map.values());
  }, [activeVariants]);

  const [selectedColor, setSelectedColor] = useState<string>(colorOptions[0]?.color ?? '');
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  const currentOption =
    colorOptions.find((opt) => opt.color === selectedColor) ?? colorOptions[0];
  const currentVariant = currentOption?.variant ?? activeVariants[0] ?? product.variants[0];
  const imageSrc = currentVariant?.images?.[0] ?? '';
  const isImageBroken = !imageSrc || Boolean(brokenImages[imageSrc]);

  const displayPrice = currentVariant?.price ?? product.minPrice ?? '0';
  const originalPrice = currentVariant?.originalPrice;
  const outOfStock = typeof product.availableStock === 'number' && product.availableStock <= 0;

  return (
    <article
      className={`sk-pcard ${layout === 'grid' ? 'is-grid' : ''} ${className}`}
    >
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          void toggleSavedProduct(product._id, product.name);
        }}
        aria-label={saved ? `Bỏ lưu ${product.name}` : `Lưu ${product.name} vào yêu thích`}
        aria-pressed={saved}
        title={saved ? 'Bỏ lưu' : 'Lưu sản phẩm'}
        className={`absolute right-4 top-4 z-10 inline-flex size-9 items-center justify-center rounded-full border-0 transition-colors cursor-pointer ${
          saved
            ? 'bg-[#fdecec] text-[#e30000]'
            : 'bg-[#f5f5f7]/90 text-[#6e6e73] hover:bg-[#e8e8ed] hover:text-[#1d1d1f]'
        }`}
      >
        <Heart className={`size-4 ${saved ? 'fill-current' : ''}`} aria-hidden="true" />
      </button>

      <Link
        to={`/products/${product._id}`}
        className="sk-pcard-img-wrap group block focus-visible:outline-none"
        aria-label={`Xem chi tiết ${product.name}`}
      >
        {isImageBroken ? (
          <div className="flex h-[180px] w-[180px] flex-col items-center justify-center rounded-2xl bg-[#f5f5f7] text-[#86868b]">
            <Smartphone className="size-10 mb-2" aria-hidden="true" />
            <span className="sk-caption">{product.brand}</span>
          </div>
        ) : (
          <img
            src={imageSrc}
            alt={`${product.name} — màu ${currentVariant?.color ?? ''}`}
            width={400}
            height={400}
            loading="lazy"
            onError={() =>
              setBrokenImages((prev) => ({
                ...prev,
                [imageSrc]: true,
              }))
            }
          />
        )}
      </Link>

      {/* Interactive color swatches (12px visible dot, >=24px accessible button target) */}
      <ul
        className="sk-pcard-swatches"
        aria-label={`Tùy chọn màu sắc của ${product.name}`}
      >
        {colorOptions.slice(0, 6).map((opt) => {
          const isSelected = opt.color === currentOption?.color;
          return (
            <li key={opt.color}>
              <button
                type="button"
                className="sk-swatch-btn"
                title={opt.color}
                aria-label={`Chọn màu ${opt.color}`}
                aria-pressed={isSelected}
                onMouseEnter={() => setSelectedColor(opt.color)}
                onClick={() => setSelectedColor(opt.color)}
              >
                <span
                  className="sk-swatch-dot"
                  style={{ backgroundColor: opt.colorHex }}
                  aria-hidden="true"
                />
                <span className="sk-visually-hidden">{opt.color}</span>
              </button>
            </li>
          );
        })}
        {colorOptions.length > 6 && (
          <li className="sk-caption text-[#6e6e73] pl-1">
            +{colorOptions.length - 6}
          </li>
        )}
      </ul>

      <div className="sk-pcard-violator">
        {outOfStock ? (
          <span className="text-[#6e6e73]">Tạm hết hàng</span>
        ) : (
          product.violator ?? (product.categoryName === 'Smartphone Thu Cũ' ? 'Kiểm định 24 bước' : '')
        )}
      </div>

      <h3 className="sk-pcard-title">
        <Link
          to={`/products/${product._id}`}
          className="text-inherit no-underline hover:text-[#0066cc] transition-colors"
        >
          {product.name}
        </Link>
      </h3>

      {currentVariant && (
        <p className="sk-caption text-[#6e6e73] mt-1 truncate">
          {currentVariant.color}
          {currentVariant.storageGb ? ` · ${currentVariant.storageGb}GB` : ''}
        </p>
      )}

      <div className="sk-pcard-price-row">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="font-medium text-[#1d1d1f]">
            {activeVariants.length > 1 ? `Từ ${formatVnd(displayPrice)}` : formatVnd(displayPrice)}
          </span>
          {originalPrice && (
            <span className="sk-caption text-[#86868b] line-through">
              {formatVnd(originalPrice)}
            </span>
          )}
        </div>
      </div>

      <Link
        to={`/products/${product._id}`}
        aria-label={`Khám phá ${product.name}`}
        className="sk-ccard-indicator sk-iconcontrol no-underline"
      >
        <ChevronRight className="size-4" aria-hidden="true" />
      </Link>
    </article>
  );
}
