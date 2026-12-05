import React from 'react';
import { cx } from '../../lib/cx';

/** Child switcher: names as text tabs with an underline. Render it only for two or more children. */
export const ChildTabs: React.FC<{
  items: Array<{ id: string; name: string }>;
  value?: string;
  onChange: (id: string) => void;
  className?: string;
}> = ({ items, value, onChange, className }) => (
  <div role="tablist" aria-label="選擇孩子" className={cx('flex gap-5 overflow-x-auto -mb-3', className)}>
    {items.map((c) => {
      const on = c.id === value;
      return (
        <button
          key={c.id}
          type="button"
          role="tab"
          aria-selected={on}
          onClick={() => onChange(c.id)}
          className={cx(
            'shrink-0 h-10 border-b-2 text-[16px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
            on ? 'border-accent text-ink' : 'border-transparent text-ink-3 hover:text-ink',
          )}
        >
          {c.name}
        </button>
      );
    })}
  </div>
);
