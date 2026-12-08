/**
 * When the diapers at the caregiver's run out, from the last count and the diaper changes recorded
 * since. Pure: no clock, no database. Only says a date when the records are enough to go on.
 */

const TAIPEI_MS = 8 * 3600_000;
export const taipeiDay = (d: Date) => new Date(d.getTime() + TAIPEI_MS).toISOString().slice(0, 10);
const shift = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);
const isoWeekday = (date: string) => { const w = new Date(`${date}T00:00:00Z`).getUTCDay(); return w === 0 ? 7 : w; };
const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六'];

/** How far back diaper changes are averaged, and how many days with changes that needs. */
export const LOOKBACK_DAYS = 14;
export const MIN_DAYS = 3;
/** A reminder goes out when the diapers last this many care days or fewer. */
export const REMIND_WITHIN_CARE_DAYS = 2;

export interface StockRow { kind: 'COUNT' | 'ADD'; count: number; at: Date }

export interface Forecast {
  /** Pieces left now; null when nobody has counted yet. */
  left: number | null;
  counted_at: string | null;
  /** Average changes on a day the child was at the caregiver's. null = not enough records. */
  per_day: number | null;
  days_with_records: number;
  /** The care day the last piece is likely used; null when it can't be said. */
  runs_out_on: string | null;
  /** 今天 / 明天 / 後天 / 12/10（四） */
  runs_out_label: string | null;
  /** Care days left including today, e.g. 2 = they last today and the next care day. */
  care_days_left: number | null;
}

/** "剩5片" / "還有 20 片" → 5 / 20. Anything not in 片 is not a count of diapers. */
export function piecesIn(text: string | null | undefined): number | null {
  const m = /(\d+)\s*片/.exec(text || '');
  return m ? Number(m[1]) : null;
}

export function dayLabel(date: string, today: string) {
  if (date === today) return '今天';
  if (date === shift(today, 1)) return '明天';
  if (date === shift(today, 2)) return '後天';
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}（${WEEKDAY[new Date(`${date}T00:00:00Z`).getUTCDay()]}）`;
}

export function forecastDiapers(input: {
  stock: StockRow[];
  /** Times of diaper changes (not taken back), any order. */
  changes: Date[];
  now: Date;
  /** Weekdays (1 = Mon … 7 = Sun) the child comes; empty = every day. */
  careWeekdays: number[];
  /** Days off (holidays, typhoon days), YYYY-MM-DD. */
  daysOff: Set<string>;
}): Forecast {
  const today = taipeiDay(input.now);
  const sortedStock = [...input.stock].sort((a, b) => a.at.getTime() - b.at.getTime());
  const lastCountIdx = sortedStock.map((s) => s.kind).lastIndexOf('COUNT');
  const lastCount = lastCountIdx >= 0 ? sortedStock[lastCountIdx] : null;

  // Average per day with records, over the days before today (today is not over yet).
  const from = shift(today, -LOOKBACK_DAYS);
  const perDayCounts = new Map<string, number>();
  for (const c of input.changes) {
    const d = taipeiDay(c);
    if (d >= from && d < today) perDayCounts.set(d, (perDayCounts.get(d) || 0) + 1);
  }
  const days = perDayCounts.size;
  const total = [...perDayCounts.values()].reduce((s, n) => s + n, 0);
  const perDay = days >= MIN_DAYS ? Math.round((total / days) * 10) / 10 : null;

  let left: number | null = null;
  if (lastCount) {
    const added = sortedStock.slice(lastCountIdx + 1).reduce((s, r) => s + (r.kind === 'ADD' ? r.count : 0), 0);
    const used = input.changes.filter((c) => c.getTime() > lastCount.at.getTime()).length;
    left = Math.max(0, lastCount.count + added - used);
  }

  const empty = { left, counted_at: lastCount ? lastCount.at.toISOString() : null, per_day: perDay, days_with_records: days, runs_out_on: null, runs_out_label: null, care_days_left: null };
  if (left === null || perDay === null) return empty;

  if (left === 0) return { ...empty, runs_out_on: today, runs_out_label: '今天', care_days_left: 0 };
  // Today counts as a care day only for what is still to come today.
  const usedToday = input.changes.filter((c) => taipeiDay(c) === today).length;
  const isCareDay = (d: string) => !input.daysOff.has(d) && (!input.careWeekdays.length || input.careWeekdays.includes(isoWeekday(d)));
  let remaining = left;
  let careDays = 0;
  for (let i = 0; i < 60; i++) {
    const d = shift(today, i);
    if (!isCareDay(d)) continue;
    careDays++;
    const need = i === 0 ? Math.max(0, perDay - usedToday) : perDay;
    if (remaining < need) {
      return { ...empty, runs_out_on: d, runs_out_label: dayLabel(d, today), care_days_left: careDays };
    }
    remaining -= need;
  }
  return empty;
}
