import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, ChevronRight, Plus } from 'lucide-react';

export interface EditorialCardProps {
  size?: 'default' | 'wide' | 'half';
  theme?: 'light' | 'dark';
  backgroundColor?: string;
  textColor?: string;
  eyebrow?: string;
  eyebrowTone?: 'default' | 'orange';
  title: string;
  description?: string;
  priceText?: string;
  imageSrc?: string;
  imageAlt?: string;
  icon?: ReactNode;
  to?: string;
  onClick?: () => void;
  indicator?: 'chevron' | 'plus' | 'external';
  className?: string;
}

export function EditorialCard({
  size = 'default',
  theme = 'light',
  backgroundColor,
  textColor,
  eyebrow,
  eyebrowTone = 'default',
  title,
  description,
  priceText,
  imageSrc,
  imageAlt = '',
  icon,
  to,
  onClick,
  indicator = 'chevron',
  className = '',
}: EditorialCardProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const sizeClass = size === 'wide' ? 'is-wide' : size === 'half' ? 'is-half' : '';
  const themeClass = theme === 'dark' ? 'is-dark' : '';
  const customStyle =
    backgroundColor || textColor
      ? { backgroundColor: backgroundColor ?? undefined, color: textColor ?? undefined }
      : undefined;

  const indicatorIcon =
    indicator === 'plus' ? (
      <Plus className="size-4" aria-hidden="true" />
    ) : indicator === 'external' ? (
      <ArrowUpRight className="size-4" aria-hidden="true" />
    ) : (
      <ChevronRight className="size-4" aria-hidden="true" />
    );

  const innerContent = (
    <>
      <div className="sk-ccard-info">
        {icon && <div className="mb-3">{icon}</div>}
        {eyebrow && (
          <p
            className={`sk-ccard-eyebrow ${eyebrowTone === 'orange' ? 'is-orange' : ''}`}
            style={textColor ? { color: textColor, opacity: 0.78 } : undefined}
          >
            {eyebrow}
          </p>
        )}
        <h3 className="sk-ccard-title">{title}</h3>
        {description && (
          <p
            className="sk-ccard-desc"
            style={
              textColor
                ? { color: textColor, opacity: 0.9 }
                : theme === 'dark'
                  ? { color: '#f5f5f7' }
                  : { color: '#1d1d1f' }
            }
          >
            {description}
          </p>
        )}
        {priceText && (
          <p
            className="sk-price mt-3 font-medium"
            style={
              textColor
                ? { color: textColor }
                : theme === 'dark'
                  ? { color: '#f5f5f7' }
                  : { color: '#1d1d1f' }
            }
          >
            {priceText}
          </p>
        )}
      </div>

      {imageSrc && !imgFailed && size !== 'half' && (
        <div className="sk-ccard-media">
          <img
            src={imageSrc}
            alt={imageAlt || title}
            loading="lazy"
            width={400}
            height={400}
            onError={() => setImgFailed(true)}
          />
        </div>
      )}

      <span
        aria-hidden="true"
        className={`sk-ccard-indicator sk-iconcontrol ${theme === 'dark' ? 'sk-iconcontrol-dark' : ''}`}
      >
        {indicatorIcon}
      </span>
    </>
  );

  if (to) {
    return (
      <Link
        to={to}
        className={`sk-ccard ${sizeClass} ${themeClass} ${className}`}
        style={customStyle}
      >
        {innerContent}
      </Link>
    );
  }

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`sk-ccard text-left border-0 cursor-pointer ${sizeClass} ${themeClass} ${className}`}
        style={customStyle}
      >
        {innerContent}
      </button>
    );
  }

  return (
    <article
      className={`sk-ccard ${sizeClass} ${themeClass} ${className}`}
      style={customStyle}
    >
      {innerContent}
    </article>
  );
}
