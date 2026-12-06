import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { taipeiDate } from '../daily-summary/day-digest';
import { CALENDAR_DATASET_URL, CLOSURE_PAGE_URL, decodeCsv, parseClosurePage, parseOfficeCalendar, pickCalendarFiles } from './taiwan-calendar';

const DAY_MS = 864e5;
/** The office calendar changes a few times a year: read it once a day. */
const CALENDAR_EVERY_MS = DAY_MS;
/** Closures are announced 19:00–22:00 the evening before, or by 04:30 the same day. */
const CLOSURES_EVERY_MS = 10 * 60_000;
const TIMEOUT_MS = 20_000;

export type Fetcher = (url: string) => Promise<{ ok: boolean; status: number; bytes: Uint8Array }>;

const defaultFetch: Fetcher = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'User-Agent': 'CareLink calendar sync' } });
  return { ok: res.ok, status: res.status, bytes: new Uint8Array(await res.arrayBuffer()) };
};

/**
 * Keeps calendar_days and disaster_closures up to date from the government sources.
 * Turned off with HOLIDAY_SYNC=off (and in tests); a failed read keeps what was stored.
 */
@Injectable()
export class CalendarSyncWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CalendarSyncWorker.name);
  private timers: NodeJS.Timeout[] = [];
  fetcher: Fetcher = defaultFetch;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.HOLIDAY_SYNC === 'off') return;
    const run = (what: string, fn: () => Promise<unknown>) => fn().catch((e) => this.logger.warn(`${what}: ${e.message}`));
    setTimeout(() => { run('calendar', () => this.syncCalendar()); run('closures', () => this.syncClosures()); }, 5_000).unref?.();
    this.timers.push(setInterval(() => run('calendar', () => this.syncCalendar()), CALENDAR_EVERY_MS));
    this.timers.push(setInterval(() => run('closures', () => this.syncClosures()), CLOSURES_EVERY_MS));
    this.timers.forEach((t) => t.unref?.());
  }

  onModuleDestroy() { this.timers.forEach(clearInterval); }

  /** This year and next. Returns the number of dates written. */
  async syncCalendar(now = new Date()): Promise<number> {
    const list = await this.fetcher(CALENDAR_DATASET_URL);
    if (!list.ok) throw new Error(`dataset list ${list.status}`);
    const dataset = JSON.parse(new TextDecoder().decode(list.bytes));
    const year = Number(taipeiDate(now).slice(0, 4));
    const files = pickCalendarFiles(dataset?.result?.distribution || [], [year, year + 1]);
    let written = 0;
    for (const f of files) {
      const res = await this.fetcher(f.url);
      if (!res.ok) { this.logger.warn(`${f.label}: ${res.status}`); continue; }
      const days = parseOfficeCalendar(decodeCsv(res.bytes));
      // A whole year or nothing: a cut-off download must not wipe holidays.
      if (days.length < 365 || days.some((d) => !d.date.startsWith(String(f.year)))) { this.logger.warn(`${f.label}: ${days.length} rows, skipped`); continue; }
      await this.prisma.$transaction(days.map((d) => this.prisma.calendarDay.upsert({
        where: { date: new Date(`${d.date}T00:00:00Z`) },
        create: { date: new Date(`${d.date}T00:00:00Z`), is_holiday: d.isHoliday, name: d.name, source: f.label },
        update: { is_holiday: d.isHoliday, name: d.name, source: f.label },
      })));
      written += days.length;
    }
    this.logger.log(`office calendar: ${written} dates from ${files.map((f) => f.label).join('、') || 'no file'}`);
    return written;
  }

  /** Today's and tomorrow's closures, replacing what was stored for those two dates. */
  async syncClosures(now = new Date()): Promise<number> {
    const res = await this.fetcher(CLOSURE_PAGE_URL);
    if (!res.ok) throw new Error(`closure page ${res.status}`);
    const html = new TextDecoder('utf-8').decode(res.bytes);
    // Only trust a page that is the closure table.
    if (!/縣市名稱/.test(html) || !/停止上班/.test(html)) throw new Error('closure page not recognised');
    const today = taipeiDate(now);
    const tomorrow = taipeiDate(new Date(now.getTime() + DAY_MS));
    const closures = parseClosurePage(html, today).filter((c) => c.date === today || c.date === tomorrow);
    const dates = [today, tomorrow].map((d) => new Date(`${d}T00:00:00Z`));
    await this.prisma.$transaction([
      this.prisma.disasterClosure.deleteMany({ where: { date: { in: dates } } }),
      ...(closures.length ? [this.prisma.disasterClosure.createMany({
        data: closures.map((c) => ({ city: c.city, date: new Date(`${c.date}T00:00:00Z`), scope: c.scope, text: c.text, fetched_at: now })),
      })] : []),
    ]);
    if (closures.length) this.logger.log(`closures: ${closures.map((c) => `${c.city} ${c.date} ${c.scope}`).join('；')}`);
    return closures.length;
  }
}
