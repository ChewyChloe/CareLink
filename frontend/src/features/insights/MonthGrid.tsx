import React from 'react';
import { Icon } from '../../components/ui';
import { buildMonthGrid, MonthSummaryData, WEEKDAYS } from '../../lib/calendar-utils';
import { cx } from '../../lib/cx';

/** Monday-first month grid. Each day shows its confirmed-record count and markers; tapping opens that day. */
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
      <div className="grid grid-cols-7 text-center text-[12px] text-on-surface-variant pb-2" aria-hidden>
        {WEEKDAYS.map((w, i) => <span key={w} className={i >= 5 ? 'text-outline' : undefined}>{w}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {days.map((day) => {
          const s = day.isCurrentMonth ? data[day.dateKey] : undefined;
          const count = s?.confirmed_count || 0;
          const feed = s?.breakdown?.feed || 0;
          const sleep = s?.breakdown?.sleep || 0;
          const pickup = Boolean(s?.has_planned_pickup);
          const pending = (s?.pending_handoff_count || 0) > 0;
          const selected = day.dateKey === selectedDate && day.isCurrentMonth;
          const label = [
            `${m} 月 ${day.dayNumber} 日`,
            day.isToday && '今天',
            count > 0 ? `已確認 ${count} 筆` : '沒有紀錄',
            pickup && '有預計接回',
            pending && '有待確認交班',
          ].filter(Boolean).join('，');

          if (!day.isCurrentMonth) {
            return <span key={day.dateKey} className="min-h-[60px]" aria-hidden />;
          }
          return (
            <button
              key={day.dateKey}
              type="button"
              onClick={() => onSelectDay(day.dateKey)}
              aria-label={label}
              aria-current={day.isToday ? 'date' : undefined}
              className={cx(
                'relative min-h-[60px] rounded-2xl flex flex-col items-center pt-1.5 pb-1 gap-0.5 transition-colors',
                'focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
                selected ? 'bg-primary-fixed' : count > 0 ? 'bg-surface-container-low hover:bg-surface-container' : 'hover:bg-surface-container-low',
              )}
            >
              <span
                className={cx(
                  'w-7 h-7 rounded-full inline-flex items-center justify-center text-[14px] tabular-nums',
                  day.isToday ? 'ring-2 ring-primary text-primary' : day.isFuture ? 'text-outline' : 'text-on-surface',
                )}
              >
                {day.dayNumber}
              </span>
              {count > 0 ? (
                <span className="text-[12px] leading-4 text-on-surface-variant tabular-nums">{count}</span>
              ) : (
                <span className="h-4" />
              )}
              <span className="flex items-center gap-0.5 h-1.5">
                {feed > 0 && <span className="w-1.5 h-1.5 rounded-full bg-secondary-container" />}
                {sleep > 0 && <span className="w-1.5 h-1.5 rounded-full bg-tertiary-container" />}
                {pending && <span className="w-1.5 h-1.5 rounded-full bg-primary" />}
              </span>
              {pickup && (
                <Icon name="directions_walk" size={13} className="absolute top-1 right-1 text-success" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const MonthLegend: React.FC = () => (
  <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-on-surface-variant">
    <li className="flex items-center gap-1"><span className="min-w-4 h-4 px-1 rounded bg-surface-container-low text-on-surface tabular-nums text-center leading-4">3</span>當天已確認筆數</li>
    <li className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-secondary-container" />喝奶</li>
    <li className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-tertiary-container" />睡眠</li>
    <li className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-primary" />待確認交班</li>
    <li className="flex items-center gap-0.5"><Icon name="directions_walk" size={14} className="text-success" />預計接回</li>
  </ul>
);
