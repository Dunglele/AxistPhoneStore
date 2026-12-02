import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface HorizontalShelfProps {
  ariaLabel: string;
  children: ReactNode;
  scrollStep?: number;
  className?: string;
}

export function HorizontalShelf({
  ariaLabel,
  children,
  scrollStep = 420,
  className = '',
}: HorizontalShelfProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const scrollTimerRef = useRef<number | null>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);
  const [isScrolling, setIsScrolling] = useState(false);

  const updateScrollButtons = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setCanPrev(el.scrollLeft > 4);
    setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateScrollButtons();
    const el = trackRef.current;
    if (!el) return;

    const handleResize = () => updateScrollButtons();
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
      }
    };
  }, [updateScrollButtons, children]);

  const handleScroll = () => {
    updateScrollButtons();
    setIsScrolling(true);
    if (scrollTimerRef.current !== null) {
      window.clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = window.setTimeout(() => {
      setIsScrolling(false);
    }, 180);
  };

  const scrollByDirection = (direction: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * scrollStep, behavior: 'smooth' });
  };

  return (
    <div className={`sk-scroller-container ${className}`}>
      <button
        type="button"
        className="sk-paddle sk-paddle-prev"
        aria-label={`Cuộn sang trái: ${ariaLabel}`}
        disabled={!canPrev}
        onClick={() => scrollByDirection(-1)}
      >
        <ChevronLeft className="size-5" aria-hidden="true" />
      </button>

      <div
        ref={trackRef}
        role="region"
        aria-label={ariaLabel}
        tabIndex={0}
        data-scrolling={isScrolling ? 'true' : undefined}
        className="sk-scroller-track"
        onScroll={handleScroll}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            scrollByDirection(1);
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            scrollByDirection(-1);
          }
        }}
      >
        {children}
      </div>

      <button
        type="button"
        className="sk-paddle sk-paddle-next"
        aria-label={`Cuộn sang phải: ${ariaLabel}`}
        disabled={!canNext}
        onClick={() => scrollByDirection(1)}
      >
        <ChevronRight className="size-5" aria-hidden="true" />
      </button>
    </div>
  );
}
