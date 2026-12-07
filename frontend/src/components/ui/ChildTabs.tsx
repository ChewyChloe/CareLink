import React from 'react';
import { cx } from '../../lib/cx';

/** Child switcher as pills, for two or more children; with onAdd it also ends in a 「＋ 新增寶寶」 pill. */
export const ChildTabs: React.FC<{
  items: Array<{ id: string; name: string }>;
  value?: string;
  onChange: (id: string) => void;
  onAdd?: () => void;
  className?: string;
}> = ({ items, value, onChange, onAdd, className }) => (
  <div className={cx('flex gap-2 overflow-x-auto', className)}>
    <div role="tablist" aria-label="選擇孩子" className="flex gap-2">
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
            'shrink-0 h-10 px-4 rounded-full text-[16px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink',
            on ? 'bg-sun-mid text-ink font-medium-ink' : 'bg-well text-ink-2 hover:text-ink',
          )}
        >
          {c.name}
        </button>
      );
    })}
    </div>
    {onAdd && (
      <button
        type="button"
        onClick={onAdd}
        className="shrink-0 h-10 px-4 rounded-full text-[16px] border border-dashed border-ink-2 text-ink-2 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
      >
        ＋ 新增寶寶
      </button>
    )}
  </div>
);
