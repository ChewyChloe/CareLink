import { RatePlan } from '../billing/rate-plan';
import { DayInput, Stay } from '../billing/month-engine';

/**
 * Turns records into what the month engine needs: stays from 到達 / 離開 times, the type of each
 * day from the calendar, and absences. Pure, so every rule here has a test.
 */

const TAIPEI_MS = 8 * 3600_000; // Taiwan has no daylight saving time
export const localDate = (d: Date) => new Date(d.getTime() + TAIPEI_MS).toISOString().slice(0, 10);
const localMinutes = (d: Date) => {
  const t = new Date(d.getTime() + TAIPEI_MS);
  return t.getUTCHours() * 60 + t.getUTCMinutes();
};
const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const DAY_MS = 864e5;

export const monthDates = (period: string) => {
  const [y, m] = period.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: last }, (_, i) => `${period}-${String(i + 1).padStart(2, '0')}`);
};
export const shiftDate = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
export const isoWeekday = (date: string) => { const w = new Date(`${date}T00:00:00Z`).getUTCDay(); return w === 0 ? 7 : w; };

export interface Point { at: Date; type: 'CHECK_IN' | 'CHECK_OUT' }
/** Longest stay taken as real; anything longer is almost surely a missing 離開. */
const MAX_STAY_MINUTES = 36 * 60;

/**
 * Pairs each 到達 with the next 離開. A stay belongs to the day the child arrived; a pickup the
 * next morning ends past 1440 minutes. Problems are said, not guessed around.
 */
export function pairStays(points: Point[], dates: string[], now: Date): { stays: Map<string, Stay[]>; warnings: string[] } {
  const inMonth = new Set(dates);
  const stays = new Map<string, Stay[]>();
  const warnings: string[] = [];
  const sorted = [...points].sort((a, b) => a.at.getTime() - b.at.getTime());
  let open: Date | null = null;
  for (const p of sorted) {
    if (p.type === 'CHECK_IN') {
      if (open && inMonth.has(localDate(open))) warnings.push(`${md(localDate(open))} 有到達，但沒有記錄離開時間，這次沒有計入帳單`);
      open = p.at;
      continue;
    }
    if (!open) {
      if (inMonth.has(localDate(p.at))) warnings.push(`${md(localDate(p.at))} ${hm(p.at)} 有離開，但前面沒有到達紀錄，這次沒有計入帳單`);
      continue;
    }
    const day = localDate(open);
    const minutes = (p.at.getTime() - open.getTime()) / 60_000;
    if (inMonth.has(day)) {
      if (minutes > MAX_STAY_MINUTES) warnings.push(`${md(day)} 到達到離開超過 36 小時，可能少記錄一次離開，這次沒有計入帳單`);
      else {
        const start = localMinutes(open);
        const list = stays.get(day) || [];
        list.push({ start, end: start + Math.round(minutes) });
        stays.set(day, list);
      }
    }
    open = null;
  }
  // Still at the caregiver's now is not a problem; an old open stay is.
  if (open && inMonth.has(localDate(open)) && now.getTime() - open.getTime() > 20 * 3600_000) {
    warnings.push(`${md(localDate(open))} 有到達，但沒有記錄離開時間，這次沒有計入帳單`);
  }
  return { stays, warnings };
}
const hm = (d: Date) => { const m = localMinutes(d); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

export interface AbsenceRow { date: string; kind: 'SICK' | 'PERSONAL'; receipt: boolean }
/** Only sick days with a hospital receipt count as sick leave for the refund. */
const absenceFor = (a?: AbsenceRow) => (!a ? null : a.kind === 'SICK' && a.receipt ? 'SICK' : 'PERSONAL');

export function buildDays(dates: string[], holidays: Set<string>, stays: Map<string, Stay[]>, absences: Map<string, AbsenceRow>): DayInput[] {
  return dates.map((date) => ({
    date,
    day_type: holidays.has(date) ? 'HOLIDAY' : 'WORKDAY',
    stays: stays.get(date) || [],
    absence: absenceFor(absences.get(date)),
  }));
}

/** Consecutive days of one kind of leave on regular care days just before `firstDate`. */
export function leaveStreakBefore(kind: 'SICK' | 'PERSONAL', plan: RatePlan, firstDate: string, holidays: Set<string>, absences: Map<string, AbsenceRow>, lookBack = 45): number {
  if (plan.monthly.amount === null) return 0;
  let streak = 0;
  for (let i = 1; i <= lookBack; i++) {
    const d = shiftDate(firstDate, -i);
    if (holidays.has(d) || !plan.monthly.weekdays.includes(isoWeekday(d))) continue;
    if (absenceFor(absences.get(d)) === kind) streak++;
    else break;
  }
  return streak;
}
/** Consecutive refundable sick days on regular care days just before `firstDate`. */
export const sickStreakBefore = (plan: RatePlan, firstDate: string, holidays: Set<string>, absences: Map<string, AbsenceRow>, lookBack = 45) =>
  leaveStreakBefore('SICK', plan, firstDate, holidays, absences, lookBack);
