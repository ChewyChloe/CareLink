import type { GrowthMeasurement } from './GrowthList';
import { previewDays } from './month';

/** Shape returned by GET /api/children/:id/reports?month=YYYY-MM. */
export interface GrowthReportData {
  month: string;
  attendance_days: number;
  total_records: number;
  milk_total_count: number;
  milk_total_volume_ml: number;
  /** Average length of one sleep segment in the month, in minutes. */
  nap_average_minutes: number;
  milk_trend: Array<{ date: string; label: string; total_ml: number }>;
  sleep_trend: Array<{ date: string; total_minutes: number; hours_text: string }>;
  /** All measurements on record for the child, not only this month. */
  growth_measurements: GrowthMeasurement[];
}

export const toDayMap = <T>(rows: T[] | undefined, key: (r: T) => string, val: (r: T) => number) => {
  const map: Record<string, number> = {};
  for (const r of rows || []) map[key(r)] = (map[key(r)] || 0) + val(r);
  return map;
};

/** Synthetic report for ?preview=true / ?demo=true, derived from the same synthetic days as the preview calendar. */
export function previewReport(month: string, seed = 0): GrowthReportData {
  const days = previewDays(month, seed);
  const sleepSegments = days.reduce((a, d) => a + d.sleeps, 0);
  const sleepMinutes = days.reduce((a, d) => a + d.sleepMinutes, 0);
  return {
    month,
    attendance_days: days.length,
    total_records: days.reduce((a, d) => a + d.feeds + d.sleeps + d.other, 0),
    milk_total_count: days.reduce((a, d) => a + d.feeds, 0),
    milk_total_volume_ml: days.reduce((a, d) => a + d.milkMl, 0),
    nap_average_minutes: sleepSegments ? Math.round(sleepMinutes / sleepSegments) : 0,
    milk_trend: days.map((d) => ({ date: d.dateKey, label: d.dateKey.slice(5), total_ml: d.milkMl })),
    sleep_trend: days.map((d) => ({ date: d.dateKey, total_minutes: d.sleepMinutes, hours_text: '' })),
    growth_measurements: [
      { date: '9/15', occurred_at: '2026-09-15T01:30:00.000Z', height_cm: 78.5, weight_kg: 10.2, head_circumference_cm: 45.5, note: '合成範例：早上量測' },
      { date: '8/15', occurred_at: '2026-08-15T01:30:00.000Z', height_cm: 77.0, weight_kg: 9.8, head_circumference_cm: 45.0 },
    ],
  };
}
