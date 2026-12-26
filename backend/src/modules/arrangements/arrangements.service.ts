import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ARRANGEMENT_KINDS, ArrangementKind, describeArrangement } from './arrangement-text';

export interface CreateArrangementInput {
  care_date: string;
  kind: string;
  start_time?: string;
  end_time?: string;
  note?: string;
}

export type NoticeEvent = 'REQUESTED' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED' | 'CHANGED';
const SIDES = ['GUARDIAN', 'CAREGIVER'];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const taipeiToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(now);
const dateKey = (d: Date) => d.toISOString().slice(0, 10);

/**
 * 托育安排: either side asks for 臨托 / 延托 / 夜托 on a date; everyone on the
 * other side is reminded on LINE and one of them answers. Nothing here is
 * billed: the monthly bill is worked out from actual drop-off and pickup times.
 */
@Injectable()
export class ArrangementsService {
  constructor(private readonly prisma: PrismaService) {}

  private async grantFor(userId: string, childId: string) {
    const grant = await this.prisma.accessGrant.findFirst({
      where: { user_id: userId, child_id: childId, revoked_at: null, role: { in: SIDES }, OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }] },
    });
    if (!grant) throw new ForbiddenException('沒有這個孩子的照護權限');
    return grant;
  }

  /**
   * One notice job per change. The worker decides where it goes: the child's LINE group if there is
   * one, otherwise each person on the receiving side (not the one who made the change).
   */
  private async queueNotice(tx: Prisma.TransactionClient, arrangementId: string, event: NoticeEvent, actorUserId: string, extra: { actorRole?: string; version?: number } = {}) {
    await tx.job.createMany({
      data: [{
        kind: 'ARRANGEMENT_NOTICE',
        dedupe_key: `arrangement:${arrangementId}:${event}${extra.version ? `:${extra.version}` : ''}`,
        payload_refs: { arrangementId, event, actorUserId, ...(extra.actorRole ? { actorRole: extra.actorRole } : {}) },
        status: 'READY',
        attempts: 0,
        next_run_at: new Date(),
      }],
      skipDuplicates: true,
    });
  }

  private view(a: any, userId: string, myRole: string) {
    const care_date = dateKey(a.care_date);
    return {
      id: a.id,
      child_id: a.child_id,
      care_date,
      kind: a.kind,
      start_time: a.start_time,
      end_time: a.end_time,
      note: a.note,
      status: a.status,
      requested_role: a.requested_role,
      requested_by_me: a.requested_by === userId,
      response_note: a.response_note,
      responded_at: a.responded_at,
      summary: describeArrangement({ ...a, care_date }),
      can_respond: a.status === 'PENDING' && a.requested_role !== myRole,
      // The one who asked can take it back; once agreed, either side can, or change the time.
      can_cancel: (a.requested_by === userId && a.status === 'PENDING') || a.status === 'ACCEPTED',
      can_change: (a.requested_by === userId && a.status === 'PENDING') || a.status === 'ACCEPTED',
      lock_version: a.lock_version,
    };
  }

  validate(input: CreateArrangementInput, today = taipeiToday()) {
    if (!ARRANGEMENT_KINDS.includes(input.kind as ArrangementKind)) throw new BadRequestException('請選擇臨托、延托或夜托');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.care_date) || isNaN(Date.parse(input.care_date))) throw new BadRequestException('日期格式要是 YYYY-MM-DD');
    if (input.care_date < today) throw new BadRequestException('不能安排已經過去的日子');
    for (const [v, label] of [[input.start_time, '開始時間'], [input.end_time, '接回時間']] as const) {
      if (v && !HHMM.test(v)) throw new BadRequestException(`${label}格式要是 HH:MM`);
    }
    if (input.kind === 'OVERTIME' && !input.end_time) throw new BadRequestException('延托請填寫預計幾點接');
    if (input.kind === 'TEMP' && input.start_time && input.end_time && input.end_time <= input.start_time) throw new BadRequestException('接回時間要晚於開始時間');
    if (input.note && input.note.length > 200) throw new BadRequestException('備註最多 200 字');
  }

  async create(userId: string, childId: string, input: CreateArrangementInput) {
    const grant = await this.grantFor(userId, childId);
    this.validate(input);
    const created = await this.prisma.$transaction(async (tx) => {
      const a = await tx.careArrangement.create({
        data: {
          child_id: childId,
          care_date: new Date(`${input.care_date}T00:00:00Z`),
          kind: input.kind,
          start_time: input.start_time || null,
          end_time: input.end_time || null,
          note: input.note?.trim() || null,
          requested_by: userId,
          requested_role: grant.role,
        },
      });
      await this.queueNotice(tx, a.id, 'REQUESTED', userId);
      return a;
    });
    return this.view(created, userId, grant.role);
  }

  /** Arrangements from `from` (default today, Asia/Taipei) on, soonest first. */
  async list(userId: string, childId: string, from?: string) {
    const grant = await this.grantFor(userId, childId);
    const start = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : taipeiToday();
    const rows = await this.prisma.careArrangement.findMany({
      where: { child_id: childId, care_date: { gte: new Date(`${start}T00:00:00Z`) } },
      orderBy: [{ care_date: 'asc' }, { created_at: 'asc' }],
      take: 50,
    });
    return rows.map((a) => this.view(a, userId, grant.role));
  }

  async respond(userId: string, id: string, decision: 'ACCEPT' | 'DECLINE', note: string | undefined, lockVersion?: number) {
    const a = await this.prisma.careArrangement.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('找不到這筆托育安排');
    const grant = await this.grantFor(userId, a.child_id);
    if (a.requested_role === grant.role) throw new ForbiddenException('要由另一方回覆');
    if (a.status !== 'PENDING') throw new ConflictException('這筆安排已經回覆過或取消了');
    const status = decision === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED';
    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.careArrangement.updateMany({
        where: { id, status: 'PENDING', ...(lockVersion ? { lock_version: lockVersion } : {}) },
        data: { status, responded_by: userId, responded_at: new Date(), response_note: note?.trim() || null, lock_version: { increment: 1 } },
      });
      if (res.count !== 1) throw new ConflictException('這筆安排剛被更新，請重新整理');
      await this.queueNotice(tx, id, status, userId);
      return tx.careArrangement.findUniqueOrThrow({ where: { id } });
    });
    return this.view(updated, userId, grant.role);
  }

  async cancel(userId: string, id: string) {
    const a = await this.prisma.careArrangement.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('找不到這筆托育安排');
    const grant = await this.grantFor(userId, a.child_id);
    if (a.status !== 'PENDING' && a.status !== 'ACCEPTED') throw new ConflictException('這筆安排已經不能取消');
    if (a.status === 'PENDING' && a.requested_by !== userId) throw new ForbiddenException('還沒回覆的安排，請按「沒辦法」');
    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.careArrangement.updateMany({ where: { id, status: a.status }, data: { status: 'CANCELLED', lock_version: { increment: 1 } } });
      if (res.count !== 1) throw new ConflictException('這筆安排剛被更新，請重新整理');
      await this.queueNotice(tx, id, 'CANCELLED', userId, { actorRole: grant.role });
      return tx.careArrangement.findUniqueOrThrow({ where: { id } });
    });
    return this.view(updated, userId, grant.role);
  }

  /**
   * Either side changes the time of an agreed arrangement (or the asker, of one not answered yet).
   * It goes back to waiting, asked by whoever changed it, and the other side answers again.
   */
  async change(userId: string, id: string, input: { start_time?: string | null; end_time?: string | null; note?: string | null }, lockVersion?: number) {
    const a = await this.prisma.careArrangement.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('找不到這筆托育安排');
    const grant = await this.grantFor(userId, a.child_id);
    if (a.status !== 'PENDING' && a.status !== 'ACCEPTED') throw new ConflictException('這筆安排已經不能修改');
    if (a.status === 'PENDING' && a.requested_by !== userId) throw new ForbiddenException('還沒回覆的安排，請先回覆');
    const next = {
      care_date: dateKey(a.care_date), kind: a.kind,
      start_time: input.start_time === undefined ? a.start_time || undefined : input.start_time || undefined,
      end_time: input.end_time === undefined ? a.end_time || undefined : input.end_time || undefined,
      note: input.note === undefined ? a.note || undefined : input.note || undefined,
    };
    this.validate(next);
    if (next.start_time === (a.start_time || undefined) && next.end_time === (a.end_time || undefined) && next.note === (a.note || undefined)) {
      return this.view(a, userId, grant.role);
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.careArrangement.updateMany({
        where: { id, status: a.status, lock_version: lockVersion || a.lock_version },
        data: {
          start_time: next.start_time || null, end_time: next.end_time || null, note: next.note?.trim() || null,
          status: 'PENDING', requested_by: userId, requested_role: grant.role,
          responded_by: null, responded_at: null, response_note: null, lock_version: { increment: 1 },
        },
      });
      if (res.count !== 1) throw new ConflictException('這筆安排剛被更新，請重新整理');
      // An older "please answer" that has not gone out yet would show the old time: drop it.
      await tx.job.updateMany({
        where: { kind: 'ARRANGEMENT_NOTICE', dedupe_key: { startsWith: `arrangement:${id}:` }, status: { in: ['READY', 'RETRY'] } },
        data: { status: 'SUCCEEDED', last_error_code: null },
      });
      const fresh = await tx.careArrangement.findUniqueOrThrow({ where: { id } });
      await this.queueNotice(tx, id, 'CHANGED', userId, { version: fresh.lock_version });
      return fresh;
    });
    return this.view(updated, userId, grant.role);
  }
}
