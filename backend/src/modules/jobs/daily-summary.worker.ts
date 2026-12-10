import { liffIdFromEnv } from '../../common/liff';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { LineMessagingService } from '../line/line-messaging.service';
import { buildDayDigest, DigestEvent, taipeiDate, taipeiTime } from '../daily-summary/day-digest';
import { buildDailySummaryCarousel, dailySummaryAltText } from '../line/flex/daily-summary-flex.builder';

const KIND = 'DAILY_SUMMARY';
const MAX_ATTEMPTS = 3;
/** Taipei time the evening summary goes out. DAILY_SUMMARY_AT=HH:MM overrides it. */
export const DEFAULT_SEND_AT = '20:00';
/** A child still at the caregiver's (checked in, not out) waits for 離開 until this time. */
export const LAST_CALL = '23:30';
const PARENT_ROLES = ['GUARDIAN', 'CO_PARENT'];

/** The first HTTPS origin in FRONTEND_ORIGIN, where the stickers in public/line are served. */
export function publicAssetBase(raw = process.env.FRONTEND_ORIGIN || '') {
  const https = raw.split(',').map((s) => s.trim().replace(/\/+$/, '')).find((s) => s.startsWith('https://'));
  return https || null;
}

/**
 * Each evening, every parent of a child with records that day gets one swipeable summary.
 * One job per child, day and parent, so restarts and several instances never send twice.
 */
