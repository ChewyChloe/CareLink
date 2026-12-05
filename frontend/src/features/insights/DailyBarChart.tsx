import React, { useState } from 'react';
import { cx } from '../../lib/cx';
import { daysInMonth, pad2, shortDate } from './month';

/** Rounds up to 1/2/5 × 10^n so the single gridline sits on a readable number. */
function niceCeil(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

/**
 * One ink bar per calendar day of the month on a hairline baseline; days without data
 * stay empty (no fake zeros drawn). Tap or hover a bar to read its exact value above the plot.
 */
export const DailyBarChart: React.FC<{
  month: string;
  values: Record<string, number>;
  format: (v: number) => string;
  label: string;
}> = ({ month, values, format, label }) => {
  const n = daysInMonth(month);
  const keys = Array.from({ length: n }, (_, i) => `${month}-${pad2(i + 1)}`);
  const withData = keys.filter((k) => (values[k] || 0) > 0);
  const latest = withData[withData.length - 1];
  const [active, setActive] = useState<string | null>(null);
  const shown = active && values[active] ? active : latest;
  const max = niceCeil(Math.max(...withData.map((k) => values[k])));
  const ticks = [1, 10, 20, n];

  return (
    <figure className="flex flex-col gap-1" aria-label={label}>
      <figcaption className="flex items-baseline gap-2 min-h-7 tabular-nums">
        <span className="text-[17px] text-ink">{shown ? format(values[shown]) : ''}</span>
        <span className="text-[14px] text-ink-3">{shown ? (shown === latest && !active ? `最近一天，${shortDate(shown)}` : shortDate(shown)) : ''}</span>
      </figcaption>
      <div className="relative h-32 mt-4">
        <div className="absolute inset-x-0 top-0 border-t border-rule" aria-hidden />
        <span className="absolute right-0 top-0 -translate-y-full pb-0.5 text-[12px] text-ink-3 tabular-nums" aria-hidden>{format(max)}</span>
        <div className="absolute inset-0 flex items-end gap-[2px] border-b border-ink-3" onMouseLeave={() => setActive(null)}>
          {keys.map((k) => {
            const v = values[k] || 0;
            const isOn = k === shown;
            return (
              <button
                key={k}
                type="button"
                disabled={v <= 0}
                onClick={() => setActive(k)}
                onMouseEnter={() => v > 0 && setActive(k)}
                onFocus={() => setActive(k)}
                aria-label={`${shortDate(k)} ${v > 0 ? format(v) : '沒有紀錄'}`}
                className="flex-1 h-full flex items-end min-w-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default"
              >
                {v > 0 && (
                  <span
                    className={cx('block w-full transition-colors', isOn ? 'bg-ink' : 'bg-ink/25')}
                    style={{ height: `${Math.max(3, (v / max) * 100)}%` }}
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>
      <div className="relative h-4 text-[12px] text-ink-3 tabular-nums" aria-hidden>
        {ticks.map((d) => (
          <span
            key={d}
            className={cx('absolute', d === 1 ? 'left-0' : d === n ? 'right-0' : '-translate-x-1/2')}
            style={d === 1 || d === n ? undefined : { left: `${((d - 0.5) / n) * 100}%` }}
          >
            {Number(month.slice(5))}/{d}
          </span>
        ))}
      </div>
    </figure>
  );
};
