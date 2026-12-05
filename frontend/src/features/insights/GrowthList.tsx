import React from 'react';
import { Chip } from '../../components/ui';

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

/** Measurements exactly as recorded, newest first. No curves, percentiles or judgments. */
export const GrowthList: React.FC<{ items: GrowthMeasurement[] }> = ({ items }) => {
  const sorted = [...items].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  return (
    <ul className="flex flex-col divide-y divide-surface-container-high">
      {sorted.map((g, i) => (
        <li key={`${g.occurred_at}-${i}`} className="py-3 first:pt-0 last:pb-0 flex flex-col gap-1.5">
          <p className="text-[13px] text-on-surface-variant">{fmtDate(g.occurred_at, g.date)}</p>
          <div className="flex flex-wrap gap-1.5">
            {g.height_cm != null && <Chip tone="primary" icon="height">身高 {g.height_cm} cm</Chip>}
            {g.weight_kg != null && <Chip tone="secondary" icon="scale">體重 {g.weight_kg} kg</Chip>}
            {g.head_circumference_cm != null && <Chip tone="tertiary" icon="face">頭圍 {g.head_circumference_cm} cm</Chip>}
          </div>
          {g.note && <p className="text-[14px] text-on-surface leading-relaxed">{g.note}</p>}
        </li>
      ))}
    </ul>
  );
};
