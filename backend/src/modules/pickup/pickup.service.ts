import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { TimelineService } from '../care/timeline.service';
import { BillsService } from '../bills/bills.service';
import { CalendarService } from '../calendar/calendar.service';
import { RatePlan } from '../billing/rate-plan';
import { taipeiDate, taipeiTime } from '../daily-summary/day-digest';
import { retryKey } from '../notifications/notice-delivery';
import { ASK_AGAIN_MIN, MAX_ASKS, overtimeMinutes } from './pickup-check';

export const PICKUP_CHECK_KIND = 'CARE_REMINDER';
/** A pickup time this long gone is not asked about any more. */
export const ASK_WINDOW_MIN = 60;

export interface PlannedPickup { eventId: string; childId: string; child: string; at: Date; date: string; time: string; overtime: number; scheduleEnd: string }

/**
 * 延托 from what the parents said: "今天 7 點半才到" becomes a planned pickup; at that time the
 * caregiver is asked whether the child has gone, and the answer is the 離開 record the bill uses.
 */
@Injectable()
export class PickupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly timeline: TimelineService,
    private readonly bills: BillsService,
    private readonly calendar: CalendarService,
  ) {}

  /** A planned pickup as it stands now, with how late it is against the child's regular day. */
  async planned(eventId: string): Promise<PlannedPickup | null> {
    const ev = await this.prisma.careEvent.findUnique({ where: { id: eventId }, include: { child: { select: { display_alias: true } } } });
    if (!ev || ev.event_type !== 'PLANNED_PICKUP' || !ev.current_revision_id) return null;
    const rev = await this.prisma.careEventRevision.findUnique({ where: { id: ev.current_revision_id } });
    if (!rev || rev.action === 'VOID') return null;
    const date = taipeiDate(rev.occurred_at);
    const time = taipeiTime(rev.occurred_at);
    const planRow = await this.prisma.childRatePlan.findUnique({ where: { child_id: ev.child_id } });
    const plan = (planRow?.plan as unknown as RatePlan) || null;
    const holiday = await this.calendar.isHoliday(await this.calendar.caregiverOf(ev.child_id), date);
    return {
      eventId, childId: ev.child_id, child: ev.child?.display_alias || '寶寶', at: rev.occurred_at, date, time,
      overtime: overtimeMinutes(plan, date, holiday, time), scheduleEnd: plan?.monthly.end || '',
    };
  }

  /** Planned pickups whose time came in the last hour and that would be 延托. */
  async dueNow(now = new Date()): Promise<PlannedPickup[]> {
    const from = new Date(now.getTime() - ASK_WINDOW_MIN * 60_000);
    const revisions = await this.prisma.careEventRevision.findMany({
      where: { occurred_at: { gte: from, lte: now }, action: { not: 'VOID' }, care_event: { event_type: 'PLANNED_PICKUP' } },
      select: { id: true, care_event_id: true, care_event: { select: { current_revision_id: true } } },
    });
    const out: PlannedPickup[] = [];
    for (const r of revisions) {
      if (r.care_event.current_revision_id !== r.id) continue;
      const p = await this.planned(r.care_event_id);
      if (p && p.overtime > 0 && !(await this.checkedOutSince(p.childId, new Date(p.at.getTime() - 2 * 3600_000)))) out.push(p);
    }
    return out;
  }

  /** A 離開 record (not taken back) at or after `from`. */
  async checkedOutSince(childId: string, from: Date) {
    const events = await this.prisma.careEvent.findMany({
      where: { child_id: childId, event_type: 'CHECK_OUT', current_revision_id: { not: null } },
      select: { current_revision_id: true },
    });
    if (!events.length) return null;
    return this.prisma.careEventRevision.findFirst({
      where: { id: { in: events.map((e) => e.current_revision_id!) }, action: { not: 'VOID' }, occurred_at: { gte: from } },
      orderBy: { occurred_at: 'asc' },
    });
  }

  private async assertCaregiver(userId: string, childId: string) {
    const now = new Date();
    const g = await this.prisma.accessGrant.findFirst({
      where: { user_id: userId, child_id: childId, role: 'CAREGIVER', revoked_at: null, starts_at: { lte: now }, OR: [{ ends_at: null }, { ends_at: { gt: now } }] },
    });
    if (!g) throw new ForbiddenException('只有保母可以回覆接送');
  }

  /**
   * 已接走: records the 離開 at the time the parent gave (once, however often it is tapped), and
   * says what that did to the bill.
   */
  async pickedUp(userId: string, eventId: string) {
    const p = await this.planned(eventId);
    if (!p) throw new NotFoundException('找不到這筆接送，可能已經修改過了');
    await this.assertCaregiver(userId, p.childId);
    const earlier = await this.checkedOutSince(p.childId, new Date(p.at.getTime() - 2 * 3600_000));
    const at = earlier?.occurred_at || p.at;
    if (!earlier) {
      await this.timeline.createManualEvent(p.childId, userId, {
        event_type: 'CHECK_OUT', occurred_at: p.at.toISOString(), payload: {}, client_ref: retryKey(`pickup:${eventId}`),
      } as any);
    }
    const period = p.date.slice(0, 7);
    const month = await this.bills.month(userId, p.childId, period);
    const line = month.bill?.lines.find((l) => l.type === 'OVERTIME' && l.date === p.date) || null;
    const time = taipeiTime(at);
    return {
      ...p,
      time,
      // The line exists only on a regular care day, so no holiday check here.
      overtime: line ? overtimeMinutes(await this.plan(p.childId), p.date, false, time) : null,
      cash: line ? { childId: p.childId, period, key: line.key } : null,
    };
  }

  private async plan(childId: string) {
    const row = await this.prisma.childRatePlan.findUnique({ where: { child_id: childId } });
    return (row?.plan as unknown as RatePlan) || null;
  }

  /** 已收現金: the 延托 line is shown on the bill as paid, not due again. */
  async paidInCash(userId: string, childId: string, period: string, key: string) {
    if (!/^OVERTIME:\d{4}-\d{2}-\d{2}(-\d+)?$/.test(key) || !/^\d{4}-\d{2}$/.test(period)) throw new NotFoundException('找不到這筆延托');
    await this.bills.setCash(userId, childId, period, key, true);
    return { date: key.slice(9, 19) };
  }

  /** 還沒: asks again in 20 minutes, up to MAX_ASKS in all. */
  async askLater(userId: string, eventId: string, round: number, now = new Date()) {
    const p = await this.planned(eventId);
    if (!p) throw new NotFoundException('找不到這筆接送，可能已經修改過了');
    await this.assertCaregiver(userId, p.childId);
    const next = Math.min(MAX_ASKS, Math.max(1, round) + 1);
    await this.prisma.job.createMany({
      data: [{
        kind: PICKUP_CHECK_KIND, dedupe_key: `PICKUP_CHECK:${eventId}:${next}`, status: 'READY', attempts: 0,
        payload_refs: { type: 'PICKUP_CHECK', eventId, round: next }, next_run_at: new Date(now.getTime() + ASK_AGAIN_MIN * 60_000),
      }],
      skipDuplicates: true,
    });
    return { child: p.child, minutes: ASK_AGAIN_MIN };
  }
}