@Injectable()
export class DailySummaryWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DailySummaryWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private busy = false;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly line?: LineMessagingService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(async () => {
      if (this.busy) return;
      this.busy = true;
      try {
        await this.scheduleDue();
        await this.pollAndProcess();
      } catch (e: any) {
        this.logger.error(`daily summary loop: ${e.message}`);
      } finally {
        this.busy = false;
      }
    }, 30_000);
    this.timer.unref?.();
  }

  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** After the send time, queue today's summaries. Safe to call any number of times. */
  async scheduleDue(now = new Date()): Promise<number> {
    const sendAt = /^\d{2}:\d{2}$/.test(process.env.DAILY_SUMMARY_AT || '') ? process.env.DAILY_SUMMARY_AT! : DEFAULT_SEND_AT;
    if (taipeiTime(now) < sendAt) return 0;
    const date = taipeiDate(now);
    const from = new Date(`${date}T00:00:00+08:00`);
    const to = new Date(`${date}T23:59:59.999+08:00`);

    const revs = await this.prisma.careEventRevision.findMany({
      where: { occurred_at: { gte: from, lte: to }, action: { not: 'VOID' } },
      select: { care_event: { select: { child_id: true } } },
      distinct: ['care_event_id'],
    });
    let childIds = [...new Set(revs.map((r) => r.care_event.child_id))];
    // 延托 or 夜托: the summary waits until the child has gone home, so the evening is in it.
    if (taipeiTime(now) < LAST_CALL) {
      const there = await this.stillThere(childIds, from, to);
      childIds = childIds.filter((id) => !there.has(id));
    }
    if (!childIds.length) return 0;

    const current = new Date();
    const grants = await this.prisma.accessGrant.findMany({
      where: {
        child_id: { in: childIds }, role: { in: PARENT_ROLES }, revoked_at: null,
        starts_at: { lte: current }, OR: [{ ends_at: null }, { ends_at: { gt: current } }],
      },
      select: { child_id: true, user_id: true },
    });
    if (!grants.length) return 0;
    const res = await this.prisma.job.createMany({
      data: grants.map((g) => ({
        kind: KIND,
        dedupe_key: `daily:${g.child_id}:${date}:${g.user_id}`,
        status: 'READY',
        payload_refs: { childId: g.child_id, date, recipientUserId: g.user_id },
      })),
      skipDuplicates: true,
    });
    return res.count;
  }

  /** Children whose last 到/離 record that day is a 到. */
  private async stillThere(childIds: string[], from: Date, to: Date): Promise<Set<string>> {
    const events = await this.prisma.careEvent.findMany({
      where: { child_id: { in: childIds }, event_type: { in: ['CHECK_IN', 'CHECK_OUT'] }, revisions: { some: { occurred_at: { gte: from, lte: to } } } },
      select: { child_id: true, event_type: true, current_revision_id: true, revisions: { select: { id: true, occurred_at: true, action: true } } },
    });
    const last = new Map<string, { type: string; at: number }>();
    for (const e of events) {
      const r = e.revisions.find((x) => x.id === e.current_revision_id);
      if (!r || r.action === 'VOID' || r.occurred_at < from || r.occurred_at > to) continue;
      const prev = last.get(e.child_id);
      if (!prev || r.occurred_at.getTime() >= prev.at) last.set(e.child_id, { type: e.event_type, at: r.occurred_at.getTime() });
    }
    return new Set([...last].filter(([, v]) => v.type === 'CHECK_IN').map(([id]) => id));
  }

  async pollAndProcess() {
    const now = new Date();
    const jobs = await this.prisma.job.findMany({
      where: {
        kind: KIND,
        OR: [
          { status: { in: ['READY', 'RETRY'] }, next_run_at: { lte: now } },
          { status: 'RUNNING', lease_until: { lt: now } },
        ],
      },
      take: 20,
      orderBy: { created_at: 'asc' },
    });
    for (const j of jobs) await this.processJob(j.id).catch((e) => this.logger.error(`job ${j.id}: ${e.message}`));
  }

  async processJob(jobId: string): Promise<{ status: string; reason?: string }> {
    const now = new Date();
    const leased = await this.prisma.job.updateMany({
      where: { id: jobId, kind: KIND, OR: [{ status: { in: ['READY', 'RETRY'] } }, { status: 'RUNNING', lease_until: { lt: now } }] },
      data: { status: 'RUNNING', attempts: { increment: 1 }, lease_until: new Date(now.getTime() + 60_000) },
    });
    if (leased.count !== 1) return { status: 'SKIPPED', reason: 'not claimable' };
    const job = await this.prisma.job.findUniqueOrThrow({ where: { id: jobId } });
    const refs = (job.payload_refs || {}) as { childId?: string; date?: string; recipientUserId?: string };
    if (!refs.childId || !refs.date || !refs.recipientUserId) return this.finish(jobId, 'DEAD', 'PAYLOAD_INCOMPLETE');

    // The parent must still be allowed to see this child when it is sent.
    const grant = await this.prisma.accessGrant.findFirst({
      where: { user_id: refs.recipientUserId, child_id: refs.childId, role: { in: PARENT_ROLES }, revoked_at: null, OR: [{ ends_at: null }, { ends_at: { gt: now } }] },
      select: { id: true, child: { select: { display_alias: true } } },
    });
    if (!grant) return this.finish(jobId, 'DEAD', 'ACCESS_ENDED');
    const recipient = await this.prisma.user.findUnique({ where: { id: refs.recipientUserId }, select: { line_sub: true, status: true } });
    if (!recipient?.line_sub || recipient.status !== 'ACTIVE') return this.finish(jobId, 'DEAD', 'RECIPIENT_UNAVAILABLE');

    const digest = buildDayDigest(await this.loadEvents(refs.childId, refs.date), refs.date);
    if (digest.total === 0 && digest.sleeps.length === 0) return this.finish(jobId, 'SUCCEEDED', 'nothing recorded');
    if (!this.line) return this.finish(jobId, 'DEAD', 'LINE_SERVICE_UNAVAILABLE');

    const childAlias = grant.child?.display_alias || '寶寶';
    const liffId = liffIdFromEnv();
    const appUrl = liffId ? `https://liff.line.me/${liffId}/timeline?child_id=${refs.childId}&date=${refs.date}` : null;
    const flex = buildDailySummaryCarousel({ childAlias, digest, appUrl, assetBase: publicAssetBase() });
    const ok = await this.line.pushFlexMessage(recipient.line_sub, dailySummaryAltText(childAlias, digest), flex, jobId);
    if (ok) return this.finish(jobId, 'SUCCEEDED');
    if (job.attempts >= MAX_ATTEMPTS) return this.finish(jobId, 'DEAD', 'MAX_RETRIES_EXCEEDED');
    await this.prisma.job.update({
      where: { id: jobId },
      data: { status: 'RETRY', lease_until: null, next_run_at: new Date(Date.now() + job.attempts * 30_000), last_error_code: 'LINE_PUSH_FAILED' },
    });
    return { status: 'RETRY' };
  }

  /** Current revisions of the child's records around that day (a day earlier for sleep that crosses midnight). */
  async loadEvents(childId: string, date: string): Promise<DigestEvent[]> {
    const from = new Date(new Date(`${date}T00:00:00+08:00`).getTime() - 24 * 3600_000);
    const to = new Date(`${date}T23:59:59.999+08:00`);
    const events = await this.prisma.careEvent.findMany({
      where: { child_id: childId, current_revision_id: { not: null }, revisions: { some: { occurred_at: { gte: from, lte: to } } } },
      include: { revisions: true },
    });
    return events.flatMap((e) => {
      const rev = e.revisions.find((r) => r.id === e.current_revision_id);
      return rev ? [{ id: e.id, event_type: e.event_type, occurred_at: rev.occurred_at, payload: rev.payload as Record<string, any>, action: rev.action }] : [];
    });
  }

  private async finish(jobId: string, status: 'SUCCEEDED' | 'DEAD', reason?: string) {
    await this.prisma.job.update({ where: { id: jobId }, data: { status, lease_until: null, last_error_code: status === 'DEAD' ? reason : null } });
    return { status, reason };
  }
}
