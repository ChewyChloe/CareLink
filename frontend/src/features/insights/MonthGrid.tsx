import React from 'react';
import { buildMonthGrid, MonthSummaryData, WEEKDAYS } from '../../lib/calendar-utils';
import { cx } from '../../lib/cx';

/**
 * Monday-first month of soft rounded tiles. Each day shows its date, and the number of
 * confirmed records in a small yellow pill; today is peach. A day with a handoff
 * waiting is marked 交班. Tapping a day opens that day's log.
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
    <div className="rounded-[20px] bg-paper-raised border border-rule p-2">
      <div className="grid grid-cols-7 text-[16px] text-ink text-center py-2" aria-hidden>
        {WEEKDAYS.map((w) => <span key={w}>{w}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {days.map((day) => {
          const cell = 'min-h-[54px] rounded-xl';
          if (!day.isCurrentMonth) return <span key={day.dateKey} className={cx(cell, 'bg-well/60')} aria-hidden />;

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
                'flex flex-col items-center justify-center gap-0.5 py-1 transition-colors',
                'focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink',
                day.isToday ? 'bg-peach-strong' : selected ? 'bg-sun-soft' : 'bg-well hover:bg-sun-soft/70',
              )}
            >
              <span className={cx('text-[19px] leading-6 tabular-nums', day.isToday ? 'text-accent font-heavy' : day.isFuture ? 'text-ink-3' : 'text-ink')}>
                {day.dayNumber}
              </span>
              {count > 0
                ? <span className="min-w-[2.2rem] h-[18px] px-1.5 rounded-full bg-sun-mid text-[13px] leading-[18px] text-ink tabular-nums">{count}</span>
                : pending ? null : <span className="h-[18px]" />}
              {pending && <span className="text-[11px] leading-4 text-accent">交班</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
};
