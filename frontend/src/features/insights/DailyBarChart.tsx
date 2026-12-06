import React, { useState } from 'react';
import { cx } from '../../lib/cx';
import { daysInMonth, pad2, shortDate } from './month';

/** Top of the axis: three equal steps of 1/2/5 × 10^n, or whole `unitStep`s (60 for minutes → hours). */
function niceMax(v: number, unitStep?: number): number {
  if (v <= 0) return 3 * (unitStep || 1);
  const step = v / 3;
  if (unitStep) return Math.ceil(step / unitStep) * unitStep * 3;
  const p = 10 ** Math.floor(Math.log10(step));
  const n = step / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p * 3;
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
  /** Axis steps in whole multiples of this (60 for minutes). */
  unitStep?: number;
  /** Short axis label; defaults to `format`. */
  axisFormat?: (v: number) => string;
}> = ({ month, values, format, label, unitStep, axisFormat }) => {
  const n = daysInMonth(month);
  const keys = Array.from({ length: n }, (_, i) => `${month}-${pad2(i + 1)}`);
  const withData = keys.filter((k) => (values[k] || 0) > 0);
  const latest = withData[withData.length - 1];
  const [active, setActive] = useState<string | null>(null);
  const shown = active && values[active] ? active : latest;
  const max = niceMax(Math.max(...withData.map((k) => values[k])), unitStep);
  const ticks = [1, 10, 20, n];

  return (
    <figure className="flex flex-col gap-1" aria-label={label}>
      <figcaption className="flex items-center gap-2 min-h-8 tabular-nums">
        {shown && <span className="h-8 px-3 rounded-lg bg-ok-chip text-[17px] leading-8 text-ink font-heavy">{format(values[shown])}</span>}
        <span className="text-[15px] text-ink-2">{shown ? (shown === latest && !active ? `最近一天・${shortDate(shown)}` : shortDate(shown)) : ''}</span>
      </figcaption>
      <div className="relative h-32 mt-4 ml-14">
        {[0, 1 / 3, 2 / 3, 1].map((f) => (
          <React.Fragment key={f}>
            <div className={cx('absolute inset-x-0', f === 1 ? 'border-t-0' : 'border-t border-rule')} style={{ top: `${f * 100}%` }} aria-hidden />
            <span className="absolute -left-14 w-12 text-right -translate-y-1/2 text-[12px] text-ink-2 tabular-nums whitespace-nowrap" style={{ top: `${f * 100}%` }} aria-hidden>{(axisFormat || format)(Math.round(max * (1 - f)))}</span>
          </React.Fragment>
        ))}
        <div className="absolute inset-0 flex items-end gap-[2px] border-b-2 border-l-2 border-ink/70" onMouseLeave={() => setActive(null)}>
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
                    className={cx('block w-full rounded-t-[3px] transition-colors', isOn ? 'bg-dot-green' : 'bg-dot-green/55')}
                    style={{ height: `${Math.max(3, (v / max) * 100)}%` }}
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>
      <div className="relative h-4 ml-14 text-[13px] text-ink-2 tabular-nums" aria-hidden>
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
