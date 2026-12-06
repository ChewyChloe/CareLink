import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ALIAS, MenuRole, RICH_MENU_LINK_KIND, RichMenuApi } from '../line/rich-menu';

const MAX_ATTEMPTS = 5;

/** Shows each person the menu for their role: RICH_MENU_LINK jobs, retried with backoff. */
@Injectable()
export class RichMenuLinkWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RichMenuLinkWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private menuIds = new Map<MenuRole, { id: string; at: number }>();

  /** Tests swap in a fake LINE API here. */
  apiFactory: (token: string) => RichMenuApi = (token) => new RichMenuApi(token);

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(async () => {
      if (this.busy) return;
      this.busy = true;
      try { await this.pollAndProcess(); } catch (e: any) { this.logger.error(`rich menu loop: ${e.message}`); } finally { this.busy = false; }
    }, 5000);
    this.timer.unref?.();
  }

  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async pollAndProcess() {
    const now = new Date();
    const jobs = await this.prisma.job.findMany({
      where: { kind: RICH_MENU_LINK_KIND, OR: [{ status: { in: ['READY', 'RETRY'] }, next_run_at: { lte: now } }, { status: 'RUNNING', lease_until: { lt: now } }] },
      take: 20,
      orderBy: { created_at: 'asc' },
    });
    for (const j of jobs) await this.processJob(j.id).catch((e) => this.logger.error(`job ${j.id}: ${e.message}`));
  }

  async processJob(jobId: string): Promise<{ status: string; reason?: string }> {
    const now = new Date();
    const leased = await this.prisma.job.updateMany({
      where: { id: jobId, kind: RICH_MENU_LINK_KIND, OR: [{ status: { in: ['READY', 'RETRY'] } }, { status: 'RUNNING', lease_until: { lt: now } }] },
      data: { status: 'RUNNING', attempts: { increment: 1 }, lease_until: new Date(now.getTime() + 60_000) },
    });
    if (leased.count !== 1) return { status: 'SKIPPED', reason: 'not claimable' };
    const job = await this.prisma.job.findUniqueOrThrow({ where: { id: jobId } });
    const refs = (job.payload_refs || {}) as { userId?: string; role?: MenuRole };
    if (!refs.userId || !refs.role || !ALIAS[refs.role]) return this.finish(jobId, 'DEAD', 'PAYLOAD_INCOMPLETE');

    const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
    if (!token) return this.finish(jobId, 'DEAD', 'LINE_TOKEN_MISSING');
    const user = await this.prisma.user.findUnique({ where: { id: refs.userId }, select: { line_sub: true, status: true } });
    if (!user?.line_sub || user.status !== 'ACTIVE') return this.finish(jobId, 'DEAD', 'USER_UNAVAILABLE');

    const api = this.apiFactory(token);
    const menuId = await this.menuId(api, refs.role);
    // Menus not set up yet (npm run richmenu:setup): nothing to link to, try again later.
    const res = menuId ? await api.linkUser(user.line_sub, menuId) : null;
    if (res?.ok) return this.finish(jobId, 'SUCCEEDED');
    if (res && res.status >= 400 && res.status < 500 && res.status !== 429) this.menuIds.delete(refs.role);
    if (job.attempts >= MAX_ATTEMPTS) return this.finish(jobId, 'DEAD', menuId ? `LINE_${res?.status}` : 'MENU_NOT_SET_UP');
    await this.prisma.job.update({
      where: { id: jobId },
      data: { status: 'RETRY', lease_until: null, next_run_at: new Date(Date.now() + 2 ** job.attempts * 30_000), last_error_code: menuId ? `LINE_${res?.status}` : 'MENU_NOT_SET_UP' },
    });
    return { status: 'RETRY' };
  }

  /** The menu id behind the role's alias, cached for ten minutes. */
  private async menuId(api: RichMenuApi, role: MenuRole) {
    const hit = this.menuIds.get(role);
    if (hit && Date.now() - hit.at < 600_000) return hit.id;
    const res = await api.getAlias(ALIAS[role]);
    const id = res.ok ? (res.json?.richMenuId as string | undefined) : undefined;
    if (id) this.menuIds.set(role, { id, at: Date.now() });
    return id || null;
  }

  private async finish(jobId: string, status: 'SUCCEEDED' | 'DEAD', reason?: string) {
    await this.prisma.job.update({ where: { id: jobId }, data: { status, lease_until: null, last_error_code: status === 'DEAD' ? reason : null } });
    return { status, reason };
  }
}
