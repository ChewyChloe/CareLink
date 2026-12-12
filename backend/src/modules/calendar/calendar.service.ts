import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CITIES, normalizeCity } from './taiwan-calendar';

export type HolidaySource = 'OVERRIDE' | 'CLOSURE' | 'CALENDAR' | 'WEEKEND';
export interface DayInfo {
  date: string;
  holiday: boolean;
  /** Why: the caregiver's own call, a typhoon closure in their city, the office calendar, or the weekend (no calendar yet). */
  source: HolidaySource;
  /** 開國紀念日, 補假, the closure announcement, the caregiver's note… */
  name: string | null;
  /** A half-day or some-districts closure in the caregiver's city: shown, but the day is not off by itself. */
  partialClosure?: string | null;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const dateOf = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (date: string, n: number) => dateOf(new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5));
const taipeiToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(now);
/** Jobs of this kind are sent by CareReminderWorker (jobs/care-reminder.worker.ts). */
const CARE_REMINDER_KIND = 'CARE_REMINDER';
/** Parents hear about a changed day this long after the last change, so a quick change of mind sends one. */
export const DAY_OFF_SETTLE_MS = 2 * 60_000;
/** Changes further ahead than this are left to the calendar page. */
export const DAY_OFF_NOTICE_DAYS = 60;

/**
 * Whether a date is a day off for a caregiver, in this order:
 * the caregiver's own setting, a whole-day typhoon closure in their city, the government office
 * calendar, and the weekend when the calendar has no row for the date.
 */
@Injectable()
export class CalendarService {
  constructor(private readonly prisma: PrismaService) {}

  async days(caregiverId: string | null, from: string, to: string): Promise<DayInfo[]> {
    if (!ISO.test(from) || !ISO.test(to) || to < from) throw new BadRequestException('日期格式不對');
    if (Date.parse(to) - Date.parse(from) > 400 * 864e5) throw new BadRequestException('一次最多查一年');
    const range = { gte: asDate(from), lte: asDate(to) };
    const caregiver = caregiverId ? await this.prisma.user.findUnique({ where: { id: caregiverId }, select: { city: true } }) : null;
    const [calendar, overrides, closures] = await Promise.all([
      this.prisma.calendarDay.findMany({ where: { date: range } }),
      this.prisma.holidayOverride.findMany({ where: { caregiver_user_id: caregiverId || '00000000-0000-0000-0000-000000000000', date: range } }),
      this.prisma.disasterClosure.findMany({ where: { city: caregiver?.city || '-', date: range } }),
    ]);
    const cal = new Map(calendar.map((c) => [dateOf(c.date), c] as const));
    const own = new Map(overrides.map((o) => [dateOf(o.date), o] as const));
    const shut = new Map(closures.map((c) => [dateOf(c.date), c] as const));
    const out: DayInfo[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const closure = shut.get(d);
      const partialClosure = closure?.scope === 'PARTIAL' ? closure.text : null;
      const o = own.get(d);
      const c = cal.get(d);
      let info: DayInfo;
      if (o) info = { date: d, holiday: o.is_holiday, source: 'OVERRIDE', name: o.note || null };
      else if (closure?.scope === 'FULL') info = { date: d, holiday: true, source: 'CLOSURE', name: closure.text };
      else if (c) info = { date: d, holiday: c.is_holiday, source: 'CALENDAR', name: c.name };
      else info = { date: d, holiday: [0, 6].includes(asDate(d).getUTCDay()), source: 'WEEKEND', name: null };
      out.push(partialClosure ? { ...info, partialClosure } : info);
    }
    return out;
  }

  async isHoliday(caregiverId: string | null, date: string): Promise<boolean> {
    return (await this.days(caregiverId, date, date))[0].holiday;
  }

