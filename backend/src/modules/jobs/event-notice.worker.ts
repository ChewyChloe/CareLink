import { liffIdFromEnv } from '../../common/liff';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { LineMessagingService } from '../line/line-messaging.service';
import { buildEventNoticeBubble, eventNoticeAltText } from '../line/flex/event-notice-flex.builder';
import { EVENT_NOTICE_KIND, noticeTypesOf, worthNotice } from '../notifications/event-notice';
import { noticeTargets, pushToTargets } from '../notifications/notice-delivery';
import { taipeiDate, taipeiTime } from '../daily-summary/day-digest';
import { publicAssetBase } from './daily-summary.worker';

const MAX_ATTEMPTS = 5;
/** A notice that could not go out within this time is no longer news: drop it. */
const STALE_AFTER_MS = 6 * 3600_000;

/**
 * EVENT_NOTICE jobs: tell the other side about an illness, injury or fever record as soon as it
 * is saved. Who to tell is decided when sending, so a parent added or removed in between is
 * respected. Each target is told once: the job remembers where the card went, and LINE's retry
 * key stops a double send when a push succeeded but the reply was lost.
 */
@Injectable()
export class EventNoticeWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EventNoticeWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private busy = false;

  constructor(private readonly prisma: PrismaService, @Optional() private readonly line?: LineMessagingService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(async () => {
      if (this.busy) return;
      this.busy = true;
      try { await this.pollAndProcess(); } catch (e: any) { this.logger.error(`event notice loop: ${e.message}`); } finally { this.busy = false; }
    }, 2000);
    this.timer.unref?.();
  }

  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async pollAndProcess() {
    const now = new Date();
    const jobs = await this.prisma.job.findMany({
      where: { kind: EVENT_NOTICE_KIND, OR: [{ status: { in: ['READY', 'RETRY'] }, next_run_at: { lte: now } }, { status: 'RUNNING', lease_until: { lt: now } }] },
      take: 20, orderBy: { created_at: 'asc' },
    });
    for (const j of jobs) await this.processJob(j.id).catch((e) => this.logger.error(`job ${j.id}: ${e.message}`));
  }

  async processJob(jobId: string): Promise<{ status: string; reason?: string; sentTo?: string[] }> {
    const now = new Date();
    const leased = await this.prisma.job.updateMany({
      where: { id: jobId, kind: EVENT_NOTICE_KIND, OR: [{ status: { in: ['READY', 'RETRY'] } }, { status: 'RUNNING', lease_until: { lt: now } }] },
      data: { status: 'RUNNING', attempts: { increment: 1 }, lease_until: new Date(now.getTime() + 60_000) },
    });
    if (leased.count !== 1) return { status: 'SKIPPED', reason: 'not claimable' };
    const job = await this.prisma.job.findUniqueOrThrow({ where: { id: jobId } });
    const refs = (job.payload_refs || {}) as { eventId?: string; sent?: string[]; rev?: number; change?: 'CORRECTED' | 'WITHDRAWN' };
    const sent = new Set(refs.sent || []);
    if (now.getTime() - job.created_at.getTime() > STALE_AFTER_MS) return this.finish(jobId, 'DEAD', 'STALE');

    const event = refs.eventId ? await this.prisma.careEvent.findUnique({
      where: { id: refs.eventId },
      include: { revisions: true, child: { select: { display_alias: true, notice_types: true } } },
    }) : null;
    const rev = event?.revisions.find((r) => r.id === event.current_revision_id);
    if (!event || !rev) return this.finish(jobId, 'DEAD', 'EVENT_NOT_FOUND');
    const types = noticeTypesOf(event.child);
    // A change notice: only the latest change goes out.
    if (refs.rev && rev.revision_no !== refs.rev) return this.finish(jobId, 'SUCCEEDED', 'superseded');
    if (refs.change) {
      const told = await this.alreadyTold(event.id, jobId);
      if (refs.change === 'WITHDRAWN' && !told) return this.finish(jobId, 'SUCCEEDED', 'nobody was told');
      if (refs.change === 'CORRECTED' && !told && !worthNotice(event.event_type, rev.payload as any, types)) return this.finish(jobId, 'SUCCEEDED', 'not for notice');
    } else {
      // Taken back before it went out: nothing to tell.
      if (rev.action === 'VOID') return this.finish(jobId, 'SUCCEEDED', 'voided');
      if (!worthNotice(event.event_type, rev.payload as any, types)) return this.finish(jobId, 'SUCCEEDED', 'not for notice');
    }
    if (!this.line) return this.finish(jobId, 'DEAD', 'LINE_SERVICE_UNAVAILABLE');

    // Whoever recorded it, the other side hears about it: the group if the child has one.
    const authorIsCaregiver = Boolean(await this.prisma.accessGrant.count({
      where: { user_id: event.created_by, child_id: event.child_id, role: 'CAREGIVER', revoked_at: null },
    }));
    const targets = await noticeTargets(this.prisma, event.child_id, {
      audience: authorIsCaregiver ? 'PARENTS' : 'CAREGIVERS', excludeUserId: event.created_by,
      // The last try goes to each person, in case the group cannot be reached.
      preferGroup: job.attempts < MAX_ATTEMPTS, now,
    });
    const liffId = liffIdFromEnv();
    // A change is told by whoever made it; deleting shows the values that were taken back.
    const shown = refs.change === 'WITHDRAWN' ? event.revisions.find((r) => r.id === rev.supersedes_revision_id) || rev : rev;
    const input = {
      change: refs.change,
      childAlias: event.child.display_alias || '寶寶',
      eventType: event.event_type,
      time: taipeiTime(shown.occurred_at),
      payload: (shown.payload || {}) as Record<string, any>,
      recordedBy: authorIsCaregiver ? '保母' : '家長',
      appUrl: liffId ? `https://liff.line.me/${liffId}/timeline?child_id=${event.child_id}&date=${taipeiDate(rev.occurred_at)}` : null,
      assetBase: publicAssetBase(),
    };
    const failed = await pushToTargets(this.line, targets, eventNoticeAltText(input), buildEventNoticeBubble(input), sent, refs.rev ? `${event.id}:r${refs.rev}` : event.id);
    const sentTo = [...sent];
    if (!failed) {
      await this.prisma.job.update({ where: { id: jobId }, data: { status: 'SUCCEEDED', lease_until: null, last_error_code: null, payload_refs: { ...refs, sent: sentTo } } });
      return { status: 'SUCCEEDED', sentTo };
    }
    if (job.attempts >= MAX_ATTEMPTS) {
      await this.prisma.job.update({ where: { id: jobId }, data: { status: 'DEAD', lease_until: null, last_error_code: 'LINE_PUSH_FAILED', payload_refs: { ...refs, sent: sentTo } } });
      return { status: 'DEAD', reason: 'LINE_PUSH_FAILED', sentTo };
    }
    await this.prisma.job.update({
      where: { id: jobId },
      data: { status: 'RETRY', lease_until: null, last_error_code: 'LINE_PUSH_FAILED', next_run_at: new Date(Date.now() + 2 ** job.attempts * 10_000), payload_refs: { ...refs, sent: sentTo } },
    });
    return { status: 'RETRY', reason: 'LINE_PUSH_FAILED', sentTo };
  }

  /** Whether an earlier notice about this record reached anyone. */
  private async alreadyTold(eventId: string, jobId: string) {
    const earlier = await this.prisma.job.findMany({
      where: { kind: EVENT_NOTICE_KIND, dedupe_key: { startsWith: `notice:${eventId}` }, id: { not: jobId } }, select: { payload_refs: true },
    });
    return earlier.some((j) => ((j.payload_refs as any)?.sent || []).length > 0);
  }

  private async finish(jobId: string, status: 'SUCCEEDED' | 'DEAD', reason?: string) {
    await this.prisma.job.update({ where: { id: jobId }, data: { status, lease_until: null, last_error_code: status === 'DEAD' ? reason : null } });
    return { status, reason };
  }
}

