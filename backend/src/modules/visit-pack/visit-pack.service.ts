import { BadRequestException, ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common';
import sharp = require('sharp');
import { PrismaService } from '../../prisma/prisma.service';
import { monthDates, pairStays, Point } from '../bills/bill-input';
import { CalendarService } from '../calendar/calendar.service';
import { taipeiDate, taipeiTime } from '../daily-summary/day-digest';
import { PHOTO_STORAGE, PhotoStorage } from '../photos/photo-storage';
import { dayFacts, happened } from '../wellbeing/day-facts';
import { WellbeingService } from '../wellbeing/wellbeing.service';
import { LedgerCheck, LedgerService } from './ledger.service';

const PERIOD = /^20\d{2}-(0[1-9]|1[0-2])$/;
const FEVER = 37.5;
const WEEK = ['', '一', '二', '三', '四', '五', '六', '日'];

export interface PackDay {
  date: string;
  holiday: boolean;
  stays: Array<{ start: number; end: number }>;
  absence: 'SICK' | 'PERSONAL' | null;
  milk_ml: number; meals: number; sleep_min: number; diapers: number; bowels: number;
}
export interface PackChild {
  id: string;
  name: string;
  birth_date: string | null;
  /** Day of the first 到達 on record. */
  first_day: string | null;
  /** e.g. 日托 週一到週五 08:00–18:00, from the rate plan the two sides agreed. */
  schedule: string | null;
  days: PackDay[];
  health: Array<{ at: string; text: string }>;
  development: { window: string; items: Array<{ text: string; caregiver: string | null; parent: string | null }> } | null;
  contract_photos: string[];
  ledger: LedgerCheck;
}
export interface VisitPack { period: string; made_at: Date; partner: boolean; children: PackChild[] }

const weekdaysText = (days: number[]) => {
  const d = [...days].sort();
  return d.length > 2 && d.every((x, i) => !i || x === d[i - 1] + 1) ? `週${WEEK[d[0]]}到週${WEEK[d[d.length - 1]]}` : `週${d.map((x) => WEEK[x]).join('、')}`;
};

/** Gathers one month of every child a caregiver looks after, for a home visit by the 居托中心. */
@Injectable()
export class VisitPackService {
  private readonly logger = new Logger(VisitPackService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly wellbeing: WellbeingService,
    private readonly calendar: CalendarService,
    private readonly ledger: LedgerService,
    @Inject(PHOTO_STORAGE) private readonly storage: PhotoStorage,
  ) {}

  private async childrenOf(userId: string, period: string) {
    if (!PERIOD.test(period)) throw new BadRequestException('月份格式要是 YYYY-MM');
    const now = new Date();
    const from = new Date(`${period}-01T00:00:00+08:00`);
    if (from > now) throw new BadRequestException('這個月還沒到');
    const last = monthDates(period).pop()!;
    const to = new Date(new Date(`${last}T00:00:00+08:00`).getTime() + 864e5);
    const grants = await this.prisma.accessGrant.findMany({
      where: { user_id: userId, role: 'CAREGIVER', revoked_at: null, starts_at: { lte: now }, OR: [{ ends_at: null }, { ends_at: { gt: now } }] },
      select: { child_id: true },
    });
    if (!grants.length) throw new ForbiddenException('訪視資料由保母匯出');
    const kids = await this.prisma.child.findMany({
      where: { id: { in: grants.map((g) => g.child_id) }, OR: [{ archived_at: null }, { archived_at: { gte: from } }] },
      select: { id: true, display_alias: true, birth_date: true, rate_plan: { select: { plan: true } }, contract_photos: { orderBy: { created_at: 'asc' }, select: { object_key: true } } },
      orderBy: { created_at: 'asc' },
    });
    return { kids, from, to };
  }

  /** What the pack will hold, shown before it is made. */
  async summary(userId: string, period: string) {
    const { kids, from, to } = await this.childrenOf(userId, period);
    const children = await Promise.all(kids.map(async (k) => {
      const facts = await this.wellbeing.facts(k.id, { from, to });
      return {
        id: k.id, name: k.display_alias, has_birth_date: Boolean(k.birth_date), contract_photos: k.contract_photos.length,
        records: facts.length, days: new Set(facts.filter((f) => f.type === 'CHECK_IN').map((f) => taipeiDate(f.at))).size,
      };
    }));
    return { period, children };
  }

  async build(userId: string, period: string, now = new Date()): Promise<VisitPack> {
    const { kids, from, to } = await this.childrenOf(userId, period);
    // Who took a month of a child's records out, and when, is on record too.
    await this.prisma.auditLog.createMany({
      data: kids.map((k) => ({ actor_user_id: userId, action: 'VISIT_PACK_EXPORT', resource_type: 'children', resource_id: k.id, metadata_minimal: { child_id: k.id, period } })),
    });
    const dates = monthDates(period);
    const partner = await this.prisma.caregiverPartnership.count({ where: { status: 'ACTIVE', OR: [{ inviter_id: userId }, { partner_id: userId }] } });
    const calendar = new Map((await this.calendar.days(userId, dates[0], dates[dates.length - 1])).map((d) => [d.date, d.holiday]));
    const children: PackChild[] = [];
    // One child at a time: the server has little memory.
    for (const k of kids) {
      // A day either side, for sleep and stays across midnight.
      const facts = await this.wellbeing.facts(k.id, { from: new Date(from.getTime() - 864e5), to: new Date(to.getTime() + 1.5 * 864e5) });
      const inMonth = facts.filter((f) => f.at >= from && f.at < to);
      const nums = new Map(dayFacts(facts).map((d) => [d.date, d]));
      const points = facts.filter((f) => f.type === 'CHECK_IN' || f.type === 'CHECK_OUT').map((f): Point => ({ at: f.at, type: f.type as Point['type'] }));
      const { stays } = pairStays(points, dates, now);
      const absences = new Map((await this.prisma.childAbsence.findMany({ where: { child_id: k.id, date: { gte: new Date(dates[0]), lte: new Date(dates[dates.length - 1]) } } }))
        .map((a) => [a.date.toISOString().slice(0, 10), a.kind as 'SICK' | 'PERSONAL']));
      const first = await this.wellbeing.facts(k.id, { types: ['CHECK_IN'], to });
      const monthly = (k.rate_plan?.plan as any)?.monthly;
      const dev = await this.wellbeing.development(userId, k.id, now);
      children.push({
        id: k.id, name: k.display_alias,
        birth_date: k.birth_date?.toISOString().slice(0, 10) || null,
        first_day: first.length ? taipeiDate(first[0].at) : null,
        schedule: monthly?.amount != null && Array.isArray(monthly.weekdays) && monthly.weekdays.length ? `日托，${weekdaysText(monthly.weekdays)} ${monthly.start} 到 ${monthly.end}` : null,
        days: dates.map((date) => {
          const n = nums.get(date);
          return {
            date, holiday: calendar.get(date) || false, stays: stays.get(date) || [], absence: absences.get(date) || null,
            milk_ml: n?.milk_ml || 0, sleep_min: n?.sleep_min || 0, diapers: n?.diapers || 0, bowels: n?.bowels || 0,
            meals: inMonth.filter((f) => f.type === 'MEAL' && happened(f) && taipeiDate(f.at) === date).length,
          };
        }),
        health: inMonth.filter((f) => happened(f) && (['MEDICATION', 'HEALTH', 'GROWTH_MEASUREMENT'].includes(f.type) || (f.type === 'TEMPERATURE' && Number(f.payload.value_celsius) >= FEVER)))
          .map((f) => ({ at: `${taipeiDate(f.at)} ${taipeiTime(f.at)}`, text: healthText(f.type, f.payload) })),
        development: dev.stage && dev.stage.questions.some((q: any) => q.caregiver || q.parent)
          ? { window: dev.stage.window, items: dev.stage.questions.map((q: any) => ({ text: q.text, caregiver: q.caregiver, parent: q.parent })) } : null,
        contract_photos: k.contract_photos.map((p) => p.object_key),
        ledger: await this.ledger.check(k.id, now),
      });
    }
    return { period, made_at: now, partner: partner > 0, children };
  }

  /** One contract page as a small JPEG; null when the file is not there. */
  async photo(key: string): Promise<Buffer | null> {
    try {
      const raw = await this.storage.get(key);
      return raw ? await sharp(raw).rotate().resize({ width: 1100, height: 1500, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 72 }).toBuffer() : null;
    } catch (e: any) {
      this.logger.warn(`visit pack: a contract photo could not be read (${e.message})`);
      return null;
    }
  }
}

const CONDITION: Record<string, string> = { COLD: '感冒', FEVER: '發燒', SICK: '生病', INJURY: '受傷', OTHER: '身體狀況' };
export function healthText(type: string, p: Record<string, any>): string {
  const join = (...x: any[]) => x.filter(Boolean).join('，');
  if (type === 'MEDICATION') return `用藥：${join(p.medication_name, p.dosage_text, p.note)}`;
  if (type === 'TEMPERATURE') return `體溫 ${p.value_celsius}°C`;
  if (type === 'HEALTH') return join(CONDITION[p.condition] || '身體狀況', p.description, p.note);
  return join(p.height_cm && `身高 ${p.height_cm} cm`, p.weight_kg && `體重 ${p.weight_kg} kg`, p.head_circumference_cm && `頭圍 ${p.head_circumference_cm} cm`);
}
