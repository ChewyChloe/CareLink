import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { taipeiDate } from '../daily-summary/day-digest';
import {
  addYears, DOC_KINDS, DOC_RULES, DocKind, DocState, docView, dueAt, infectionIn, NATIONAL_NOTE, pointsFor, TASK_RULES, TaskKind, taskUrgency, TRAINING_HOURS,
} from './rules';

const DAY = 864e5;
/** Things that happened longer ago than this are not brought up: the deadline is long past either way. */
const LOOK_BACK_DAYS = 30;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);

/**
 * The caregiver's own to-do list towards the 居家托育服務中心: dated papers she keeps up herself,
 * and reports that fall due because of something recorded here. Nothing is sent to the centre from
 * here; she ticks things off once she has sent them.
 */
@Injectable()
export class ComplianceService {
  constructor(private readonly prisma: PrismaService) {}

  /** Children this user looks after as the caregiver. */
  private async caredFor(userId: string, now = new Date()) {
    const grants = await this.prisma.accessGrant.findMany({
      where: { user_id: userId, role: 'CAREGIVER', revoked_at: null, starts_at: { lte: now }, OR: [{ ends_at: null }, { ends_at: { gt: now } }] },
      select: { child_id: true },
    });
    return [...new Set(grants.map((g) => g.child_id))];
  }

  async isCaregiver(userId: string) {
    return (await this.prisma.accessGrant.count({ where: { user_id: userId, role: 'CAREGIVER' } })) > 0
      || (await this.prisma.careRelationship.count({ where: { caregiver_user_id: userId } })) > 0;
  }
  private async caregiverOnly(userId: string) {
    if (!(await this.isCaregiver(userId))) throw new ForbiddenException('這一頁是給保母用的');
  }

  private add(userId: string, childId: string, kind: TaskKind, ref: string, happened: Date) {
    return { user_id: userId, child_id: childId, kind, ref, happened_at: happened, due_at: dueAt(kind, happened) };
  }

  /** Makes the reports that have fallen due from what is recorded. Safe to run again: each is made once. */
  async sync(userId: string, now = new Date()): Promise<number> {
    const since = new Date(now.getTime() - LOOK_BACK_DAYS * DAY);
    const rels = await this.prisma.careRelationship.findMany({
      where: { caregiver_user_id: userId, OR: [{ starts_at: { gte: since } }, { ends_at: { gte: since } }, { child: { archived_at: { gte: since } } }] },
      select: { id: true, child_id: true, starts_at: true, ends_at: true, status: true, child: { select: { archived_at: true, subsidy: { select: { quasi_public: true } } } } },
    });
    const data: ReturnType<ComplianceService['add']>[] = [];
    for (const r of rels) {
      const started = r.starts_at >= since && r.starts_at <= now && r.status !== 'PENDING';
      if (started) data.push(this.add(userId, r.child_id, 'START', r.id, r.starts_at));
      if (started && r.child.subsidy?.quasi_public) data.push(this.add(userId, r.child_id, 'SUBSIDY', r.id, r.starts_at));
      const ended = r.child.archived_at && r.child.archived_at >= since ? r.child.archived_at : r.status === 'ENDED' && r.ends_at && r.ends_at >= since && r.ends_at <= now ? r.ends_at : null;
      if (ended) data.push(this.add(userId, r.child_id, 'END', r.id, ended));
      if (ended && r.child.subsidy?.quasi_public) data.push(this.add(userId, r.child_id, 'SUBSIDY_CHANGE', `${r.id}:end`, ended));
    }
    data.push(...await this.cardReviews(userId, now, since), ...await this.longLeaves(userId, now));

    const children = await this.caredFor(userId, now);
    if (children.length) {
      // An illness named in a health record or on a sick day, in the last few days.
      const recent = new Date(now.getTime() - 4 * DAY);
      const events = await this.prisma.careEvent.findMany({
        where: { child_id: { in: children }, event_type: 'HEALTH', current_revision_id: { not: null } }, select: { child_id: true, current_revision_id: true },
      });
      const revs = events.length ? await this.prisma.careEventRevision.findMany({
        where: { id: { in: events.map((e) => e.current_revision_id!) }, action: { not: 'VOID' }, occurred_at: { gte: recent, lte: now } }, select: { id: true, occurred_at: true, payload: true },
      }) : [];
      const childOf = new Map(events.map((e) => [e.current_revision_id!, e.child_id]));
      for (const r of revs) {
        const p = (r.payload || {}) as { description?: string; note?: string };
        if (!infectionIn(`${p.description || ''} ${p.note || ''}`)) continue;
        // One report per child per illness: a second record the same week is the same illness.
        const childId = childOf.get(r.id)!;
        data.push(this.add(userId, childId, 'INFECTION', `${childId}:${taipeiDate(r.occurred_at).slice(0, 7)}-w${Math.ceil(Number(taipeiDate(r.occurred_at).slice(8)) / 7)}`, r.occurred_at));
      }
      const sick = await this.prisma.childAbsence.findMany({ where: { child_id: { in: children }, kind: 'SICK', created_at: { gte: recent }, note: { not: null } } });
      for (const a of sick) {
        if (!infectionIn(a.note)) continue;
        const day = a.date.toISOString().slice(0, 10);
        data.push(this.add(userId, a.child_id, 'INFECTION', `${a.child_id}:${day.slice(0, 7)}-w${Math.ceil(Number(day.slice(8)) / 7)}`, a.created_at));
      }
    }
    if (!data.length) return 0;
    return (await this.prisma.complianceTask.createMany({ data, skipDuplicates: true })).count;
  }


