import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CalendarService } from '../calendar/calendar.service';
import { taipeiDate, taipeiTime } from '../daily-summary/day-digest';
import { LineMessagingService } from '../line/line-messaging.service';
import { Audience, NoticeTarget, noticeTargets, pushToTargets } from '../notifications/notice-delivery';
import { ageMonths, DEV_STAGES, DevSide, stageAt } from '../wellbeing/dev-check';
import { MedicationService, WELLBEING_KIND } from '../wellbeing/medication.service';
import { Card, medDueCard, medNewCard, medPlainCard, trendCard } from '../wellbeing/wellbeing.cards';
import { WellbeingService } from '../wellbeing/wellbeing.service';

const MAX_ATTEMPTS = 4;
/** After the evening summary, when the day's records are in. */
export const TRENDS_AT = ['20:15', '21:45'];
/** Naps are usually around now; parents are home in the evening. */
export const DEV_AT: Record<DevSide, [string, string]> = { CAREGIVER: ['13:00', '15:00'], PARENT: ['20:30', '21:45'] };
/** The same thing is not brought up again for this many days. */
const QUIET_DAYS = 3;
/** Unanswered questions are asked once more after this many days. */
const ASK_AGAIN_DAYS = 7;
const PARENTS = ['GUARDIAN', 'CO_PARENT'];
interface Refs { type?: string; ref?: string; childId?: string; date?: string; stage?: number; side?: DevSide; userId?: string; metrics?: string[]; sent?: string[] }

/**
 * Cards for medicine times, changes against a child's own usual days, and the development questions.
 * Medicine and questions go to people privately, since their buttons are answered by one person;
 * trends go to the family's group when there is one, like other notices.
 */
