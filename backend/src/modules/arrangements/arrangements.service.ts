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

export type NoticeEvent = 'REQUESTED' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED';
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

  /** Active users on the given side of this child, other than `exceptUserId`. */
  private async sideUsers(tx: Prisma.TransactionClient, childId: string, role: string, exceptUserId: string) {
    const grants = await tx.accessGrant.findMany({
      where: { child_id: childId, role, revoked_at: null, user_id: { not: exceptUserId }, OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }] },
      select: { user_id: true },
    });
    return [...new Set(grants.map((g) => g.user_id))];
  }

  private async queueNotices(tx: Prisma.TransactionClient, arrangementId: string, event: NoticeEvent, recipients: string[]) {
    for (const userId of recipients) {
      await tx.job.create({
        data: {
          kind: 'ARRANGEMENT_NOTICE',
          dedupe_key: `arrangement:${arrangementId}:${event}:${userId}`,
          payload_refs: { arrangementId, event, recipientUserId: userId },
          status: 'READY',
          attempts: 0,
          next_run_at: new Date(),
        },
      });
    }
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
      can_cancel: a.requested_by === userId && (a.status === 'PENDING' || a.status === 'ACCEPTED'),
      lock_version: a.lock_version,
    };
  }

  validate(input: CreateArrangementInput, today = taipeiToday()) {
    if (!ARRANGEMENT_KINDS.includes(input.kind as ArrangementKind)) throw new BadRequestException('請選臨托、延托或夜托');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.care_date) || isNaN(Date.parse(input.care_date))) throw new BadRequestException('日期格式要是 YYYY-MM-DD');
    if (input.care_date < today) throw new BadRequestException('不能安排已經過去的日子');
    for (const [v, label] of [[input.start_time, '開始時間'], [input.end_time, '接回時間']] as const) {
      if (v && !HHMM.test(v)) throw new BadRequestException(`${label}格式要是 HH:MM`);
    }
    if (input.kind === 'OVERTIME' && !input.end_time) throw new BadRequestException('延托請填預計幾點接');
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
      const other = grant.role === 'GUARDIAN' ? 'CAREGIVER' : 'GUARDIAN';
      await this.queueNotices(tx, a.id, 'REQUESTED', await this.sideUsers(tx, childId, other, userId));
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
      await this.queueNotices(tx, id, status, [a.requested_by]);
      return tx.careArrangement.findUniqueOrThrow({ where: { id } });
    });
    return this.view(updated, userId, grant.role);
  }

  async cancel(userId: string, id: string) {
    const a = await this.prisma.careArrangement.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('找不到這筆托育安排');
    const grant = await this.grantFor(userId, a.child_id);
    if (a.requested_by !== userId) throw new ForbiddenException('只有提出的人可以取消');
    if (a.status !== 'PENDING' && a.status !== 'ACCEPTED') throw new ConflictException('這筆安排已經不能取消');
    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.careArrangement.updateMany({ where: { id, status: a.status }, data: { status: 'CANCELLED', lock_version: { increment: 1 } } });
      if (res.count !== 1) throw new ConflictException('這筆安排剛被更新，請重新整理');
      const other = grant.role === 'GUARDIAN' ? 'CAREGIVER' : 'GUARDIAN';
      await this.queueNotices(tx, id, 'CANCELLED', await this.sideUsers(tx, a.child_id, other, userId));
      return tx.careArrangement.findUniqueOrThrow({ where: { id } });
    });
    return this.view(updated, userId, grant.role);
  }
}
