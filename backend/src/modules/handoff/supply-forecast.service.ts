import { BadRequestException, ForbiddenException, Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CalendarService } from '../calendar/calendar.service';
import { SupplyReminderService } from './supply-reminder.service';
import { forecastDiapers, Forecast, LOOKBACK_DAYS, REMIND_WITHIN_CARE_DAYS, StockRow, taipeiDay } from './supply-forecast';

const ITEM = '尿布';
/** The forecast reminder goes out once a day, after this Taipei hour, so the parent can buy on the way home. */
export const FORECAST_FROM_HOUR = 15;
export const DIAPER_FORECAST_KIND = 'DIAPER_FORECAST';
/** Reminders go out by themselves; DIAPER_FORECAST=off stops them. */
export const forecastOn = (env = process.env) => env.DIAPER_FORECAST !== 'off';

const shift = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);
const taipeiHour = (d: Date) => new Date(d.getTime() + 8 * 3600_000).getUTCHours();

/**
 * Diapers at the caregiver's: the count someone gave, minus the changes recorded since, plus what
 * the parents brought. When they will not last past the next care day, a 交班 reminder is added
 * for the parents, the same kind the caregiver makes by hand.
 */
@Injectable()
export class SupplyForecastService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SupplyForecastService.name);
  private timer: NodeJS.Timeout | null = null;
  private busy = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly calendar: CalendarService,
    @Optional() private readonly reminders?: SupplyReminderService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || !forecastOn()) return;
    this.timer = setInterval(async () => {
      if (this.busy) return;
      this.busy = true;
      try { await this.scan(); } catch (e: any) { this.logger.error(`diaper forecast: ${e.message}`); } finally { this.busy = false; }
    }, 10 * 60_000);
    this.timer.unref?.();
  }

  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  private async grantOf(userId: string, childId: string) {
    const now = new Date();
    const g = await this.prisma.accessGrant.findFirst({
      where: { user_id: userId, child_id: childId, revoked_at: null, starts_at: { lte: now }, OR: [{ ends_at: null }, { ends_at: { gt: now } }] },
    });
    if (!g) throw new ForbiddenException('你沒有這個孩子的照護權限');
    return g;
  }

  async forChild(childId: string, now = new Date()): Promise<Forecast> {
    const today = taipeiDay(now);
    const stock = await this.prisma.supplyStock.findMany({ where: { child_id: childId, item_name: ITEM, recorded_at: { lte: now } }, orderBy: { recorded_at: 'asc' } });
    const lastCount = [...stock].reverse().find((s) => s.kind === 'COUNT');
    const since = new Date(Math.min(Date.parse(`${shift(today, -LOOKBACK_DAYS)}T00:00:00+08:00`), lastCount ? lastCount.recorded_at.getTime() : Infinity));
    const events = await this.prisma.careEvent.findMany({
      where: { child_id: childId, event_type: 'DIAPER', current_revision_id: { not: null } },
      select: { current_revision_id: true },
    });
    const revisions = events.length ? await this.prisma.careEventRevision.findMany({
      where: { id: { in: events.map((e) => e.current_revision_id!) }, action: { not: 'VOID' }, occurred_at: { gte: since, lte: now } },
      select: { occurred_at: true },
    }) : [];
    const plan = await this.prisma.childRatePlan.findUnique({ where: { child_id: childId } });
    const monthly = (plan?.plan as any)?.monthly;
    const careWeekdays: number[] = monthly && monthly.amount !== null && Array.isArray(monthly.weekdays) ? monthly.weekdays : [];
    const caregiver = await this.calendar.caregiverOf(childId);
    const days = await this.calendar.days(caregiver, today, shift(today, 60));
    return forecastDiapers({
      stock: stock.map((s): StockRow => ({ kind: s.kind as StockRow['kind'], count: s.count, at: s.recorded_at })),
      changes: revisions.map((r) => r.occurred_at),
      now,
      careWeekdays,
      daysOff: new Set(days.filter((d) => d.holiday).map((d) => d.date)),
    });
  }

  async forecast(userId: string, childId: string) {
    await this.grantOf(userId, childId);
    return this.forChild(childId);
  }

  /** Someone counted the diapers at the caregiver's. */
  async setCount(userId: string, childId: string, count: number) {
    await this.grantOf(userId, childId);
    if (!Number.isInteger(count) || count < 0 || count > 1000) throw new BadRequestException('片數要是 0 到 1000 的整數');
    await this.prisma.supplyStock.create({ data: { child_id: childId, item_name: ITEM, kind: 'COUNT', count, recorded_at: new Date(), recorded_by: userId, source: 'APP' } });
    return this.forChild(childId);
  }

  /** Adds the reminders that are due; each child at most once a day. Returns the children reminded. */
  async scan(now = new Date()): Promise<string[]> {
    if (taipeiHour(now) < FORECAST_FROM_HOUR || !this.reminders) return [];
    const today = taipeiDay(now);
    const counted = await this.prisma.supplyStock.findMany({ where: { item_name: ITEM, kind: 'COUNT' }, distinct: ['child_id'], select: { child_id: true } });
    const reminded: string[] = [];
    for (const { child_id: childId } of counted) {
      try {
        if (await this.remindIfLow(childId, today, now)) reminded.push(childId);
      } catch (e: any) {
        this.logger.warn(`diaper forecast for ${childId.slice(0, 8)}: ${e.message}`);
      }
    }
    return reminded;
  }

  private async remindIfLow(childId: string, today: string, now: Date) {
    const f = await this.forChild(childId, now);
    if (f.care_days_left === null || f.care_days_left > REMIND_WITHIN_CARE_DAYS || !f.runs_out_on) return false;

    // Already asked and not yet brought, or brought since the count but in a size we can't count.
    const open = await this.prisma.supplyTask.findFirst({
      where: { item_name: ITEM, relationship: { child_id: childId }, OR: [{ status: { in: ['PENDING', 'PACKED'] } }, { status: 'RECEIVED', received_at: { gt: f.counted_at ? new Date(f.counted_at) : new Date(0) } }] },
    });
    if (open) return false;

    // Once a day per child, whatever happens below.
    const mark = await this.prisma.job.createMany({
      data: [{ kind: DIAPER_FORECAST_KIND, dedupe_key: `diaper:${childId}:${today}`, payload_refs: { childId, runsOutOn: f.runs_out_on }, status: 'SUCCEEDED', attempts: 1 }],
      skipDuplicates: true,
    });
    if (mark.count !== 1) return false;

    const caregiverId = await this.calendar.caregiverOf(childId);
    if (!caregiverId) return false;
    const lastSize = await this.prisma.supplyTask.findFirst({
      where: { item_name: ITEM, relationship: { child_id: childId }, size: { not: null } }, orderBy: { created_at: 'desc' }, select: { size: true },
    });
    await this.reminders!.createReminder(caregiverId, childId, {
      item_name: ITEM,
      size: lastSize?.size || undefined,
      remaining_quantity: `剩約 ${f.left} 片，${f.runs_out_label}大概會用完`,
      due_at: new Date(`${f.runs_out_on}T08:00:00+08:00`).toISOString(),
      notify_at: now,
      auto: true,
    });
    return true;
  }
}
