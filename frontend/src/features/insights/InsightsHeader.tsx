import React from 'react';
import { Link } from 'react-router-dom';
import { ChildAvatar, Icon } from '../../components/ui';
import { formatMonthDisplay, shiftMonthKey } from '../../lib/calendar-utils';
import { cx } from '../../lib/cx';
import type { InsightsChild, InsightsView } from './useInsights';

/** Two views of the same month: the day grid and the trend report. */
export const ViewSwitch: React.FC<{ current: InsightsView; hrefFor: (v: InsightsView) => string }> = ({ current, hrefFor }) => {
  const items: Array<{ view: InsightsView; label: string; icon: string }> = [
    { view: 'calendar', label: '月曆', icon: 'calendar_month' },
    { view: 'reports', label: '趨勢', icon: 'monitoring' },
  ];
  return (
    <nav aria-label="切換檢視" className="flex p-1 rounded-full bg-surface-container-low">
      {items.map((it) => {
        const active = it.view === current;
        return (
          <Link
            key={it.view}
            to={hrefFor(it.view)}
            replace
            aria-current={active ? 'page' : undefined}
            className={cx(
              'h-9 px-3 rounded-full inline-flex items-center gap-1 text-[14px] transition-colors',
              'focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
              active ? 'bg-surface-container-lowest text-primary shadow-card' : 'text-on-surface-variant hover:text-on-surface',
            )}
          >
            <Icon name={it.icon} size={18} />{it.label}
          </Link>
        );
      })}
    </nav>
  );
};

export const ChildTabs: React.FC<{ list: InsightsChild[]; selectedId?: string; onSelect: (id: string) => void }> = ({ list, selectedId, onSelect }) => (
  <div className="flex gap-2 overflow-x-auto -mx-1 px-1" role="tablist" aria-label="選擇孩子">
    {list.map((c) => (
      <button
        key={c.id}
        type="button"
        role="tab"
        aria-selected={c.id === selectedId}
        onClick={() => onSelect(c.id)}
        className={cx(
          'shrink-0 h-9 pl-1 pr-3.5 rounded-full flex items-center gap-2 text-[14px] border transition',
          c.id === selectedId ? 'bg-primary-fixed border-primary text-on-primary-fixed-variant' : 'bg-surface-container-lowest border-surface-container-high text-on-surface',
        )}
      >
        <ChildAvatar name={c.nickname} src={c.avatarUrl} size={28} />{c.nickname}
      </button>
    ))}
  </div>
);

/** ‹ 2026 年 12 月 › with a 「本月」 shortcut; months after the current one are not offered. */
export const MonthNav: React.FC<{ month: string; currentMonth: string; onChange: (m: string) => void }> = ({ month, currentMonth, onChange }) => {
  const atLatest = month >= currentMonth;
  const arrow = 'w-11 h-11 rounded-full inline-flex items-center justify-center text-on-surface hover:bg-surface-container-high disabled:opacity-30 disabled:pointer-events-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary';
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center -ml-2">
        <button type="button" className={arrow} aria-label="上個月" onClick={() => onChange(shiftMonthKey(month, -1))}>
          <Icon name="chevron_left" size={24} />
        </button>
        <p className="text-[17px] text-on-surface min-w-[7.5em] text-center tabular-nums" aria-live="polite">{formatMonthDisplay(month)}</p>
        <button type="button" className={arrow} aria-label="下個月" disabled={atLatest} onClick={() => onChange(shiftMonthKey(month, 1))}>
          <Icon name="chevron_right" size={24} />
        </button>
      </div>
      {month !== currentMonth && (
        <button
          type="button"
          onClick={() => onChange(currentMonth)}
          className="h-9 px-3.5 rounded-full inline-flex items-center gap-1 text-[14px] text-primary bg-primary-fixed/60 hover:bg-primary-fixed focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon name="today" size={18} />本月
        </button>
      )}
    </div>
  );
};

export const InsightsHeaderExtra: React.FC<{
  list: InsightsChild[];
  selectedId?: string;
  onSelect: (id: string) => void;
  month: string;
  currentMonth: string;
  onMonth: (m: string) => void;
  showMonth: boolean;
}> = ({ list, selectedId, onSelect, month, currentMonth, onMonth, showMonth }) => (
  <div className="flex flex-col gap-1">
    {list.length > 1 && <ChildTabs list={list} selectedId={selectedId} onSelect={onSelect} />}
    {showMonth && <MonthNav month={month} currentMonth={currentMonth} onChange={onMonth} />}
  </div>
);
