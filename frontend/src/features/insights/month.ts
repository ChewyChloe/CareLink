import type { MonthSummaryData } from '../../lib/calendar-utils';
import { getTodayKey } from '../../lib/calendar-utils';

export const MONTH_RE = /^\d{4}-\d{2}$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const pad2 = (n: number) => String(n).padStart(2, '0');

export function daysInMonth(monthKey: string): number {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** "85" → "1 小時 25 分", "40" → "40 分". */
export function formatMinutes(total: number): string {
  const mins = Math.round(total);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m} 分`;
  return m === 0 ? `${h} 小時` : `${h} 小時 ${m} 分`;
}

/** "2026-12-05" → "12/5" */
export const shortDate = (dateKey: string) => {
  const [, m, d] = dateKey.split('-').map(Number);
  return `${m}/${d}`;
};

export interface MonthTotals {
  records: number;
  feeds: number;
  sleeps: number;
  days: number;
}

/** Month totals computed only from the calendar day map the API returned. */
export function monthTotals(data: MonthSummaryData, monthKey: string): MonthTotals {
  const t: MonthTotals = { records: 0, feeds: 0, sleeps: 0, days: 0 };
  for (const [key, d] of Object.entries(data)) {
    if (!key.startsWith(monthKey)) continue;
    const count = d.confirmed_count || 0;
    t.records += count;
    t.feeds += d.breakdown?.feed || 0;
    t.sleeps += d.breakdown?.sleep || 0;
    if (count > 0) t.days += 1;
  }
  return t;
}

/* ---------------- Synthetic preview data (?preview=true / ?demo=true) ---------------- */

export interface PreviewDay {
  dateKey: string;
  feeds: number;
  sleeps: number;
  other: number;
  milkMl: number;
  sleepMinutes: number;
}

/**
 * Deterministic synthetic weekdays for the viewed month, up to today. Both pages draw from
 * this so the preview calendar and preview report agree. Never shown outside preview mode.
 */
export function previewDays(monthKey: string, seed = 0): PreviewDay[] {
  const today = getTodayKey();
  const out: PreviewDay[] = [];
  const [y, m] = monthKey.split('-').map(Number);
  for (let d = 1; d <= daysInMonth(monthKey); d++) {
    const dateKey = `${monthKey}-${pad2(d)}`;
    if (dateKey > today) break;
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const k = d + seed;
    const feeds = 2 + (k % 2);
    const sleeps = 1 + (k % 3 === 0 ? 1 : 0);
    out.push({
      dateKey,
      feeds,
      sleeps,
      other: 1 + (k % 4),
      milkMl: feeds * (130 + ((k * 7) % 5) * 10),
      sleepMinutes: 60 + ((k * 13) % 7) * 10,
    });
  }
  return out;
}

export function previewMonthSummary(monthKey: string, seed = 0): MonthSummaryData {
  const map: MonthSummaryData = {};
  for (const p of previewDays(monthKey, seed)) {
    map[p.dateKey] = {
      confirmed_count: p.feeds + p.sleeps + p.other,
      has_planned_pickup: true,
      pending_handoff_count: 0,
      breakdown: { feed: p.feeds, sleep: p.sleeps, other: p.other },
    };
  }
  return map;
}
