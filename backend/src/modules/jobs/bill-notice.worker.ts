import { liffIdFromEnv } from '../../common/liff';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { LineMessagingService } from '../line/line-messaging.service';
import { buildNoticeBubble, NOTICE_TINT, NoticeFace, noticeAltText } from '../line/flex/event-notice-flex.builder';
import { publicAssetBase } from './daily-summary.worker';
import { noticeTargets, pushToTargets } from '../notifications/notice-delivery';
import { BILL_NOTICE_KIND } from '../bills/bills.service';

const MAX_ATTEMPTS = 5;

/**
 * "這個月的帳單好了" to the parents when the caregiver sends a bill, and "家長確認了" back to the
 * caregiver. Group first, like every notice. No amounts in LINE: the bill is in the app.
 */
@Injectable()
export class BillNoticeWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BillNoticeWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private busy = false;

  constructor(private readonly prisma: PrismaService, @Optional() private readonly line?: LineMessagingService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(async () => {
      if (this.busy) return;
      this.busy = true;
      try { await this.pollAndProcess(); } catch (e: any) { this.logger.error(`bill notice loop: ${e.message}`); } finally { this.busy = false; }
    }, 5000);
    this.timer.unref?.();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async pollAndProcess() {
    const now = new Date();
    const jobs = await this.prisma.job.findMany({
      where: { kind: BILL_NOTICE_KIND, OR: [{ status: { in: ['READY', 'RETRY'] }, next_run_at: { lte: now } }, { status: 'RUNNING', lease_until: { lt: now } }] },
      take: 10, orderBy: { created_at: 'asc' },
    });
    for (const j of jobs) await this.processJob(j.id).catch((e) => this.logger.error(`job ${j.id}: ${e.message}`));
  }

  async processJob(jobId: string, now = new Date()): Promise<{ status: string; reason?: string; sentTo?: string[] }> {
    const leased = await this.prisma.job.updateMany({
      where: { id: jobId, kind: BILL_NOTICE_KIND, OR: [{ status: { in: ['READY', 'RETRY'] } }, { status: 'RUNNING', lease_until: { lt: now } }] },
      data: { status: 'RUNNING', attempts: { increment: 1 }, lease_until: new Date(now.getTime() + 60_000) },
    });
    if (leased.count !== 1) return { status: 'SKIPPED', reason: 'not claimable' };
    const job = await this.prisma.job.findUniqueOrThrow({ where: { id: jobId } });
    const refs = (job.payload_refs || {}) as { billId?: string; event?: 'SENT' | 'CONFIRMED' | 'PAID' | 'PAID_CLAIMED' | 'QUERY' | 'ANSWER'; actorUserId?: string; method?: string; queryId?: string; sent?: string[] };
    const bill = refs.billId ? await this.prisma.childBill.findUnique({ where: { id: refs.billId }, include: { child: { select: { display_alias: true } } } }) : null;
    if (!bill || !refs.event) return this.finish(jobId, 'DEAD', 'BILL_MISSING');
    // Sent again since, or no longer waiting: an older "please check" is not needed.
    if (refs.event === 'SENT' && bill.status !== 'SENT') return this.finish(jobId, 'SUCCEEDED', `now ${bill.status}`);
    // Recorded as paid in between: no need to ask the caregiver to check.
    if (refs.event === 'PAID_CLAIMED' && bill.paid_at) return this.finish(jobId, 'SUCCEEDED', 'already paid');
    if (refs.event === 'PAID' && !bill.paid_at) return this.finish(jobId, 'SUCCEEDED', 'no longer paid');
    const query = refs.queryId ? await this.prisma.billQuery.findUnique({ where: { id: refs.queryId } }) : null;
    if ((refs.event === 'QUERY' || refs.event === 'ANSWER') && !query) return this.finish(jobId, 'DEAD', 'QUERY_MISSING');
    // Answered or settled in between: nothing left to ask the caregiver.
    if (refs.event === 'QUERY' && query!.status !== 'OPEN') return this.finish(jobId, 'SUCCEEDED', `now ${query!.status}`);
    if (refs.event === 'ANSWER' && query!.status !== 'ANSWERED') return this.finish(jobId, 'SUCCEEDED', `now ${query!.status}`);
    if (!this.line) return this.finish(jobId, 'DEAD', 'LINE_SERVICE_UNAVAILABLE');

    const child = bill.child?.display_alias || '寶寶';
    const month = Number(bill.period.slice(5, 7));
    const how = (m?: string | null) => (m === 'CASH' ? '現金' : '轉帳');
    const faces: Record<string, NoticeFace> = {
      SENT: { title: `${child} ${month} 月的帳單好了`, big: String(month), unit: '月帳單', detail: ['請打開 CareLink 核對，沒問題按「確認帳單」'], sticker: 'billing', tint: NOTICE_TINT.sun, byline: '保母送出' },
      CONFIRMED: { title: `家長確認了${child} ${month} 月的帳單`, big: String(month), unit: '月帳單', detail: ['收到款項後，可以在帳單上記錄「已收款」'], sticker: 'billing', tint: NOTICE_TINT.okSoft, byline: '家長確認' },
      PAID_CLAIMED: { title: `家長說${child} ${month} 月的費用已付款`, big: how(refs.method), detail: ['確認收到後，在帳單上記錄「已收款」，家長會收到通知'], sticker: 'billing', tint: NOTICE_TINT.sun, byline: '家長告知' },
      PAID: { title: `保母已收到${child} ${month} 月的費用`, big: how(bill.paid_method), detail: ['謝謝'], sticker: 'billing', tint: NOTICE_TINT.okSoft, byline: '保母記錄' },
      // Which line, never how much: amounts stay in the app.
      QUERY: { title: `家長對${child} ${month} 月帳單有一個疑問`, big: query?.line_label || '', detail: ['打開 CareLink 查看家長的疑問，回覆後家長會收到通知'], sticker: 'billing', tint: NOTICE_TINT.sun, byline: '家長提出' },
      ANSWER: { title: `保母回覆了${child} ${month} 月帳單的疑問`, big: query?.line_label || '', detail: ['打開 CareLink 查看回覆。沒問題就可以確認帳單'], sticker: 'billing', tint: NOTICE_TINT.okSoft, byline: '保母回覆' },
    };
    const face = faces[refs.event];
    const toParents = refs.event === 'SENT' || refs.event === 'PAID' || refs.event === 'ANSWER';
    const liffId = liffIdFromEnv();
    const appUrl = liffId ? `https://liff.line.me/${liffId}/billing?child_id=${bill.child_id}&period=${bill.period}` : null;
    const targets = await noticeTargets(this.prisma, bill.child_id, {
      audience: toParents ? 'PARENTS' : 'CAREGIVERS',
      excludeUserId: refs.actorUserId,
      preferGroup: job.attempts < MAX_ATTEMPTS,
      now,
    });
    const sent = new Set(refs.sent || []);
    const flex = buildNoticeBubble(face, { appUrl, assetBase: publicAssetBase(), buttonLabel: refs.event === 'SENT' ? '查看帳單' : refs.event === 'PAID_CLAIMED' ? '記錄收款' : refs.event === 'QUERY' ? '查看疑問' : refs.event === 'ANSWER' ? '查看回覆' : '打開 CareLink' });
    const failed = await pushToTargets(this.line, targets, noticeAltText(face), flex, sent, `bill:${bill.id}:${refs.event}:${job.dedupe_key}`);
    const status = !failed ? 'SUCCEEDED' : job.attempts >= MAX_ATTEMPTS ? 'DEAD' : 'RETRY';
    await this.prisma.job.update({
      where: { id: jobId },
      data: {
        status, lease_until: null, last_error_code: failed ? 'LINE_PUSH_FAILED' : null, payload_refs: { ...refs, sent: [...sent] },
        ...(status === 'RETRY' ? { next_run_at: new Date(Date.now() + 2 ** job.attempts * 10_000) } : {}),
      },
    });
    return { status, sentTo: [...sent] };
  }

  private async finish(jobId: string, status: 'SUCCEEDED' | 'DEAD', reason?: string) {
    await this.prisma.job.update({ where: { id: jobId }, data: { status, lease_until: null, last_error_code: status === 'DEAD' ? reason : null } });
    return { status, reason };
  }
}