  /** The caregiver looking after a child now (the first, if there were ever several). */
  /** Only people caring for the child (either side) may see that child's caregiver's days off. */
  async assertCanSee(userId: string, childId: string) {
    const now = new Date();
    const n = await this.prisma.accessGrant.count({
      where: { user_id: userId, child_id: childId, revoked_at: null, starts_at: { lte: now }, OR: [{ ends_at: null }, { ends_at: { gt: now } }] },
    });
    if (!n) throw new ForbiddenException('沒有這個孩子的照護權限');
  }

  async caregiverOf(childId: string): Promise<string | null> {
    const now = new Date();
    const g = await this.prisma.accessGrant.findFirst({
      where: { child_id: childId, role: 'CAREGIVER', revoked_at: null, starts_at: { lte: now }, OR: [{ ends_at: null }, { ends_at: { gt: now } }] },
      orderBy: { created_at: 'asc' }, select: { user_id: true },
    });
    return g?.user_id || null;
  }

  /** The caregiver and, when they have one, their partner caregiver. */
  private async team(userId: string): Promise<string[]> {
    const p = await this.prisma.caregiverPartnership.findFirst({ where: { status: 'ACTIVE', OR: [{ inviter_id: userId }, { partner_id: userId }] } });
    const other = p ? (p.inviter_id === userId ? p.partner_id : p.inviter_id) : null;
    return other ? [userId, other] : [userId];
  }

  private async assertCaregiver(userId: string) {
    const n = await this.prisma.accessGrant.count({ where: { user_id: userId, role: 'CAREGIVER', revoked_at: null } });
    if (!n) throw new ForbiddenException('只有保母可以設定假日');
  }

  async settings(userId: string) {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { city: true } });
    const latest = await this.prisma.calendarDay.findFirst({ orderBy: { date: 'desc' }, select: { date: true } });
    return { city: u?.city || null, cities: CITIES, calendarUntil: latest ? dateOf(latest.date) : null };
  }

  async setCity(userId: string, city: string) {
    await this.assertCaregiver(userId);
    const c = normalizeCity(city);
    if (!c) throw new BadRequestException('請選擇縣市');
    // Partner caregivers work in the same place: they share the city and days off.
    await this.prisma.user.updateMany({ where: { id: { in: await this.team(userId) } }, data: { city: c } });
    return this.settings(userId);
  }

  /** isHoliday null removes the caregiver's own setting for that date. */
  async setOverride(userId: string, date: string, isHoliday: boolean | null, note?: string) {
    await this.assertCaregiver(userId);
    if (!ISO.test(date) || Number.isNaN(Date.parse(date))) throw new BadRequestException('日期格式不對');
    for (const who of await this.team(userId)) {
      const key = { caregiver_user_id_date: { caregiver_user_id: who, date: asDate(date) } };
      if (isHoliday === null) await this.prisma.holidayOverride.deleteMany({ where: { caregiver_user_id: who, date: asDate(date) } });
      else await this.prisma.holidayOverride.upsert({
        where: key,
        create: { caregiver_user_id: who, date: asDate(date), is_holiday: isHoliday, note: note?.trim().slice(0, 40) || null },
        update: { is_holiday: isHoliday, note: note?.trim().slice(0, 40) || null },
      });
    }
    // The parents are told, once the caregiver has settled on it.
    const today = taipeiToday();
    if (date >= today && date <= addDays(today, DAY_OFF_NOTICE_DAYS)) {
      const now = Date.now();
      // Each caregiver's job tells the parents of their own children; a partner's children too.
      for (const who of await this.team(userId)) await this.prisma.job.create({ data: {
        kind: CARE_REMINDER_KIND, dedupe_key: `DAY_OFF:${who}:${date}:${now}`, status: 'READY', attempts: 0, next_run_at: new Date(now + DAY_OFF_SETTLE_MS),
        payload_refs: { type: 'DAY_OFF', caregiverId: who, date, state: isHoliday },
      } });
    }
    return (await this.days(userId, date, date))[0];
  }
}
