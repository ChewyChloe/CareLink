import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { LineMessagingService } from '../line/line-messaging.service';
import { buildArrangementFlex } from '../line/flex/arrangement-flex.builder';
import { describeArrangement, KIND_LABEL, ROLE_LABEL } from '../arrangements/arrangement-text';

const MAX_ATTEMPTS = 3;

/** Delivers ARRANGEMENT_NOTICE jobs: one LINE push per recipient, retried with backoff. */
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
    const refs = (job.payload_refs || {}) as { arrangementId?: string; event?: any; recipientUserId?: string };

    const a = refs.arrangementId ? await this.prisma.careArrangement.findUnique({ where: { id: refs.arrangementId }, include: { child: { select: { display_alias: true } } } }) : null;
    if (!a || !refs.recipientUserId) return this.finish(jobId, 'DEAD', 'ARRANGEMENT_OR_RECIPIENT_MISSING');
    // A request that was already answered or withdrawn needs no "please answer" push any more.
    if (refs.event === 'REQUESTED' && a.status !== 'PENDING') return this.finish(jobId, 'SUCCEEDED', `already ${a.status}`);

    const recipient = await this.prisma.user.findUnique({ where: { id: refs.recipientUserId }, select: { line_sub: true, status: true } });
    if (!recipient?.line_sub || recipient.status !== 'ACTIVE') return this.finish(jobId, 'DEAD', 'RECIPIENT_UNAVAILABLE');
    if (!this.line) return this.finish(jobId, 'DEAD', 'LINE_SERVICE_UNAVAILABLE');

    const careDate = a.care_date.toISOString().slice(0, 10);
    const kindLabel = KIND_LABEL[a.kind as keyof typeof KIND_LABEL] || '托育';
    const liffId = process.env.LINE_MINI_APP_CHANNEL_ID;
    const appUrl = liffId ? `https://liff.line.me/${liffId}/children?child_id=${a.child_id}` : null;
    const summary = describeArrangement({ ...a, care_date: careDate });
    const flex = buildArrangementFlex({
      event: refs.event,
      childAlias: a.child?.display_alias || '寶寶',
      kindLabel,
      whoLabel: ROLE_LABEL[a.requested_role] || '對方',
      summary,
      note: a.note,
      responseNote: refs.event === 'ACCEPTED' || refs.event === 'DECLINED' ? a.response_note : null,
      appUrl,
    });
    const ok = await this.line.pushFlexMessage(recipient.line_sub, `CareLink ${kindLabel}：${summary}`, flex, jobId);
    if (ok) return this.finish(jobId, 'SUCCEEDED');
    if (job.attempts >= MAX_ATTEMPTS) return this.finish(jobId, 'DEAD', 'MAX_RETRIES_EXCEEDED');
    await this.prisma.job.update({
      where: { id: jobId },
      data: { status: 'RETRY', lease_until: null, next_run_at: new Date(Date.now() + job.attempts * 5000), last_error_code: 'LINE_PUSH_FAILED' },
    });
    return { status: 'RETRY' };
  }

  private async finish(jobId: string, status: 'SUCCEEDED' | 'DEAD', reason?: string) {
    await this.prisma.job.update({ where: { id: jobId }, data: { status, lease_until: null, last_error_code: status === 'DEAD' ? reason : null } });
    return { status, reason };
  }
}
