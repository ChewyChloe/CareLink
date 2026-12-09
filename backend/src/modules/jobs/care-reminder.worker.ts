import { liffIdFromEnv } from '../../common/liff';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { LineMessagingService } from '../line/line-messaging.service';
import { buildNoticeBubble, NOTICE_TINT, NoticeFace, noticeAltText } from '../line/flex/event-notice-flex.builder';
import { taipeiDate, taipeiTime } from '../daily-summary/day-digest';
import { publicAssetBase } from './daily-summary.worker';
import { Audience, noticeTargets, pushToTargets } from '../notifications/notice-delivery';
import { CalendarService } from '../calendar/calendar.service';
import { PickupService } from '../pickup/pickup.service';
import { pickupAskCard } from '../pickup/pickup-check';

export const CARE_REMINDER_KIND = 'CARE_REMINDER';
/** Minutes past the agreed pickup time before the parents are reminded. */
export const LATE_AFTER_MIN = 20;
/** After this long a late-pickup reminder is old news and is not sent. */
const LATE_GIVE_UP_MIN = 180;
/**
 * 夜托 and holiday 臨托 are announced three times (Taipei time): the evening before at 18:00
 * and at 22:00, and on the day from 06:00. Each round is sent at most once and is dropped once
 * the next round's time comes (or, for the morning one, once the care has begun).
 */
export const EVE_FROM = '18:00';
export const LATE_EVE_FROM = '22:00';
export const MORNING_FROM = '06:00';
/** With no start time, the morning reminder is dropped after this. */
const MORNING_UNTIL = '12:00';
const MAX_ATTEMPTS = 4;
const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六'];

/** HOLIDAY_EVE is the older name of CARE_EVE; jobs queued under it still run. */
type CareRound = 'CARE_EVE' | 'CARE_LATE_EVE' | 'CARE_MORNING' | 'HOLIDAY_EVE';
type ReminderType = 'LATE_PICKUP' | 'PICKUP_CHECK' | CareRound;
const minutes = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const dateOf = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (date: string, n: number) => dateOf(new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5));
const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** Whether `now` still falls in that round for care on `careDay`. */
export function inRound(round: CareRound, careDay: string, start: string | null, now: Date): boolean {
  const today = taipeiDate(now);
  const hm = taipeiTime(now);
  if (round === 'CARE_EVE' || round === 'HOLIDAY_EVE') return today === addDays(careDay, -1) && hm >= EVE_FROM && hm < LATE_EVE_FROM;
  if (round === 'CARE_LATE_EVE') return today === addDays(careDay, -1) && hm >= LATE_EVE_FROM;
  if (today !== careDay) return false;
  return hm >= MORNING_FROM && hm < (start && start > MORNING_FROM ? start : MORNING_UNTIL);
}

/**
 * Reminders that come from the clock rather than from a record:
 * - LATE_PICKUP: a 臨托 or 延托 whose agreed pickup time passed LATE_AFTER_MIN minutes ago, and the
 *   child has not been checked out. Goes to the parents.
 * - CARE_EVE / CARE_LATE_EVE / CARE_MORNING: a 夜托, or a 臨托 on a day off (weekends, national
 *   holidays, a typhoon closure in the caregiver's city, or a day the caregiver marked), at 18:00
 *   and 22:00 the day before, and at 06:00 on the day. Goes to both sides.
 * Both go to the child's LINE group when it has one.
 * - PICKUP_CHECK: the parents said they would come later than the regular day ends ("7 點半才到").
 *   At that time the caregiver alone is asked, privately, whether the child has gone.
 */
