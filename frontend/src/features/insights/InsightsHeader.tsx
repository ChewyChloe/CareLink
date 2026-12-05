import React from 'react';
import { Link } from 'react-router-dom';
import { Button, ChildTabs, IconButton } from '../../components/ui';
import { formatMonthDisplay, shiftMonthKey } from '../../lib/calendar-utils';
import { cx } from '../../lib/cx';
import type { InsightsChild, InsightsView } from './useInsights';

/** Two views of the same month, as two text links; the current one is underlined. */
export const ViewSwitch: React.FC<{ current: InsightsView; hrefFor: (v: InsightsView) => string }> = ({ current, hrefFor }) => {
  const items: Array<{ view: InsightsView; label: string }> = [
    { view: 'calendar', label: '月曆' },
    { view: 'reports', label: '趨勢' },
  ];
  return (
    <nav aria-label="切換檢視" className="flex items-center gap-3 -mr-1">
      {items.map((it) => {
        const active = it.view === current;
        return (
          <Link
            key={it.view}
            to={hrefFor(it.view)}
            replace
            aria-current={active ? 'page' : undefined}
            className={cx(
              'h-11 px-1 inline-flex items-center text-[15px] underline-offset-[6px] transition-colors rounded-control',
              'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
              active ? 'text-ink underline decoration-accent decoration-2' : 'text-ink-3 hover:text-ink',
            )}
          >
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
};

/** ‹ 2026 年 12 月 › with a 「本月」 shortcut; months after the current one are not offered. */
export const MonthNav: React.FC<{ month: string; currentMonth: string; onChange: (m: string) => void }> = ({ month, currentMonth, onChange }) => {
  const atLatest = month >= currentMonth;
  return (
    <div className="flex items-center gap-1">
      <IconButton icon="chevron_left" label="上個月" className="-ml-2" onClick={() => onChange(shiftMonthKey(month, -1))} />
      <p className="flex-1 text-[17px] text-ink text-center tabular-nums" aria-live="polite">{formatMonthDisplay(month)}</p>
      <IconButton icon="chevron_right" label="下個月" className="disabled:opacity-30 disabled:pointer-events-none" disabled={atLatest} onClick={() => onChange(shiftMonthKey(month, 1))} />
      {month !== currentMonth && <Button variant="ghost" size="sm" className="h-11 shrink-0 -mr-2" onClick={() => onChange(currentMonth)}>本月</Button>}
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
    {list.length > 1 && <ChildTabs items={list.map((c) => ({ id: c.id, name: c.nickname }))} value={selectedId} onChange={onSelect} className="mb-1" />}
    {showMonth && <MonthNav month={month} currentMonth={currentMonth} onChange={onMonth} />}
  </div>
);