@Injectable()
export class WellbeingWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WellbeingWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  /** The day trends were last worked out, so it is done once an evening. */
  private trendsDone = '';

  constructor(
    private readonly prisma: PrismaService,
    private readonly wellbeing: WellbeingService,
    private readonly medication: MedicationService,
    private readonly calendar: CalendarService,
    @Optional() private readonly line?: LineMessagingService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(async () => {
      if (this.busy) return;
      this.busy = true;
      try { await this.scan(); await this.pollAndProcess(); } catch (e: any) { this.logger.error(`wellbeing loop: ${e.message}`); } finally { this.busy = false; }
    }, 30_000);
    this.timer.unref?.();
  }

  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async scan(now = new Date()): Promise<number> {
    const hm = taipeiTime(now);
    const data: any[] = await this.medication.due(now);
    if (hm >= TRENDS_AT[0] && hm < TRENDS_AT[1] && this.trendsDone !== taipeiDate(now)) {
      data.push(...await this.trendJobs(now));
      this.trendsDone = taipeiDate(now);
    }
    for (const side of ['CAREGIVER', 'PARENT'] as DevSide[]) if (hm >= DEV_AT[side][0] && hm < DEV_AT[side][1]) data.push(...await this.devJobs(side, now));
    return data.length ? (await this.prisma.job.createMany({ data, skipDuplicates: true })).count : 0;
  }

  /** Children with a record today whose last days differ from their own usual ones. */
  async trendJobs(now: Date, only?: string) {
    const today = taipeiDate(now);
    const from = new Date(`${today}T00:00:00+08:00`);
    const rows = await this.prisma.careEvent.findMany({
      where: { ...(only ? { child_id: only } : {}), child: { archived_at: null }, revisions: { some: { occurred_at: { gte: from, lte: now } } } }, distinct: ['child_id'], select: { child_id: true },
    });
    const jobs: any[] = [];
    for (const { child_id: childId } of rows) {
      try {
        const { items } = await this.wellbeing.trends(childId, now);
        if (!items.length) continue;
        const lately = await this.prisma.job.findMany({ where: { kind: WELLBEING_KIND, dedupe_key: { startsWith: `TREND:${childId}:` }, created_at: { gt: new Date(now.getTime() - QUIET_DAYS * 864e5) } }, select: { payload_refs: true } });
        const said = new Set(lately.flatMap((j) => (j.payload_refs as Refs)?.metrics || []));
        const metrics = items.map((i) => i.metric).filter((m) => !said.has(m));
        if (metrics.length) jobs.push({ kind: WELLBEING_KIND, dedupe_key: `TREND:${childId}:${today}`, status: 'READY', attempts: 0, created_at: now, payload_refs: { type: 'TREND', childId, date: today, metrics } });
      } catch (e: any) { this.logger.warn(`trends for ${childId.slice(0, 8)}: ${e.message}`); }
    }
    return jobs;
  }

  /** The questions for children old enough for the current screening, for people who have not answered. */
  async devJobs(side: DevSide, now: Date, only?: string) {
    const today = taipeiDate(now);
    const oldest = new Date(`${today}T00:00:00Z`);
    oldest.setUTCFullYear(oldest.getUTCFullYear() - 7);
    const children = await this.prisma.child.findMany({
      where: { ...(only ? { id: only } : {}), archived_at: null, birth_date: { gt: oldest } },
      select: {
        id: true, birth_date: true, dev_answers: { where: { side }, select: { stage: true } },
        access_grants: { where: { role: { in: side === 'CAREGIVER' ? ['CAREGIVER'] : PARENTS }, revoked_at: null, starts_at: { lte: now }, OR: [{ ends_at: null }, { ends_at: { gt: now } }] }, select: { user_id: true } },
      },
    });
    const due = children.flatMap((c) => {
      const months = ageMonths(c.birth_date!.toISOString().slice(0, 10), today);
      const stage = stageAt(months);
      if (!stage || months < stage.askAt || c.dev_answers.filter((a) => a.stage === stage.stage).length >= stage.questions.length) return [];
      return [...new Set(c.access_grants.map((g) => g.user_id))].map((userId) => ({ childId: c.id, stage: stage.stage, userId, key: `DEV:${c.id}:${stage.stage}:${side}:${userId}` }));
    });
    if (!due.length) return [];
    const asked = await this.prisma.job.findMany({ where: { kind: WELLBEING_KIND, dedupe_key: { in: due.flatMap((d) => [`${d.key}:1`, `${d.key}:2`]) } }, select: { dedupe_key: true, created_at: true } });
    const jobs: any[] = [];
    // One set of questions a day per person, so several children do not come all at once.
    const busy = new Set<string>();
    for (const d of due) {
      const one = asked.find((a) => a.dedupe_key === `${d.key}:1`);
      const two = asked.some((a) => a.dedupe_key === `${d.key}:2`);
      if (two || (one && now.getTime() - one.created_at.getTime() < ASK_AGAIN_DAYS * 864e5) || busy.has(d.userId)) continue;
      const already = await this.prisma.job.count({ where: { kind: WELLBEING_KIND, dedupe_key: { startsWith: 'DEV:', contains: d.userId }, created_at: { gte: new Date(`${today}T00:00:00+08:00`) } } });
      if (already) { busy.add(d.userId); continue; }
      if (side === 'CAREGIVER' && await this.calendar.isHoliday(d.userId, today)) { busy.add(d.userId); continue; }
      busy.add(d.userId);
      jobs.push({ kind: WELLBEING_KIND, dedupe_key: `${d.key}:${one ? 2 : 1}`, status: 'READY', attempts: 0, created_at: now, payload_refs: { type: 'DEV', childId: d.childId, stage: d.stage, side, userId: d.userId } });
    }
    return jobs;
  }

  async pollAndProcess() {
    const now = new Date();
    const jobs = await this.prisma.job.findMany({
      where: { kind: WELLBEING_KIND, OR: [{ status: { in: ['READY', 'RETRY'] }, next_run_at: { lte: now } }, { status: 'RUNNING', lease_until: { lt: now } }] }, take: 20, orderBy: { created_at: 'asc' },
    });
    for (const j of jobs) await this.processJob(j.id).catch((e) => this.logger.error(`job ${j.id}: ${e.message}`));
  }

  async processJob(jobId: string, now = new Date()): Promise<{ status: string; reason?: string; sentTo?: string[] }> {
    const leased = await this.prisma.job.updateMany({
      where: { id: jobId, kind: WELLBEING_KIND, OR: [{ status: { in: ['READY', 'RETRY'] } }, { status: 'RUNNING', lease_until: { lt: now } }] },
      data: { status: 'RUNNING', attempts: { increment: 1 }, lease_until: new Date(now.getTime() + 60_000) },
    });
    if (leased.count !== 1) return { status: 'SKIPPED', reason: 'not claimable' };
    const job = await this.prisma.job.findUniqueOrThrow({ where: { id: jobId } });
    const refs = (job.payload_refs || {}) as Refs;
    let what: { card: Card; targets: NoticeTarget[] } | string;
    try {
      what = await this.build(refs, now, job.attempts);
    } catch (e: any) {
      this.logger.error(`build ${refs.type}: ${e.message}`);
      return this.finish(jobId, job.attempts, refs, [], true, 'BUILD_FAILED');
    }
    if (typeof what === 'string') return this.finish(jobId, job.attempts, refs, [], false, what);
    if (!this.line) return this.finish(jobId, MAX_ATTEMPTS, refs, [], true, 'LINE_SERVICE_UNAVAILABLE');
    const sent = new Set(refs.sent || []);
    const failed = await pushToTargets(this.line, what.targets, what.card.alt, what.card.flex, sent, job.dedupe_key || jobId);
    return this.finish(jobId, job.attempts, refs, [...sent], failed, failed ? 'LINE_PUSH_FAILED' : undefined);
  }

  /** The card and who gets it; a string says why there is nothing to send any more. */
  private async build(refs: Refs, now: Date, attempts: number): Promise<{ card: Card; targets: NoticeTarget[] } | string> {
    const to = (childId: string, audience: Audience, preferGroup: boolean) => noticeTargets(this.prisma, childId, { audience, preferGroup, now });
    if (refs.type === 'TREND') {
      const child = await this.prisma.child.findUnique({ where: { id: refs.childId! }, select: { id: true, display_alias: true, archived_at: true } });
      if (!child || child.archived_at) return 'child gone';
      if (refs.date !== taipeiDate(now)) return 'past';
      // Worked out again: a record added or corrected meanwhile may have settled it.
      const items = (await this.wellbeing.trends(child.id, now)).items.filter((i) => refs.metrics?.includes(i.metric));
      if (!items.length) return 'no longer different';
      return { card: trendCard({ id: child.id, name: child.display_alias || '寶寶' }, items), targets: await to(child.id, 'BOTH', attempts < MAX_ATTEMPTS) };
    }
    if (refs.type === 'DEV') {
      const stage = DEV_STAGES.find((s) => s.stage === refs.stage);
      const child = await this.prisma.child.findUnique({ where: { id: refs.childId! }, select: { id: true } });
      if (!stage || !child || !refs.side) return 'child gone';
      const { done, card } = await this.wellbeing.devNext(child.id, stage, refs.side, true);
      if (done) return 'answered';
      return { card, targets: (await to(child.id, refs.side === 'CAREGIVER' ? 'CAREGIVERS' : 'PARENTS', false)).filter((t) => t.key === refs.userId) };
    }
    const order = refs.type === 'MED_NEW'
      ? await this.prisma.medicationOrder.findFirst({ where: { batch_id: refs.ref, status: { in: ['PENDING', 'SEEN'] } }, orderBy: { due_at: 'asc' } })
      : await this.prisma.medicationOrder.findUnique({ where: { id: refs.ref! } });
    if (!order) return 'order gone';
    const isOpen = order.status === 'PENDING' || order.status === 'SEEN';
    if ((refs.type === 'MED_DUE' || refs.type === 'MED_LATE') && !isOpen) return 'reported';
    if (refs.type === 'MED_NEW' && order.status !== 'PENDING') return 'seen';
    const face = await this.medication.face(order, refs.type === 'MED_NEW', now);
    const targets = await to(order.child_id, refs.type === 'MED_SKIPPED' ? 'PARENTS' : 'CAREGIVERS', false);
    const card = refs.type === 'MED_NEW' ? medNewCard(face)
      : refs.type === 'MED_CANCELLED' ? medPlainCard(face, 'CANCELLED')
        : refs.type === 'MED_SKIPPED' ? medPlainCard(face, 'SKIPPED') : medDueCard(face, refs.type === 'MED_LATE');
    return { card, targets };
  }

  private async finish(jobId: string, attempts: number, refs: Refs, sent: string[], failed: boolean, reason?: string) {
    const status = !failed ? 'SUCCEEDED' : attempts >= MAX_ATTEMPTS ? 'DEAD' : 'RETRY';
    await this.prisma.job.update({
      where: { id: jobId },
      data: {
        status, lease_until: null, last_error_code: failed ? reason : null, payload_refs: { ...refs, sent } as any,
        ...(status === 'RETRY' ? { next_run_at: new Date(Date.now() + 2 ** attempts * 10_000) } : {}),
      },
    });
    return { status, ...(reason ? { reason } : {}), sentTo: sent };
  }
}
