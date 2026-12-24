import React, { useState } from 'react';

export interface LinePoint { at: string; value: number }

const DAY = 864e5;
const ymd = (iso: string) => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric' }).format(new Date(iso));
const ym = (iso: string) => ymd(iso).split('/').slice(0, 2).join('/');

/** Three even steps of 1/2/5 × 10^n that hold every value. */
function scale(values: number[]) {
  const min = Math.min(...values), max = Math.max(...values);
  for (let step = 0.1; ; step = Number((step * ({ 1: 2, 2: 2.5, 5: 2 } as Record<string, number>)[String(step).replace(/[0.]/g, '')[0]]).toPrecision(1))) {
    const lo = Math.floor(min / step + 1e-9) * step;
    if (lo + step * 3 >= max - 1e-9) return { lo, hi: lo + step * 3, step };
  }
}

/**
 * One measurement over time, spaced by date. The line joins what was measured and goes no further:
 * no curve is drawn through it and nothing is compared with other children.
 */
export const LineChart: React.FC<{ points: LinePoint[]; unit: string; label: string }> = ({ points, unit, label }) => {
  const [active, setActive] = useState<number | null>(null);
  const pts = [...points].sort((a, b) => a.at.localeCompare(b.at));
  const shown = active ?? pts.length - 1;
  const { lo, hi, step } = scale(pts.map((p) => p.value));
  const t0 = Date.parse(pts[0].at), t1 = Math.max(Date.parse(pts[pts.length - 1].at), t0 + DAY);
  const x = (p: LinePoint) => 3 + ((Date.parse(p.at) - t0) / (t1 - t0)) * 94;
  const y = (v: number) => 100 - ((v - lo) / (hi - lo)) * 100;
  const fmt = (v: number) => `${Number(v.toFixed(1))} ${unit}`;
  return (
    <figure className="flex flex-col gap-1" aria-label={label}>
      <figcaption className="flex items-center gap-2 min-h-8 tabular-nums">
        <span className="h-8 px-3 rounded-lg bg-ok-chip text-[17px] leading-8 text-ink font-heavy">{fmt(pts[shown].value)}</span>
        <span className="text-[15px] text-ink-2">{active === null ? '最近一次・' : ''}{ymd(pts[shown].at)}</span>
      </figcaption>
      <div className="relative h-32 mt-4 ml-14" onMouseLeave={() => setActive(null)}>
        {[0, 1, 2, 3].map((i) => (
          <React.Fragment key={i}>
            {i > 0 && <div className="absolute inset-x-0 border-t border-rule" style={{ top: `${100 - (i * 100) / 3}%` }} aria-hidden />}
            <span className="absolute -left-14 w-12 text-right -translate-y-1/2 text-[12px] text-ink-2 tabular-nums whitespace-nowrap" style={{ top: `${100 - (i * 100) / 3}%` }} aria-hidden>{fmt(lo + step * i)}</span>
          </React.Fragment>
        ))}
        <div className="absolute inset-0 border-b-2 border-l-2 border-ink/70" aria-hidden />
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full overflow-visible text-ok" aria-hidden>
          <polyline points={pts.map((p) => `${x(p)},${y(p.value)}`).join(' ')} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {pts.map((p, i) => (
          <button
            key={`${p.at}-${i}`}
            type="button"
            onClick={() => setActive(i)}
            onMouseEnter={() => setActive(i)}
            onFocus={() => setActive(i)}
            aria-label={`${ymd(p.at)} ${fmt(p.value)}`}
            className="absolute w-8 h-8 -ml-4 -mt-4 flex items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            style={{ left: `${x(p)}%`, top: `${y(p.value)}%` }}
          >
            <span className={`rounded-full bg-ok ring-2 ring-paper-raised ${i === shown ? 'w-3.5 h-3.5' : 'w-2.5 h-2.5'}`} />
          </button>
        ))}
      </div>
      <div className="flex justify-between ml-14 text-[13px] text-ink-2 tabular-nums" aria-hidden>
        <span>{ym(pts[0].at)}</span>
        {ym(pts[pts.length - 1].at) !== ym(pts[0].at) && <span>{ym(pts[pts.length - 1].at)}</span>}
      </div>
    </figure>
  );
};
