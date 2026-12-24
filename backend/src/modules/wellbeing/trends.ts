import { fmtDuration } from '../daily-summary/day-digest';
import { DayFacts } from './day-facts';

/**
 * Compares the last days with the same child's own days before them. Plain statistics: no AI, no
 * other children, no norms, and nothing said about why. Pure, so every rule has a test.
 */
export type TrendMetric = 'MILK' | 'SLEEP' | 'DIAPER' | 'BOWEL';
export interface TrendItem { metric: TrendMetric; title: string; detail: string }
export interface Trends {
  /** LEARNING: not enough days yet to know what is usual for this child. */
  status: 'LEARNING' | 'READY';
  days: number;
  days_needed: number;
  usual: { milk_ml: number | null; sleep_min: number | null; diapers: number | null; bowel_every: number | null };
  items: TrendItem[];
}

/** The baseline is this child's days in the two weeks before the days being looked at. */
export const BASELINE_DAYS = 14;
export const MIN_BASELINE = 5;
const LOW = { MILK: 0.75, SLEEP: 0.6, DIAPER: 0.5 };
/** Fewer usual changes than this and half of it is one diaper: too little to say anything. */
const MIN_DIAPERS = 3;
const MIN_BOWEL_GAP = 3;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const shift = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** `upTo` is the last day that is over. Days are what was recorded, oldest first. */
export function findTrends(all: DayFacts[], upTo: string): Trends {
  const seen = all.filter((d) => d.date <= upTo && !d.open);
  // Half days say nothing about a whole one.
  const lengths = seen.map((d) => d.hours).filter((h): h is number => h !== null);
  const usualHours = lengths.length >= MIN_BASELINE ? median(lengths) : null;
  const days = seen.filter((d) => usualHours === null || d.hours === null || d.hours >= usualHours * 0.6);

  /** The last n days with a value, and the usual value over the two weeks before them. */
  const compare = (value: (d: DayFacts) => number, n: number) => {
    const has = days.filter((d) => value(d) > 0);
    const last = has.slice(-n);
    if (last.length < n || last[0].date < shift(upTo, -6)) return { last, usual: null, count: 0 };
    const from = shift(last[0].date, -BASELINE_DAYS);
    const before = has.filter((d) => d.date >= from && d.date < last[0].date).map(value);
    return { last, usual: before.length >= MIN_BASELINE ? median(before) : null, count: before.length };
  };

  const items: TrendItem[] = [];
  const milk = compare((d) => d.milk_ml, 2);
  if (milk.usual && milk.last.every((d) => d.milk_ml < milk.usual! * LOW.MILK)) {
    items.push({ metric: 'MILK', title: '奶量連兩天比平常少', detail: `${milk.last.map((d) => `${md(d.date)} ${d.milk_ml} ml`).join('、')}，平常一天約 ${Math.round(milk.usual / 10) * 10} ml` });
  }
  const sleep = compare((d) => d.sleep_min, 2);
  if (sleep.usual && sleep.last.every((d) => d.sleep_min < sleep.usual! * LOW.SLEEP)) {
    items.push({ metric: 'SLEEP', title: '睡眠連兩天比平常少', detail: `${sleep.last.map((d) => `${md(d.date)} ${fmtDuration(d.sleep_min)}`).join('、')}，平常一天約 ${fmtDuration(Math.round(sleep.usual / 10) * 10)}` });
  }
  const diaper = compare((d) => d.diapers, 1);
  const lastDay = days[days.length - 1];
  // Only when that very day was the last one here: none recorded at all is more likely not written down.
  if (diaper.usual && diaper.usual >= MIN_DIAPERS && lastDay && diaper.last[0].date === lastDay.date && lastDay.diapers < diaper.usual * LOW.DIAPER) {
    items.push({ metric: 'DIAPER', title: '尿布換得比平常少', detail: `${md(lastDay.date)} 換了 ${lastDay.diapers} 次，平常一天約 ${Math.round(diaper.usual)} 次` });
  }

  // Care days without a bowel movement, against the longest wait between two in the days before.
  const window = days.filter((d) => d.date >= shift(upTo, -(BASELINE_DAYS + 6)));
  const at = window.map((d, i) => (d.bowels > 0 ? i : -1)).filter((i) => i >= 0);
  const gaps = at.slice(1).map((x, i) => x - at[i] - 1);
  const usualGap = at.length >= 3 && window.length >= MIN_BASELINE + 1 ? median(gaps) : null;
  if (usualGap !== null && lastDay && lastDay.date >= shift(upTo, -4)) {
    const without = window.length - 1 - at[at.length - 1];
    if (without >= Math.max(MIN_BOWEL_GAP, usualGap + 2)) {
      items.push({ metric: 'BOWEL', title: `連續 ${without} 個托育日沒有排便紀錄`, detail: `上次記到是 ${md(window[at[at.length - 1]].date)}，也可能是在家裡排便` });
    }
  }

  const known = days.filter((d) => d.date >= shift(upTo, -(BASELINE_DAYS + 6)) && (d.milk_ml || d.sleep_min || d.diapers || d.bowels)).length;
  const needed = MIN_BASELINE + 2;
  return {
    status: known >= needed ? 'READY' : 'LEARNING', days: known, days_needed: needed,
    usual: { milk_ml: milk.usual, sleep_min: sleep.usual, diapers: diaper.usual, bowel_every: usualGap === null ? null : usualGap + 1 },
    items,
  };
}
