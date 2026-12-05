import React from 'react';
import { buildMonthGrid, MonthSummaryData, WEEKDAYS } from '../../lib/calendar-utils';
import { cx } from '../../lib/cx';

/**
 * Monday-first month page with hairline cells, like a printed calendar.
 * Each day shows its date and confirmed-record count in ink; a day with a handoff
 * waiting is marked 交班 in the accent. Tapping a day opens that day's log.
 */
export const MonthGrid: React.FC<{
  month: string;
  data: MonthSummaryData;
  selectedDate: string | null;
  onSelectDay: (dateKey: string) => void;
}> = ({ month, data, selectedDate, onSelectDay }) => {
  const [y, m] = month.split('-').map(Number);
  const days = buildMonthGrid(y, m - 1);
  return (
    <div>
      <div className="grid grid-cols-7 text-[13px] text-ink-3 pb-1.5" aria-hidden>
        {WEEKDAYS.map((w) => <span key={w} className="pl-1.5">{w}</span>)}
      </div>
      <div className="grid grid-cols-7 border-t border-l border-rule">
        {days.map((day) => {
          const cell = 'min-h-[64px] border-r border-b border-rule';
          if (!day.isCurrentMonth) return <span key={day.dateKey} className={cell} aria-hidden />;

          const s = data[day.dateKey];
          const count = s?.confirmed_count || 0;
          const pickup = Boolean(s?.has_planned_pickup);
          const pending = (s?.pending_handoff_count || 0) > 0;
          const selected = day.dateKey === selectedDate;
          const label = [
            `${m} 月 ${day.dayNumber} 日`,
            day.isToday && '今天',
            count > 0 ? `已確認 ${count} 筆` : '沒有紀錄',
            pickup && '有預計接回',
            pending && '有待確認交班',
          ].filter(Boolean).join('，');

          return (
            <button
              key={day.dateKey}
              type="button"
              onClick={() => onSelectDay(day.dateKey)}
              aria-label={label}
              aria-current={day.isToday ? 'date' : undefined}
              className={cx(
                cell,
                'flex flex-col justify-between px-1.5 pt-1 pb-1 text-left transition-colors',
                'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
                selected ? 'bg-accent-soft' : 'hover:bg-well/60',
              )}
            >
              <span
                className={cx(
                  'text-[14px] leading-5 tabular-nums',
                  day.isToday ? 'text-accent underline decoration-2 underline-offset-4' : day.isFuture ? 'text-ink-3' : 'text-ink-2',
                )}
              >
                {day.dayNumber}
              </span>
              <span className="flex items-baseline justify-between gap-0.5 min-h-5">
                {pending ? <span className="text-[11px] leading-4 text-accent">交班</span> : <span />}
                {count > 0 && <span className="text-[17px] leading-5 text-ink tabular-nums">{count}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
