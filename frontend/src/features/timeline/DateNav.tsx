import React from 'react';
import { Button, IconButton } from '../../components/ui';
import { shiftDateKey } from '../../lib/calendar-utils';

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

function label(dateKey: string, todayKey: string) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const wd = WEEK[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const year = y !== Number(todayKey.slice(0, 4)) ? `${y}年` : '';
  const rel = dateKey === todayKey ? '今天' : dateKey === shiftDateKey(todayKey, -1) ? '昨天' : `週${wd}`;
  return { main: `${year}${m}月${d}日`, rel };
}

/** Previous / next day, a native date picker on the date itself, and a shortcut back to today. */
export const DateNav: React.FC<{ date: string; todayKey: string; onChange: (date: string) => void }> = ({ date, todayKey, onChange }) => {
  const isToday = date === todayKey;
  const { main, rel } = label(date, todayKey);
  return (
    <div className="flex items-center gap-2">
      <IconButton icon="chevron_left" tone="soft" label="前一天" onClick={() => onChange(shiftDateKey(date, -1))} />
      <label className="relative flex-1 min-w-0 max-w-[15rem] mx-auto h-11 rounded-full bg-well-2 flex items-center justify-center gap-2 px-4 cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-ink">
        <span className="text-[18px] text-ink whitespace-nowrap">{main}</span>
        <span className="text-[17px] text-ink whitespace-nowrap">{rel}</span>
        <input
          type="date"
          aria-label="選擇日期"
          value={date}
          max={todayKey}
          onChange={(e) => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) onChange(e.target.value > todayKey ? todayKey : e.target.value); }}
          onClick={(e) => { try { (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.(); } catch { /* not supported */ } }}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
      </label>
      <IconButton icon="chevron_right" tone="soft" label="後一天" className="disabled:opacity-30 disabled:pointer-events-none" disabled={isToday || date > todayKey} onClick={() => onChange(shiftDateKey(date, 1))} />
      {!isToday && <Button variant="tonal" size="sm" className="h-11 shrink-0" onClick={() => onChange(todayKey)}>今天</Button>}
    </div>
  );
};
