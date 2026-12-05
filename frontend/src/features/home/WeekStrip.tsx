import React from 'react';
import { shiftDateKey } from '../../lib/calendar-utils';
import { cx } from '../../lib/cx';

const NAMES = ['一', '二', '三', '四', '五', '六', '日'];
const weekday = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // Monday = 0
};

/** This week, Monday first. Today sits on a yellow blob; a past day opens that day's log. */
export const WeekStrip: React.FC<{ todayKey: string; onPick: (dateKey: string) => void }> = ({ todayKey, onPick }) => {
  const monday = shiftDateKey(todayKey, -weekday(todayKey));
  const days = Array.from({ length: 7 }, (_, i) => shiftDateKey(monday, i));
  return (
    <nav aria-label="本週" className="grid grid-cols-7 border-y border-rule py-2">
      {days.map((key, i) => {
        const today = key === todayKey;
        const future = key > todayKey;
        return (
          <button
            key={key}
            type="button"
            disabled={future}
            aria-current={today ? 'date' : undefined}
            aria-label={`${Number(key.slice(5, 7))}月${Number(key.slice(8))}日 週${NAMES[i]}`}
            onClick={() => onPick(key)}
            className="flex flex-col items-center gap-1 py-1 rounded-2xl text-ink disabled:text-ink-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
          >
            <span className="text-[14px] text-ink-2">{NAMES[i]}</span>
            <span className={cx('w-10 h-9 flex items-center justify-center text-[18px] tabular-nums', today && 'bg-sun-mid rounded-[45%_55%_50%_50%/55%_50%_50%_45%] font-heavy')}>
              {Number(key.slice(8))}
            </span>
          </button>
        );
      })}
    </nav>
  );
};
