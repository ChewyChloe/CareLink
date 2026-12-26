import { DayInput, toMinutes } from './month-engine';
import { RatePlan } from './rate-plan';

/**
 * 試算: a made-up month from a few counts ("延托大概幾次"), run through the same engine as the real
 * bill, so a family can see a likely month before signing. Pure.
 */
export interface Scenario {
  /** 延托: times in the month, and how long each. Only for a child with regular day care. */
  overtime_times: number;
  overtime_minutes: number;
  /** 平日臨托: only for a child without regular day care on that weekday. */
  temp_weekday_times: number;
  temp_weekday_hours: number;
  temp_holiday_times: number;
  temp_holiday_hours: number;
  night_weekday: number;
  night_holiday: number;
}
export const EMPTY_SCENARIO: Scenario = { overtime_times: 0, overtime_minutes: 30, temp_weekday_times: 0, temp_weekday_hours: 4, temp_holiday_times: 0, temp_holiday_hours: 4, night_weekday: 0, night_holiday: 0 };

export function validateScenario(s: any): string[] {
  const int = (v: unknown, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;
  if (!s) return ['請填寫試算的次數'];
  for (const k of ['overtime_times', 'temp_weekday_times', 'temp_holiday_times', 'night_weekday', 'night_holiday'] as const) if (!int(s[k], 31)) return ['次數要是 0 到 31 的整數'];
  if (!int(s.overtime_minutes, 600)) return ['延托一次的分鐘數要在 0 到 600 之間'];
  for (const k of ['temp_weekday_hours', 'temp_holiday_hours'] as const) if (!(typeof s[k] === 'number' && s[k] >= 0 && s[k] <= 24)) return ['臨托一次的時數要在 0 到 24 之間'];
  return [];
}

const isoWeekday = (date: string) => { const w = new Date(`${date}T00:00:00Z`).getUTCDay(); return w === 0 ? 7 : w; };

/** The month's days for the engine, and what could not be placed (more nights than the month has days). */
export function estimateDays(plan: RatePlan, dates: string[], holidays: Set<string>, s: Scenario): { days: DayInput[]; regular_days: number; left_out: string[] } {
  const enrolled = plan.monthly.amount !== null;
  const start = toMinutes(plan.monthly.start);
  const end = toMinutes(plan.monthly.end);
  const nightStart = toMinutes(plan.night.start);
  const nightEnd = toMinutes(plan.night.end) + 1440;
  const days: DayInput[] = dates.map((date) => ({ date, day_type: holidays.has(date) ? 'HOLIDAY' : 'WORKDAY', stays: [], absence: null }));
  const isRegular = (d: DayInput) => enrolled && d.day_type === 'WORKDAY' && plan.monthly.weekdays.includes(isoWeekday(d.date));
  const regular = days.filter(isRegular);
  const spareWorkdays = days.filter((d) => d.day_type === 'WORKDAY' && !isRegular(d));
  const off = days.filter((d) => d.day_type === 'HOLIDAY');
  const left: string[] = [];
  /** Puts `n` of something on the first days of a list; says so when the month is too short. */
  const place = (list: DayInput[], n: number, label: string, put: (d: DayInput) => void) => {
    list.slice(0, n).forEach(put);
    if (n > list.length) left.push(`${label}只排得下 ${list.length} 次`);
  };

  for (const d of regular) d.stays.push({ start, end });
  place(regular, s.overtime_minutes > 0 ? s.overtime_times : 0, '延托', (d) => { d.stays[0].end += s.overtime_minutes; });
  place(spareWorkdays, s.temp_weekday_hours > 0 ? s.temp_weekday_times : 0, '平日臨托', (d) => d.stays.push({ start, end: start + Math.round(s.temp_weekday_hours * 60) }));
  place(off, s.temp_holiday_hours > 0 ? s.temp_holiday_times : 0, '假日臨托', (d) => d.stays.push({ start, end: start + Math.round(s.temp_holiday_hours * 60) }));
  // A night starts when the night window does, so it adds the night and nothing else.
  const night = (d: DayInput) => d.stays.push({ start: nightStart, end: nightEnd });
  // From the end of the list, so nights and 延托 or 臨托 fall on different days where they can.
  place([...days.filter((d) => d.day_type === 'WORKDAY')].reverse(), s.night_weekday, '平日夜托', night);
  place([...off].reverse(), s.night_holiday, '假日夜托', night);
  // Two meals for a ten-hour day, one for a short one.
  for (const d of days) if (d.day_type === 'HOLIDAY') d.meals = d.stays.filter((x) => x.start < nightStart).reduce((n, x) => n + Math.max(1, Math.round((x.end - x.start) / 300)), 0);
  return { days, regular_days: regular.length, left_out: left };
}