@Injectable()
export class CareReminderWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CareReminderWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private busy = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly calendar: CalendarService,
    @Optional() private readonly line?: LineMessagingService,
    @Optional() private readonly pickups?: PickupService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(async () => {
      if (this.busy) return;
      this.busy = true;
      try { await this.scan(); await this.pollAndProcess(); } catch (e: any) { this.logger.error(`care reminder loop: ${e.message}`); } finally { this.busy = false; }
    }, 30_000);
    this.timer.unref?.();
  }

  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** Queues the reminders that are due now; each at most once. */
  async scan(now = new Date()): Promise<number> {
    const today = taipeiDate(now);
    const hm = taipeiTime(now);
    const data: any[] = [];
    const due = await this.prisma.careArrangement.findMany({
      where: { status: 'ACCEPTED', kind: { in: ['TEMP', 'OVERTIME'] }, care_date: new Date(`${today}T00:00:00Z`), end_time: { not: null } },
      select: { id: true, end_time: true },
    });
    for (const a of due) {
      const past = minutes(hm) - minutes(a.end_time!);
      if (past >= LATE_AFTER_MIN && past < LATE_GIVE_UP_MIN) data.push(this.job('LATE_PICKUP', a.id));
    }
    // Typhoon closures come out 19:00–22:00, so the holiday check is asked again on every scan.
    const round: CareRound | null = hm >= LATE_EVE_FROM ? 'CARE_LATE_EVE' : hm >= EVE_FROM ? 'CARE_EVE' : hm >= MORNING_FROM ? 'CARE_MORNING' : null;
    const careDay = round === 'CARE_MORNING' ? today : addDays(today, 1);
    const coming = !round ? [] : await this.prisma.careArrangement.findMany({
      where: { status: 'ACCEPTED', kind: { in: ['TEMP', 'NIGHT'] }, care_date: new Date(`${careDay}T00:00:00Z`) },
      select: { id: true, child_id: true, kind: true, start_time: true },
    });
    for (const a of coming) {
      if (!round || !inRound(round, careDay, a.start_time, now)) continue;
      if (await this.remindable(a.kind, a.child_id, careDay)) data.push(this.job(round, a.id));
    }
    for (const p of (await this.pickups?.dueNow(now)) || []) {
      data.push({ kind: CARE_REMINDER_KIND, dedupe_key: `PICKUP_CHECK:${p.eventId}:1`, status: 'READY', attempts: 0, payload_refs: { type: 'PICKUP_CHECK', eventId: p.eventId, round: 1 } });
    }
    if (!data.length) return 0;
    return (await this.prisma.job.createMany({ data, skipDuplicates: true })).count;
  }

  /** 夜托 always; 臨托 only on the caregiver's day off. */
  private async remindable(kind: string, childId: string, date: string) {
    if (kind === 'NIGHT') return true;
    return kind === 'TEMP' && this.calendar.isHoliday(await this.calendar.caregiverOf(childId), date);
  }

  private job(type: ReminderType, arrangementId: string) {
    return { kind: CARE_REMINDER_KIND, dedupe_key: `${type}:${arrangementId}`, status: 'READY', attempts: 0, payload_refs: { type, arrangementId } };
  }

  async pollAndProcess() {
    const now = new Date();
    const jobs = await this.prisma.job.findMany({
      where: { kind: CARE_REMINDER_KIND, OR: [{ status: { in: ['READY', 'RETRY'] }, next_run_at: { lte: now } }, { status: 'RUNNING', lease_until: { lt: now } }] },
      take: 20, orderBy: { created_at: 'asc' },
    });
    for (const j of jobs) await this.processJob(j.id).catch((e) => this.logger.error(`job ${j.id}: ${e.message}`));
  }

  async processJob(jobId: string, now = new Date()): Promise<{ status: string; reason?: string; sentTo?: string[] }> {
    const leased = await this.prisma.job.updateMany({
      where: { id: jobId, kind: CARE_REMINDER_KIND, OR: [{ status: { in: ['READY', 'RETRY'] } }, { status: 'RUNNING', lease_until: { lt: now } }] },
      data: { status: 'RUNNING', attempts: { increment: 1 }, lease_until: new Date(now.getTime() + 60_000) },
    });
    if (leased.count !== 1) return { status: 'SKIPPED', reason: 'not claimable' };
    const job = await this.prisma.job.findUniqueOrThrow({ where: { id: jobId } });
    const refs = (job.payload_refs || {}) as { type?: ReminderType; arrangementId?: string; eventId?: string; round?: number; sent?: string[] };
    if (refs.type === 'PICKUP_CHECK') return this.askCaregiver(jobId, job.attempts, refs, now);
    const a = refs.arrangementId ? await this.prisma.careArrangement.findUnique({
      where: { id: refs.arrangementId }, include: { child: { select: { display_alias: true } } },
    }) : null;
    if (!a || !refs.type) return this.finish(jobId, 'DEAD', 'ARRANGEMENT_MISSING');
    if (a.status !== 'ACCEPTED') return this.finish(jobId, 'SUCCEEDED', `now ${a.status}`);
    const careDate = dateOf(a.care_date);
    const child = a.child?.display_alias || '寶寶';
    const liffId = liffIdFromEnv();

    let face: NoticeFace;
    let audience: Audience;
    let appUrl: string | null = null;
    if (refs.type === 'LATE_PICKUP') {
      if (!a.end_time || careDate !== taipeiDate(now)) return this.finish(jobId, 'SUCCEEDED', 'not today');
      if (await this.checkedOut(a.child_id, careDate)) return this.finish(jobId, 'SUCCEEDED', 'picked up');
      const past = minutes(taipeiTime(now)) - minutes(a.end_time);
      if (past >= LATE_GIVE_UP_MIN) return this.finish(jobId, 'DEAD', 'STALE');
      face = {
        title: `${child}還在保母家`, big: a.end_time, detail: [`約好的接回時間，現在 ${taipeiTime(now)}，過了 ${past} 分鐘`],
        sticker: 'pickup', tint: NOTICE_TINT.sky,
      };
      audience = 'PARENTS';
      appUrl = liffId ? `https://liff.line.me/${liffId}/timeline?child_id=${a.child_id}&date=${careDate}` : null;
    } else {
      const r: CareRound = refs.type === 'HOLIDAY_EVE' ? 'CARE_EVE' : refs.type as CareRound;
      if (!inRound(r, careDate, a.start_time, now)) return this.finish(jobId, 'SUCCEEDED', 'round over');
      if (!(await this.remindable(a.kind, a.child_id, careDate))) return this.finish(jobId, 'SUCCEEDED', 'no longer a day off');
      const span = [a.start_time, a.end_time].filter(Boolean).join('–');
      const when = r === 'CARE_MORNING' ? '今天' : '明天';
      face = {
        title: `${when} ${md(careDate)}（${WEEKDAY[weekday(careDate)]}）${child}${a.kind === 'NIGHT' ? '夜托' : '臨托'}`, big: span || md(careDate),
        detail: [a.note || ''], sticker: 'calendar', tint: NOTICE_TINT.sun,
      };
      audience = 'BOTH';
      appUrl = liffId ? `https://liff.line.me/${liffId}/children?child_id=${a.child_id}` : null;
    }
    if (!this.line) return this.finish(jobId, 'DEAD', 'LINE_SERVICE_UNAVAILABLE');

    const sent = new Set(refs.sent || []);
    const targets = await noticeTargets(this.prisma, a.child_id, { audience, preferGroup: job.attempts < MAX_ATTEMPTS, now });
    const flex = buildNoticeBubble(face, { appUrl, assetBase: publicAssetBase(), buttonLabel: '打開 CareLink' });
    const failed = await pushToTargets(this.line, targets, noticeAltText(face), flex, sent, `${refs.type}:${a.id}`);
    const sentTo = [...sent];
    const status = !failed ? 'SUCCEEDED' : job.attempts >= MAX_ATTEMPTS ? 'DEAD' : 'RETRY';
    await this.prisma.job.update({
      where: { id: jobId },
      data: {
        status, lease_until: null, last_error_code: failed ? 'LINE_PUSH_FAILED' : null, payload_refs: { ...refs, sent: sentTo },
        ...(status === 'RETRY' ? { next_run_at: new Date(Date.now() + 2 ** job.attempts * 10_000) } : {}),
      },
    });
    return { status, ...(failed ? { reason: 'LINE_PUSH_FAILED' } : {}), sentTo };
  }

  /** Asks the caregiver, privately, whether the child has gone; their answer comes back as a postback. */
  private async askCaregiver(jobId: string, attempts: number, refs: { eventId?: string; round?: number; sent?: string[] }, now: Date) {
    if (!this.pickups || !refs.eventId) return this.finish(jobId, 'DEAD', 'PICKUP_SERVICE_UNAVAILABLE');
    const p = await this.pickups.planned(refs.eventId);
    if (!p || p.overtime <= 0) return this.finish(jobId, 'SUCCEEDED', 'no longer a late pickup');
    if (p.date !== taipeiDate(now)) return this.finish(jobId, 'SUCCEEDED', 'not today');
    if (await this.pickups.checkedOutSince(p.childId, new Date(p.at.getTime() - 2 * 3600_000))) return this.finish(jobId, 'SUCCEEDED', 'picked up');
    if (!this.line) return this.finish(jobId, 'DEAD', 'LINE_SERVICE_UNAVAILABLE');
    const round = refs.round || 1;
    const { alt, flex } = pickupAskCard({ eventId: p.eventId, child: p.child, pickup: p.time, scheduleEnd: p.scheduleEnd, overtime: p.overtime, round, assetBase: publicAssetBase() });
    const sent = new Set(refs.sent || []);
    const targets = await noticeTargets(this.prisma, p.childId, { audience: 'CAREGIVERS', preferGroup: false, now });
    const failed = await pushToTargets(this.line, targets, alt, flex, sent, `PICKUP_CHECK:${p.eventId}:${round}`);
    const status = !failed ? 'SUCCEEDED' : attempts >= MAX_ATTEMPTS ? 'DEAD' : 'RETRY';
    await this.prisma.job.update({
      where: { id: jobId },
      data: {
        status, lease_until: null, last_error_code: failed ? 'LINE_PUSH_FAILED' : null, payload_refs: { type: 'PICKUP_CHECK', eventId: p.eventId, round, sent: [...sent] },
        ...(status === 'RETRY' ? { next_run_at: new Date(Date.now() + 2 ** attempts * 10_000) } : {}),
      },
    });
    return { status, ...(failed ? { reason: 'LINE_PUSH_FAILED' } : {}), sentTo: [...sent] };
  }

  /** Whether a 離開 record (not taken back) exists for that Taipei day. */
  private async checkedOut(childId: string, date: string) {
    const from = new Date(`${date}T00:00:00+08:00`);
    const events = await this.prisma.careEvent.findMany({
      where: { child_id: childId, event_type: 'CHECK_OUT', revisions: { some: { occurred_at: { gte: from, lt: new Date(from.getTime() + 864e5) } } } },
      include: { revisions: true },
    });
    return events.some((e) => {
      const r = e.revisions.find((x) => x.id === e.current_revision_id);
      return r && r.action !== 'VOID' && taipeiDate(r.occurred_at) === date;
    });
  }

  private async finish(jobId: string, status: 'SUCCEEDED' | 'DEAD', reason?: string) {
    await this.prisma.job.update({ where: { id: jobId }, data: { status, lease_until: null, last_error_code: status === 'DEAD' ? reason : null } });
    return { status, reason };
  }
}
