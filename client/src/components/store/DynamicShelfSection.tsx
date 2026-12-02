import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  CheckCircle2,
  CreditCard,
  Gift,
  Headphones,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tag,
  Truck,
  Zap,
} from 'lucide-react';
import type {
  CategoryDTO,
  ProductDTO,
  ShelfCardIconName,
  ShelfCardSlotDTO,
  ShelfEditorialCardDTO,
  StorefrontShelfDTO,
} from '../../contracts/types';
import { formatVnd } from '../../contracts/format';
import { ShelfHeader } from './ShelfHeader';
import { HorizontalShelf } from './HorizontalShelf';
import { EditorialCard } from './EditorialCard';
import { ProductCard } from './ProductCard';
import { EmptyState } from './FeedbackStates';

export function renderShelfIcon(
  icon: ShelfCardIconName | undefined,
  size: 'default' | 'wide' | 'half',
  color?: string,
): ReactNode {
  if (!icon || icon === 'none') return undefined;
  const cls = size === 'half' ? 'size-7' : 'size-11';
  const style = color ? { color } : undefined;
  switch (icon) {
    case 'check-circle':
      return <CheckCircle2 className={cls} style={style} aria-hidden="true" />;
    case 'scan-line':
      return <ScanLine className={cls} style={style} aria-hidden="true" />;
    case 'shield-check':
      return <ShieldCheck className={cls} style={style} aria-hidden="true" />;
    case 'refresh-cw':
      return <RefreshCw className={cls} style={style} aria-hidden="true" />;
    case 'truck':
      return <Truck className={cls} style={style} aria-hidden="true" />;
    case 'sparkles':
      return <Sparkles className={cls} style={style} aria-hidden="true" />;
    case 'award':
      return <Award className={cls} style={style} aria-hidden="true" />;
    case 'credit-card':
      return <CreditCard className={cls} style={style} aria-hidden="true" />;
    case 'headphones':
      return <Headphones className={cls} style={style} aria-hidden="true" />;
    case 'smartphone':
      return <Smartphone className={cls} style={style} aria-hidden="true" />;
    case 'zap':
      return <Zap className={cls} style={style} aria-hidden="true" />;
    case 'gift':
      return <Gift className={cls} style={style} aria-hidden="true" />;
    case 'tag':
      return <Tag className={cls} style={style} aria-hidden="true" />;
    default:
      return undefined;
  }
}

export function resolveShelfProducts(
  shelf: StorefrontShelfDTO,
  products: ProductDTO[],
  categories: CategoryDTO[],
): ProductDTO[] {
  const limit = shelf.productLimit && shelf.productLimit > 0 ? shelf.productLimit : 12;
  if (shelf.productSource === 'none') return [];

  if (shelf.productSource === 'featured') {
    const flagged = products.filter((p) => p.isFeatured);
    return (flagged.length > 0 ? flagged : products.slice(0, 4)).slice(0, limit);
  }

  if (shelf.productSource === 'used') {
    const usedCatIds = new Set(
      categories
        .filter((c) => c.slug.includes('thu-cu') || c.code.includes('USED'))
        .map((c) => c._id),
    );
    return products
      .filter(
        (p) =>
          usedCatIds.has(p.categoryId) ||
          p.categoryName?.toLowerCase().includes('thu cũ') ||
          p.variants.some((v) => v.conditionGrade === 'used_a' || v.conditionGrade === 'used_b'),
      )
      .slice(0, limit);
  }

  if (shelf.productSource === 'category') {
    if (!shelf.categoryId) return [];
    return products.filter((p) => p.categoryId === shelf.categoryId).slice(0, limit);
  }

  if (shelf.productSource === 'manual') {
    const idList = shelf.productIds ?? [];
    if (idList.length === 0) return [];
    const byId = new Map(products.map((p) => [p._id, p]));
    return idList
      .map((id) => byId.get(id))
      .filter((p): p is ProductDTO => Boolean(p))
      .slice(0, limit);
  }

  // 'all'
  return products.slice(0, limit);
}

function renderCustomCard(
  card: ShelfEditorialCardDTO,
  previewMode: boolean,
  forceSize?: 'half',
) {
  const effectiveSize = forceSize ?? card.size;
  return (
    <EditorialCard
      key={card.id}
      size={effectiveSize}
      theme={card.theme}
      backgroundColor={card.backgroundColor}
      textColor={card.textColor}
      icon={renderShelfIcon(card.icon, effectiveSize, card.iconColor)}
      eyebrow={card.eyebrow}
      eyebrowTone={card.eyebrowTone ?? 'default'}
      title={card.title}
      description={card.description}
      priceText={card.priceText}
      imageSrc={card.imageSrc}
      imageAlt={card.imageAlt || card.title}
      to={previewMode ? undefined : card.to}
      indicator={card.indicator ?? 'chevron'}
    />
  );
}

