import React from 'react';

export interface GrowthMeasurement {
  date: string;
  occurred_at: string;
  height_cm?: number;
  weight_kg?: number;
  head_circumference_cm?: number;
  note?: string;
}

const fmtDate = (iso: string, fallback: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return fallback;
  return new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric' }).format(d);
};

/** Measurements exactly as recorded, newest first, as a ruled list. No curves, percentiles or judgments. */
export const GrowthList: React.FC<{ items: GrowthMeasurement[] }> = ({ items }) => {
  const sorted = [...items].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  return (
    <ul className="divide-y divide-rule border-y border-rule">
      {sorted.map((g, i) => {
        const parts = [
          g.height_cm != null && `身高 ${g.height_cm} cm`,
          g.weight_kg != null && `體重 ${g.weight_kg} kg`,
          g.head_circumference_cm != null && `頭圍 ${g.head_circumference_cm} cm`,
        ].filter(Boolean);
        return (
          <li key={`${g.occurred_at}-${i}`} className="py-3 grid grid-cols-[6.5rem_1fr] gap-x-2 items-baseline">
            <time className="pl-1 text-[14px] text-ink-2 tabular-nums">{fmtDate(g.occurred_at, g.date)}</time>
            <div className="min-w-0 pr-1">
              <p className="text-[16px] leading-6 text-ink tabular-nums">
                {parts.map((t, j) => <React.Fragment key={j}>{j > 0 && '，'}<span className="whitespace-nowrap">{t}</span></React.Fragment>)}
              </p>
              {g.note && <p className="text-[14px] text-ink-2 leading-relaxed">{g.note}</p>}
            </div>
          </li>
        );
      })}
    </ul>
  );
};
