import React from 'react';
import { Link } from 'react-router-dom';
import { Button, ChildTabs, IconButton } from '../../components/ui';
import { shiftMonthKey } from '../../lib/calendar-utils';
import { cx } from '../../lib/cx';
import type { InsightsChild, InsightsView } from './useInsights';

/** 月曆 | 趨勢 as one pill switch; the current half is yellow. */
export const ViewSwitch: React.FC<{ current: InsightsView; hrefFor: (v: InsightsView) => string }> = ({ current, hrefFor }) => {
  const items: Array<{ view: InsightsView; label: string }> = [
    { view: 'calendar', label: '月曆' },
    { view: 'reports', label: '趨勢' },
  ];
  return (
    <nav aria-label="切換檢視" className="grid grid-cols-2 p-1 rounded-full bg-paper-raised border border-rule">
      {items.map((it) => {
        const active = it.view === current;
        return (
          <Link
            key={it.view}
            to={hrefFor(it.view)}
            replace
            aria-current={active ? 'page' : undefined}
            className={cx(
              'h-11 rounded-full inline-flex items-center justify-center text-[18px] transition-colors',
              'focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink',
              active ? 'bg-sun-mid text-ink font-medium-ink' : 'text-ink-2 hover:text-ink',
            )}
          >
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
};

const monthTitle = (key: string) => `${key.slice(0, 4)}年${Number(key.slice(5, 7))}月`;

/** ← 2026年12月 → with a 「本月」 shortcut; months after the current one are not offered. */
export const MonthNav: React.FC<{ month: string; currentMonth: string; onChange: (m: string) => void }> = ({ month, currentMonth, onChange }) => {
  const atLatest = month >= currentMonth;
  return (
    <div className="flex items-center gap-3">
      <IconButton icon="arrow_back" tone="soft" label="上個月" onClick={() => onChange(shiftMonthKey(month, -1))} />
      <p className="flex-1 text-[23px] text-ink text-center font-heavy tabular-nums" aria-live="polite">{monthTitle(month)}</p>
      {month !== currentMonth && <Button variant="tonal" size="sm" className="shrink-0" onClick={() => onChange(currentMonth)}>本月</Button>}
      <IconButton icon="arrow_forward" tone="soft" label="下個月" className="disabled:opacity-30 disabled:pointer-events-none" disabled={atLatest} onClick={() => onChange(shiftMonthKey(month, 1))} />
    </div>
  );
};

/** Under the title: child pills, the 月曆/趨勢 switch and the month, each on its own ruled line. */
export const InsightsHeaderExtra: React.FC<{
  list: InsightsChild[];
  selectedId?: string;
  onSelect: (id: string) => void;
  month: string;
  currentMonth: string;
  onMonth: (m: string) => void;
  showMonth: boolean;
  view: React.ReactNode;
}> = ({ list, selectedId, onSelect, month, currentMonth, onMonth, showMonth, view }) => (
  <div className="flex flex-col pt-3">
    {list.length > 1 && <ChildTabs items={list.map((c) => ({ id: c.id, name: c.nickname }))} value={selectedId} onChange={onSelect} className="pb-3" />}
    <div className="pb-3 border-b border-rule">{view}</div>
    {showMonth && <div className="py-3 border-b border-rule"><MonthNav month={month} currentMonth={currentMonth} onChange={onMonth} /></div>}
  </div>
);
