import { liffIdFromEnv } from '../../common/liff';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { LineMessagingService } from '../line/line-messaging.service';
import { buildArrangementFlex } from '../line/flex/arrangement-flex.builder';
import { describeArrangement, KIND_LABEL, ROLE_LABEL } from '../arrangements/arrangement-text';
import { Audience, noticeTargets, NoticeTarget, pushToTargets } from '../notifications/notice-delivery';

const MAX_ATTEMPTS = 5;

/**
 * Delivers ARRANGEMENT_NOTICE jobs. A request or a cancellation goes to the other side; an answer
 * goes back to the side that asked. The child's LINE group gets one card if there is a group,
 * otherwise each person gets a private message. The last attempt skips the group, in case the
 * group is what fails.
 */
@Injectable()
export class ArrangementNoticeWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ArrangementNoticeWorker.name);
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
      try { await this.pollAndProcess(); } catch (e: any) { this.logger.error(`arrangement notice loop: ${e.message}`); } finally { this.busy = false; }
    }, 3000);
    this.timer.unref?.();
  }

  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async pollAndProcess() {
    const now = new Date();
    const jobs = await this.prisma.job.findMany({
      where: {
        kind: 'ARRANGEMENT_NOTICE',
        OR: [
          { status: { in: ['READY', 'RETRY'] }, next_run_at: { lte: now } },
          { status: 'RUNNING', lease_until: { lt: now } },
        ],
      },
      take: 10,
      orderBy: { created_at: 'asc' },
    });
    for (const j of jobs) await this.processJob(j.id).catch((e) => this.logger.error(`job ${j.id}: ${e.message}`));
  }

  async processJob(jobId: string): Promise<{ status: string; reason?: string }> {
    const now = new Date();
    // Lease atomically so two instances never push the same notice.
    const leased = await this.prisma.job.updateMany({
      where: {
        id: jobId,
        kind: 'ARRANGEMENT_NOTICE',
        OR: [{ status: { in: ['READY', 'RETRY'] } }, { status: 'RUNNING', lease_until: { lt: now } }],
      },
      data: { status: 'RUNNING', attempts: { increment: 1 }, lease_until: new Date(now.getTime() + 60_000) },
    });
    if (leased.count !== 1) return { status: 'SKIPPED', reason: 'not claimable' };
    const job = await this.prisma.job.findUniqueOrThrow({ where: { id: jobId } });
    const refs = (job.payload_refs || {}) as { arrangementId?: string; event?: any; recipientUserId?: string; actorUserId?: string; actorRole?: string; sent?: string[] };

    const a = refs.arrangementId ? await this.prisma.careArrangement.findUnique({ where: { id: refs.arrangementId }, include: { child: { select: { display_alias: true } } } }) : null;
    if (!a) return this.finish(jobId, 'DEAD', 'ARRANGEMENT_MISSING');
    // A request that was already answered or withdrawn needs no "please answer" push any more.
    const asking = refs.event === 'REQUESTED' || refs.event === 'CHANGED';
    if (asking && a.status !== 'PENDING') return this.finish(jobId, 'SUCCEEDED', `already ${a.status}`);

    if (!this.line) return this.finish(jobId, 'DEAD', 'LINE_SERVICE_UNAVAILABLE');

    const asked = a.requested_role === 'GUARDIAN' ? 'PARENTS' : 'CAREGIVERS';
    const other: Audience = asked === 'PARENTS' ? 'CAREGIVERS' : 'PARENTS';
    const isAnswer = refs.event === 'ACCEPTED' || refs.event === 'DECLINED';
    let targets: NoticeTarget[];
    if (refs.recipientUserId) {
      // Jobs queued before notices went to groups name one person.
      const u = await this.prisma.user.findUnique({ where: { id: refs.recipientUserId }, select: { line_sub: true, status: true } });
      targets = u?.line_sub && u.status === 'ACTIVE' ? [{ key: refs.recipientUserId, to: u.line_sub }] : [];
    } else {
      targets = await noticeTargets(this.prisma, a.child_id, {
        // A cancel can come from either side; it goes to the side that did not make it.
        audience: refs.actorRole ? (refs.actorRole === 'GUARDIAN' ? 'CAREGIVERS' : 'PARENTS') : isAnswer ? asked : other,
        excludeUserId: refs.actorUserId,
        preferGroup: job.attempts < MAX_ATTEMPTS,
      });
    }
    if (!targets.length) return this.finish(jobId, 'SUCCEEDED', 'no one to tell');

    const careDate = a.care_date.toISOString().slice(0, 10);
    const kindLabel = KIND_LABEL[a.kind as keyof typeof KIND_LABEL] || '托育';
    const liffId = liffIdFromEnv();
    const appUrl = liffId ? `https://liff.line.me/${liffId}/arrangements?child_id=${a.child_id}` : null;
    const summary = describeArrangement({ ...a, care_date: careDate });
    const actorRole = refs.actorRole || (isAnswer ? (a.requested_role === 'GUARDIAN' ? 'CAREGIVER' : 'GUARDIAN') : a.requested_role);
    const flex = buildArrangementFlex({
      event: refs.event,
      childAlias: a.child?.display_alias || '寶寶',
      kindLabel,
      whoLabel: ROLE_LABEL[actorRole] || '對方',
      summary,
      note: a.note,
      responseNote: isAnswer ? a.response_note : null,
      appUrl,
      reply: asking ? { id: a.id, version: a.lock_version } : null,
    });
    const sent = new Set<string>(refs.sent || []);
    const failed = await pushToTargets(this.line, targets, `${a.child?.display_alias || '寶寶'}・${kindLabel}：${summary}`, flex, sent, `arrangement:${a.id}:${refs.event}`);
    const ok = !failed;
    if (sent.size) await this.prisma.job.update({ where: { id: jobId }, data: { payload_refs: { ...refs, sent: [...sent] } } });
    if (ok) return this.finish(jobId, 'SUCCEEDED');
    if (job.attempts >= MAX_ATTEMPTS) return this.finish(jobId, 'DEAD', 'MAX_RETRIES_EXCEEDED');
    await this.prisma.job.update({
      where: { id: jobId },
      data: { status: 'RETRY', lease_until: null, next_run_at: new Date(Date.now() + job.attempts * 30_000), last_error_code: 'LINE_PUSH_FAILED' },
    });
    return { status: 'RETRY' };
  }

  private async finish(jobId: string, status: 'SUCCEEDED' | 'DEAD', reason?: string) {
    await this.prisma.job.update({ where: { id: jobId }, data: { status, lease_until: null, last_error_code: status === 'DEAD' ? reason : null } });
    return { status, reason };
  }
}
