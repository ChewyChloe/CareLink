import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { LineMessagingService } from '../line/line-messaging.service';
import { buildEventNoticeBubble, eventNoticeAltText } from '../line/flex/event-notice-flex.builder';
import { EVENT_NOTICE_KIND } from '../notifications/event-notice';
import { taipeiDate, taipeiTime } from '../daily-summary/day-digest';
import { publicAssetBase } from './daily-summary.worker';

const MAX_ATTEMPTS = 5;
const PARENT_ROLES = ['GUARDIAN', 'CO_PARENT'];
/** A notice that could not go out within this time is no longer news: drop it. */
const STALE_AFTER_MS = 6 * 3600_000;

/**
 * EVENT_NOTICE jobs: tell the parents about one important record as soon as it is saved.
 * Who to tell is decided when sending, so a parent added or removed in between is respected.
 * Each person is told once: the job remembers who has been sent the card, and LINE's retry key
 * stops a double send when a push succeeded but the reply was lost.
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
    const refs = (job.payload_refs || {}) as { eventId?: string; sent?: string[] };
    const sent = new Set(refs.sent || []);
    if (now.getTime() - job.created_at.getTime() > STALE_AFTER_MS) return this.finish(jobId, 'DEAD', 'STALE');

    const event = refs.eventId ? await this.prisma.careEvent.findUnique({
      where: { id: refs.eventId },
      include: { revisions: true, child: { select: { display_alias: true } } },
    }) : null;
    const rev = event?.revisions.find((r) => r.id === event.current_revision_id);
    if (!event || !rev) return this.finish(jobId, 'DEAD', 'EVENT_NOT_FOUND');
    // Taken back before it went out: nothing to tell.
    if (rev.action === 'VOID') return this.finish(jobId, 'SUCCEEDED', 'voided');
    if (!this.line) return this.finish(jobId, 'DEAD', 'LINE_SERVICE_UNAVAILABLE');

    const recipients = await this.recipients(event.child_id, event.created_by, event.event_type, now);
    const authorRole = await this.prisma.accessGrant.findFirst({
      where: { user_id: event.created_by, child_id: event.child_id }, select: { role: true }, orderBy: { created_at: 'desc' },
    });
    const liffId = process.env.LINE_MINI_APP_CHANNEL_ID;
    const date = taipeiDate(rev.occurred_at);
    const input = {
      childAlias: event.child.display_alias || '寶寶',
      eventType: event.event_type,
      time: taipeiTime(rev.occurred_at),
      payload: (rev.payload || {}) as Record<string, any>,
      recordedBy: authorRole?.role === 'CAREGIVER' ? '保母' : '家長',
      appUrl: liffId ? `https://liff.line.me/${liffId}/timeline?child_id=${event.child_id}&date=${date}` : null,
      assetBase: publicAssetBase(),
    };
    const bubble = buildEventNoticeBubble(input);
    const alt = eventNoticeAltText(input);

    let failed = false;
    for (const r of recipients) {
      if (sent.has(r.id)) continue;
      const ok = await this.line.pushFlexMessage(r.line_sub, alt, bubble, retryKey(`${event.id}:${r.id}`));
      if (ok) sent.add(r.id); else failed = true;
    }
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

  /**
   * The child's parents, except whoever recorded it. A pickup a parent planned also goes to
   * the caregiver, who has to have the child ready.
   */
  private async recipients(childId: string, authorId: string, eventType: string, now: Date) {
    const roles = eventType === 'PLANNED_PICKUP' ? [...PARENT_ROLES, 'CAREGIVER'] : PARENT_ROLES;
    const grants = await this.prisma.accessGrant.findMany({
      where: {
        child_id: childId, role: { in: roles }, revoked_at: null, user_id: { not: authorId },
        starts_at: { lte: now }, OR: [{ ends_at: null }, { ends_at: { gt: now } }],
      },
      select: { user_id: true, role: true },
    });
    const authorIsCaregiver = Boolean(await this.prisma.accessGrant.count({
      where: { user_id: authorId, child_id: childId, role: 'CAREGIVER', revoked_at: null },
    }));
    // A pickup the caregiver noted down is for the parents only.
    const wanted = grants.filter((g) => g.role !== 'CAREGIVER' || !authorIsCaregiver).map((g) => g.user_id);
    if (!wanted.length) return [];
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(wanted)] }, status: 'ACTIVE', line_sub: { not: '' } },
      select: { id: true, line_sub: true },
    });
    return users.filter((u) => u.line_sub);
  }

  private async finish(jobId: string, status: 'SUCCEEDED' | 'DEAD', reason?: string) {
    await this.prisma.job.update({ where: { id: jobId }, data: { status, lease_until: null, last_error_code: status === 'DEAD' ? reason : null } });
    return { status, reason };
  }
}

/** LINE's retry key must be a UUID; a stable one per event and person. */
function retryKey(seed: string) {
  const h = crypto.createHash('sha256').update(`notice:${seed}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