function renderSlots(slots: ShelfCardSlotDTO[], previewMode: boolean) {
  return slots.map((slot) => {
    if (slot.kind === 'stack') {
      const stackCards = slot.stackCards ?? [];
      if (stackCards.length === 0) return null;
      return (
        <div key={slot.id} className="sk-ccard-stack">
          {stackCards.slice(0, 2).map((card) => renderCustomCard(card, previewMode, 'half'))}
        </div>
      );
    }
    if (!slot.card) return null;
    return renderCustomCard(slot.card, previewMode);
  });
}

export interface DynamicShelfSectionProps {
  shelf: StorefrontShelfDTO;
  products: ProductDTO[];
  categories: CategoryDTO[];
  previewMode?: boolean;
  className?: string;
}

export function DynamicShelfSection({
  shelf,
  products,
  categories,
  previewMode = false,
  className = '',
}: DynamicShelfSectionProps) {
  const shelfProducts = resolveShelfProducts(shelf, products, categories);
  const leadingSlots = shelf.leadingSlots ?? [];
  const trailingSlots = shelf.trailingSlots ?? [];
  const totalItems = leadingSlots.length + shelfProducts.length + trailingSlots.length;
  const headingId = `${shelf.id}-title`;

  const actionNode =
    shelf.actionLabel && shelf.actionTo ? (
      previewMode ? (
        <span className="sk-price text-[#0066cc] whitespace-nowrap">{shelf.actionLabel}</span>
      ) : (
        <Link
          to={shelf.actionTo}
          className="sk-price text-[#0066cc] no-underline hover:underline whitespace-nowrap"
        >
          {shelf.actionLabel}
        </Link>
      )
    ) : undefined;

  return (
    <section
      className={`sk-shelf ${className}`}
      aria-labelledby={headingId}
      data-shelf-id={shelf.id}
    >
      <ShelfHeader
        id={headingId}
        main={shelf.mainTitle}
        secondary={shelf.secondaryTitle}
        action={actionNode}
      />

      {totalItems === 0 ? (
        <div className="sk-gutter-box pt-4">
          <EmptyState
            title={shelf.emptyTitle || 'Kệ chưa có nội dung hiển thị'}
            description={
              shelf.emptyDescription ||
              'Thêm sản phẩm hoặc thẻ nội dung cho section này trong trang quản trị.'
            }
          />
        </div>
      ) : (
        <HorizontalShelf
          ariaLabel={shelf.mainTitle}
          scrollStep={shelf.scrollStep || (shelf.productCardStyle === 'product' ? 333 : 420)}
        >
          {renderSlots(leadingSlots, previewMode)}

          {shelfProducts.map((product, index) => {
            if (shelf.productCardStyle === 'editorial') {
              const firstVariant =
                product.variants.find((v) => v.active !== false) ?? product.variants[0];
              const themePref = shelf.productEditorialTheme ?? 'auto';
              const isDark =
                themePref === 'dark'
                  ? true
                  : themePref === 'light'
                    ? false
                    : product.cardTheme === 'dark' ||
                      (product.cardTheme === undefined && index % 2 === 0);
              const price = product.minPrice ?? firstVariant?.price ?? '0';
              return (
                <EditorialCard
                  key={`${shelf.id}-prod-${product._id}`}
                  theme={isDark ? 'dark' : 'light'}
                  eyebrow={product.violator || product.brand}
                  eyebrowTone={product.violator ? 'orange' : 'default'}
                  title={product.name}
                  description={product.tagline || product.description}
                  priceText={`Từ ${formatVnd(price)}`}
                  imageSrc={firstVariant?.images?.[0]}
                  imageAlt={`${product.name} ${firstVariant?.color ?? ''}`}
                  to={previewMode ? undefined : `/products/${product._id}`}
                  indicator="chevron"
                />
              );
            }

            return (
              <ProductCard
                key={`${shelf.id}-prod-${product._id}`}
                product={product}
                layout="shelf"
              />
            );
          })}

          {renderSlots(trailingSlots, previewMode)}
        </HorizontalShelf>
      )}
    </section>
  );
}
