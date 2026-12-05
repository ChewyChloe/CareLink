import React from 'react';
import { ChildAvatar } from '../../components/ui';
import { cx } from '../../lib/cx';

/** Pill tablist for switching between children (same look as the entry page). */
export const ChildTabs: React.FC<{ items: Array<{ id: string; name: string }>; selected?: string; onSelect: (id: string) => void; disabled?: boolean }> = ({ items, selected, onSelect, disabled }) => (
  <div className="flex gap-2 overflow-x-auto -mx-1 px-1" role="tablist" aria-label="選擇孩子">
    {items.map((c) => (
      <button
        key={c.id}
        type="button"
        role="tab"
        aria-selected={c.id === selected}
        disabled={disabled}
        onClick={() => onSelect(c.id)}
        className={cx('shrink-0 h-9 pl-1 pr-3.5 rounded-full flex items-center gap-2 text-[14px] border transition disabled:opacity-60', c.id === selected ? 'bg-primary-fixed border-primary text-on-primary-fixed-variant' : 'bg-surface-container-lowest border-surface-container-high text-on-surface')}
      >
        <ChildAvatar name={c.name} size={28} />{c.name}
      </button>
    ))}
  </div>
);
