import { taipeiDate } from '../daily-summary/day-digest';
import { extractSleepIntervals, splitIntervalIntoDays } from '../care/timeline-helpers';

/** The current version of one saved record. */
export interface CareFact { id: string; type: string; at: Date; payload: Record<string, any> }

/** What was recorded on one day, as numbers. Days with nothing recorded are not listed. */
export interface DayFacts {
  date: string;
  milk_ml: number;
  sleep_min: number;
  diapers: number;
  bowels: number;
  /** Hours between 到 and 離開 when both were recorded. */
  hours: number | null;
  /** Checked in and not out again. */
  open: boolean;
}

const milk = (p: Record<string, any>) => {
  const n = p.amount ?? p.amount_ml;
  return typeof n === 'number' && n > 0 && (p.unit || p.amount_unit || 'ml') === 'ml' ? n : 0;
};
const soiled = (f: CareFact) => f.type === 'BOWEL_MOVEMENT' || (f.type === 'DIAPER' && (f.payload.condition === 'SOILED' || f.payload.condition === 'MIXED'));
const CARE = new Set(['FEED', 'MEAL', 'SLEEP_START', 'SLEEP_END', 'DIAPER', 'BOWEL_MOVEMENT', 'HYGIENE', 'ACTIVITY', 'CHECK_IN', 'CHECK_OUT']);

/** Records that happened: plans and "did not" are not facts of the day. */
export const happened = (f: CareFact) => f.payload.temporal_status !== 'PLANNED' && f.payload.temporal_status !== 'NEGATED' && f.type !== 'PLANNED_PICKUP';

export function dayFacts(facts: CareFact[]): DayFacts[] {
  const live = facts.filter((f) => happened(f) && CARE.has(f.type)).sort((a, b) => a.at.getTime() - b.at.getTime());
  const days = new Map<string, DayFacts & { inAt?: number; outAt?: number; lastBowel: number }>();
  const day = (date: string) => {
    let d = days.get(date);
    if (!d) days.set(date, d = { date, milk_ml: 0, sleep_min: 0, diapers: 0, bowels: 0, hours: null, open: false, lastBowel: 0 });
    return d;
  };
  for (const f of live) {
    const d = day(taipeiDate(f.at));
    if (f.type === 'FEED') d.milk_ml += milk(f.payload);
    if (f.type === 'DIAPER') d.diapers += 1;
    // 換尿布有便便 and 大便 within a few minutes are the same one, recorded twice.
    if (soiled(f)) { if (f.at.getTime() - d.lastBowel > 10 * 60_000) d.bowels += 1; d.lastBowel = f.at.getTime(); }
    if (f.type === 'CHECK_IN') { d.inAt ??= f.at.getTime(); d.open = true; }
    if (f.type === 'CHECK_OUT') { d.outAt = f.at.getTime(); d.open = false; }
  }
  const sleeps = extractSleepIntervals(live.map((f) => ({ event: { id: f.id, event_type: f.type }, rev: { payload: f.payload }, occurredAt: f.at })));
  for (const s of sleeps) for (const part of splitIntervalIntoDays(s.start, s.end)) day(part.dateKey).sleep_min += part.minutes;
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date)).map(({ inAt, outAt, lastBowel, ...d }) => ({
    ...d, hours: inAt && outAt && outAt > inAt ? Math.round((outAt - inAt) / 360_000) / 10 : null,
  }));
}
