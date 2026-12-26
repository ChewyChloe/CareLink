import { liffIdFromEnv } from '../../common/liff';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { taipeiDate, taipeiTime } from '../daily-summary/day-digest';
import { LineMessagingService } from '../line/line-messaging.service';
import { buildNoticeBubble, NOTICE_TINT, NoticeFace, noticeAltText } from '../line/flex/event-notice-flex.builder';
import { retryKey } from '../notifications/notice-delivery';
import { ComplianceService } from '../compliance/compliance.service';
import { remindToday } from '../compliance/rules';
import { publicAssetBase } from './daily-summary.worker';

export const COMPLIANCE_KIND = 'COMPLIANCE_NOTICE';
/** Before the children arrive. */
export const REMIND_AT = ['07:30', '09:30'];
const MAX_ATTEMPTS = 4;

/**
 * One morning card to the caregiver herself on the days something towards the 居托中心 is new or
 * about to fall due: never daily, never to the family's group.
 */
@Injectable()
export class ComplianceWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ComplianceWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private scanned = '';

  constructor(private readonly prisma: PrismaService, private readonly compliance: ComplianceService, @Optional() private readonly line?: LineMessagingService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(async () => {
      if (this.busy) return;
      this.busy = true;
      try { await this.scan(); await this.pollAndProcess(); } catch (e: any) { this.logger.error(`compliance loop: ${e.message}`); } finally { this.busy = false; }
    }, 60_000);
    this.timer.unref?.();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** Once a morning: a job for each caregiver who has something to hear about today. */
  async scan(now = new Date(), force = false): Promise<number> {
    const hm = taipeiTime(now);
    const today = taipeiDate(now);
    if (!force && (hm < REMIND_AT[0] || hm >= REMIND_AT[1] || this.scanned === today)) return 0;
    this.scanned = today;
    const caregivers = await this.prisma.accessGrant.findMany({
      where: { role: 'CAREGIVER', revoked_at: null, user: { status: 'ACTIVE' } }, distinct: ['user_id'], select: { user_id: true },
    });
    const data: any[] = [];
    for (const { user_id: userId } of caregivers) {
      try {
        const o = await this.compliance.overview(userId, now);
        if (remindToday(o.documents, o.tasks, today)) data.push({ kind: COMPLIANCE_KIND, dedupe_key: `${userId}:${today}`, status: 'READY', attempts: 0, payload_refs: { userId, date: today } });
      } catch (e: any) { this.logger.warn(`compliance for ${userId.slice(0, 8)}: ${e.message}`); }
    }
    return data.length ? (await this.prisma.job.createMany({ data, skipDuplicates: true })).count : 0;
  }

  async pollAndProcess() {
    const now = new Date();
    const jobs = await this.prisma.job.findMany({
      where: { kind: COMPLIANCE_KIND, OR: [{ status: { in: ['READY', 'RETRY'] }, next_run_at: { lte: now } }, { status: 'RUNNING', lease_until: { lt: now } }] },
      take: 10, orderBy: { created_at: 'asc' },
    });
    for (const j of jobs) await this.processJob(j.id).catch((e) => this.logger.error(`job ${j.id}: ${e.message}`));
  }

  /** What the card says: the nearest thing first, at most four lines, and how many there are. */
  static face(o: Awaited<ReturnType<ComplianceService['overview']>>): NoticeFace | null {
    const tasks = o.tasks.filter((t) => t.open).sort((a, b) => a.hours_left - b.hours_left);
    const docs = o.documents.filter((d) => d.urgency === 'URGENT' || d.urgency === 'OVERDUE' || d.urgency === 'SOON').sort((a, b) => (a.days_left ?? 999) - (b.days_left ?? 999));
    const lines = [...tasks.map((t) => `${t.child}：${t.label}（${t.status}）`), ...docs.map((d) => `${d.label}：${d.status}`)];
    if (!lines.length) return null;
    const late = tasks.some((t) => t.urgency === 'OVERDUE') || docs.some((d) => d.urgency === 'OVERDUE');
    return {
      title: late ? '有文件過期限了' : '要交給居托中心的文件',
      big: String(lines.length), unit: '件',
      detail: [...lines.slice(0, 4), ...(lines.length > 4 ? [`還有 ${lines.length - 4} 件，打開 CareLink 查看`] : []), '送出後在 CareLink 按「已送出」，就不會再提醒'],
      sticker: 'journal', tint: late ? NOTICE_TINT.peach : NOTICE_TINT.sun, byline: 'CareLink 提醒，只有你看得到',
    };
  }

  async processJob(jobId: string, now = new Date()): Promise<{ status: string; reason?: string }> {
    const leased = await this.prisma.job.updateMany({
      where: { id: jobId, kind: COMPLIANCE_KIND, OR: [{ status: { in: ['READY', 'RETRY'] } }, { status: 'RUNNING', lease_until: { lt: now } }] },
      data: { status: 'RUNNING', attempts: { increment: 1 }, lease_until: new Date(now.getTime() + 60_000) },
    });
    if (leased.count !== 1) return { status: 'SKIPPED', reason: 'not claimable' };
    const job = await this.prisma.job.findUniqueOrThrow({ where: { id: jobId } });
    const refs = (job.payload_refs || {}) as { userId?: string };
    const user = refs.userId ? await this.prisma.user.findUnique({ where: { id: refs.userId }, select: { line_sub: true, status: true } }) : null;
    if (!user?.line_sub || user.status !== 'ACTIVE') return this.finish(jobId, 'DEAD', 'USER_MISSING');
    if (!this.line) return this.finish(jobId, 'DEAD', 'LINE_SERVICE_UNAVAILABLE');
    // What is open now, not when the job was made: something ticked off since is not mentioned.
    const face = ComplianceWorker.face(await this.compliance.overview(refs.userId!, now));
    if (!face) return this.finish(jobId, 'SUCCEEDED', 'nothing open');
    const liffId = liffIdFromEnv();
    const flex = buildNoticeBubble(face, { appUrl: liffId ? `https://liff.line.me/${liffId}/paperwork` : null, assetBase: publicAssetBase(), buttonLabel: '查看文件' });
    const ok = await this.line.pushFlexMessage(user.line_sub, noticeAltText(face), flex, retryKey(`compliance:${job.dedupe_key}`));
    const status = ok ? 'SUCCEEDED' : job.attempts >= MAX_ATTEMPTS ? 'DEAD' : 'RETRY';
    await this.prisma.job.update({
      where: { id: jobId },
      data: { status, lease_until: null, last_error_code: ok ? null : 'LINE_PUSH_FAILED', ...(status === 'RETRY' ? { next_run_at: new Date(Date.now() + 2 ** job.attempts * 10_000) } : {}) },
    });
    return { status };
  }

  private async finish(jobId: string, status: 'SUCCEEDED' | 'DEAD', reason?: string) {
    await this.prisma.job.update({ where: { id: jobId }, data: { status, lease_until: null, last_error_code: status === 'DEAD' ? reason : null } });
    return { status, reason };
  }
}