  /** 臺北市's 兒童資料卡 is looked through at least every half year, counted from the day care began. */
  private async cardReviews(userId: string, now: Date, since: Date) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { city: true } });
    if (user?.city !== '臺北市') return [];
    const rels = await this.prisma.careRelationship.findMany({ where: { caregiver_user_id: userId, status: 'ACTIVE', child: { archived_at: null } }, select: { id: true, child_id: true, starts_at: true } });
    return rels.flatMap((r) => {
      for (let n = 1; n <= 12; n++) {
        const at = new Date(r.starts_at);
        at.setUTCMonth(at.getUTCMonth() + 6 * n);
        if (at > now) break;
        if (at >= since) return [this.add(userId, r.child_id, 'CARD_REVIEW', `${r.id}:${n}`, at)];
      }
      return [];
    });
  }

  /** A child with the subsidy away 15 days in a row (weekends and holidays in between count): the subsidy has to be reported. */
  private async longLeaves(userId: string, now: Date) {
    const children = await this.prisma.childSubsidy.findMany({ where: { quasi_public: true, child_id: { in: await this.caredFor(userId, now) } }, select: { child_id: true } });
    if (!children.length) return [];
    const from = new Date(now.getTime() - 60 * DAY);
    const rows = await this.prisma.childAbsence.findMany({ where: { child_id: { in: children.map((c) => c.child_id) }, date: { gte: from, lte: now } }, orderBy: { date: 'asc' } });
    const calendar = new Map((await this.prisma.calendarDay.findMany({ where: { date: { gte: from, lte: now } } })).map((c) => [c.date.getTime(), c.is_holiday]));
    const off = (t: number) => calendar.get(t) ?? [0, 6].includes(new Date(t).getUTCDay());
    return children.flatMap(({ child_id: childId }) => {
      const out: ReturnType<ComplianceService['add']>[] = [];
      let first = 0;
      let last = 0;
      for (const t of rows.filter((r) => r.child_id === childId).map((r) => r.date.getTime())) {
        let joined = first > 0;
        for (let d = last + DAY; joined && d < t; d += DAY) if (!off(d)) joined = false;
        if (!joined) first = t;
        last = t;
        const day = new Date(first).toISOString().slice(0, 10);
        if ((t - first) / DAY + 1 >= 15 && !out.some((x) => x.ref === `${childId}:leave:${day}`)) out.push(this.add(userId, childId, 'SUBSIDY_CHANGE', `${childId}:leave:${day}`, new Date(first + 14 * DAY)));
      }
      return out;
    });
  }

  async overview(userId: string, now = new Date()) {
    await this.caregiverOnly(userId);
    await this.sync(userId, now);
    const today = taipeiDate(now);
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { city: true } });
    const city = user?.city || null;
    const rows = await this.prisma.caregiverDocument.findMany({ where: { user_id: userId } });
    const states = new Map<DocKind, DocState>(rows.map((r) => [r.kind as DocKind, { kind: r.kind as DocKind, due_date: r.due_date ? r.due_date.toISOString().slice(0, 10) : null, hours: r.hours, year: r.year }]));
    const documents = DOC_RULES.map((rule) => docView(rule, states.get(rule.kind), today, city));

    const taskRows = await this.prisma.complianceTask.findMany({
      where: { user_id: userId, OR: [{ done_at: null, skipped_at: null }, { updated_at: { gte: new Date(now.getTime() - 14 * DAY) } }] },
      orderBy: { due_at: 'asc' }, include: { child: { select: { display_alias: true } } },
    });
    const tasks = taskRows.map((t) => {
      const rule = TASK_RULES[t.kind as TaskKind];
      const u = taskUrgency({ kind: t.kind as TaskKind, happened_at: t.happened_at, due_at: t.due_at, done_at: t.done_at, skipped_at: t.skipped_at }, now);
      return {
        id: t.id, kind: t.kind as TaskKind, child: t.child?.display_alias || '寶寶', child_id: t.child_id,
        label: rule.label, docs: rule.docs, source: rule.source, deadline: rule.hours ? `${rule.hours} 小時內` : `${rule.days} 日內`,
        happened_on: taipeiDate(t.happened_at), due_on: taipeiDate(t.due_at), created_on: taipeiDate(t.created_at),
        open: !t.done_at && !t.skipped_at, done: Boolean(t.done_at), skipped: Boolean(t.skipped_at),
        ...u, points: pointsFor(city, t.kind as TaskKind),
      };
    });
    return {
      today, city, documents, tasks,
      open_count: tasks.filter((t) => t.open).length + documents.filter((d) => d.urgency === 'URGENT' || d.urgency === 'OVERDUE').length,
      records: await this.recordDays(userId, now),
      points_note: city === '臺北市'
        ? '記分依「臺北市居家托育人員輔導管理原則」：一年內累計，3 到 5 分暫停媒合 3 個月，同一項再犯加倍。'
        : city ? `${city}的考核方式請看你的居家托育服務中心公告；這裡只列全國辦法規定的期限。` : '填寫縣市（假日與縣市）後，有公告記分的縣市會顯示分數。',
      national_note: NATIONAL_NOTE,
      training_hours: TRAINING_HOURS,
    };
  }

  /** Days in the last 30 a child was there, and how many of those have something written about the day. */
  private async recordDays(userId: string, now: Date) {
    const children = await this.caredFor(userId, now);
    if (!children.length) return { attended: 0, recorded: 0, missing: [] as Array<{ child: string; date: string }> };
    const from = new Date(now.getTime() - 30 * DAY);
    const events = await this.prisma.careEvent.findMany({
      where: { child_id: { in: children }, current_revision_id: { not: null } },
      select: { child_id: true, event_type: true, current_revision_id: true, child: { select: { display_alias: true } } },
    });
    const revs = events.length ? await this.prisma.careEventRevision.findMany({
      where: { id: { in: events.map((e) => e.current_revision_id!) }, action: { not: 'VOID' }, occurred_at: { gte: from, lte: now } }, select: { id: true, occurred_at: true },
    }) : [];
    const ev = new Map(events.map((e) => [e.current_revision_id!, e]));
    const here = new Map<string, string>();
    const written = new Set<string>();
    const ATTEND = new Set(['CHECK_IN', 'CHECK_OUT', 'PLANNED_PICKUP']);
    for (const r of revs) {
      const e = ev.get(r.id)!;
      const key = `${e.child_id}|${taipeiDate(r.occurred_at)}`;
      if (e.event_type === 'CHECK_IN') here.set(key, e.child.display_alias);
      if (!ATTEND.has(e.event_type)) written.add(key);
    }
    const today = taipeiDate(now);
    const missing = [...here].filter(([k]) => !written.has(k) && !k.endsWith(today)).map(([k, child]) => ({ child, date: k.split('|')[1] })).sort((a, b) => b.date.localeCompare(a.date));
    return { attended: here.size, recorded: [...here.keys()].filter((k) => written.has(k)).length, missing: missing.slice(0, 10) };
  }

  async setDocument(userId: string, kind: string, input: { due_date?: string | null; last_date?: string | null; hours?: number | null }) {
    await this.caregiverOnly(userId);
    if (!DOC_KINDS.includes(kind as DocKind)) throw new NotFoundException('沒有這個項目');
    const rule = DOC_RULES.find((r) => r.kind === kind)!;
    const today = taipeiDate(new Date());
    let data: { due_date: Date | null; hours: number | null; year: number | null };
    if (kind === 'TRAINING') {
      const h = input.hours ?? null;
      if (h !== null && !(Number.isInteger(h) && h >= 0 && h <= 500)) throw new BadRequestException('時數要是 0 到 500 的整數');
      data = { due_date: null, hours: h, year: h === null ? null : Number(today.slice(0, 4)) };
    } else {
      // "上次做的日期" for things done every N years, or the date itself.
      const last = input.last_date || null;
      if (last && (!DATE.test(last) || isNaN(Date.parse(last)) || !rule.every_years)) throw new BadRequestException('日期格式要是 YYYY-MM-DD');
      const due = last ? addYears(last, rule.every_years!) : input.due_date || null;
      if (due && (!DATE.test(due) || isNaN(Date.parse(due)))) throw new BadRequestException('日期格式要是 YYYY-MM-DD');
      data = { due_date: due ? asDate(due) : null, hours: null, year: null };
    }
    await this.prisma.caregiverDocument.upsert({ where: { user_id_kind: { user_id: userId, kind } }, create: { user_id: userId, kind, ...data }, update: data });
    return this.overview(userId);
  }

  async setTask(userId: string, taskId: string, state: 'DONE' | 'SKIPPED' | 'OPEN') {
    if (!['DONE', 'SKIPPED', 'OPEN'].includes(state)) throw new BadRequestException('狀態不正確');
    const now = new Date();
    const res = await this.prisma.complianceTask.updateMany({
      where: { id: taskId, user_id: userId },
      data: { done_at: state === 'DONE' ? now : null, skipped_at: state === 'SKIPPED' ? now : null },
    });
    if (!res.count) throw new NotFoundException('找不到這個項目');
    return this.overview(userId);
  }
}
