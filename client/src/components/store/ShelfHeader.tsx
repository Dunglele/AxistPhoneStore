import type { ReactNode } from 'react';

interface ShelfHeaderProps {
  main: string;
  secondary?: string;
  id?: string;
  action?: ReactNode;
  className?: string;
}

export function ShelfHeader({ main, secondary, id, action, className = '' }: ShelfHeaderProps) {
  return (
    <div className={`sk-shelf-header-wrap flex flex-wrap items-baseline justify-between gap-3 ${className}`}>
      <div className="sk-shelf-header">
        <h2 id={id} className="sk-shelf-main">
          {main}
        </h2>
        {secondary && <span className="sk-shelf-sub"> {secondary}</span>}
      </div>
      {action}
    </div>
  );
}
