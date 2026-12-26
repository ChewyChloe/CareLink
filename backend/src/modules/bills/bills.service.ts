import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import * as crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CalendarService } from '../calendar/calendar.service';
import { RATE_PLAN_TEMPLATES, RatePlan, validateRatePlan } from '../billing/rate-plan';
import { calculateMonth, MonthBill, Trace } from '../billing/month-engine';
import { HandCheck, reconcile, validateHandCheck } from '../billing/reconcile';
import { DEFAULT_SUBSIDY, SUBSIDY_SOURCE, SUBSIDY_TABLE, SubsidyConfig, subsidyView, validateSubsidy } from '../billing/subsidy';
import { estimateDays, Scenario, validateScenario } from '../billing/estimate';
import { AbsenceRow, buildDays, leaveStreakBefore, localDate, monthDates, pairStays, Point, shiftDate, sickStreakBefore } from './bill-input';

export const BILL_NOTICE_KIND = 'BILL_NOTICE';
type Side = 'CAREGIVER' | 'PARENT';
type Template = keyof typeof RATE_PLAN_TEMPLATES;
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);

export interface Extra { key: string; label: string; amount: number | null }

/** JSON with keys in a fixed order: the database does not keep the order they were sent in. */
export const canonical = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canonical).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as any)[k])}`).join(',')}}`
  : JSON.stringify(v);

export const billHash = (b: MonthBill) => crypto.createHash('sha256').update(canonical(b)).digest('hex');

/**
 * 帳單: a child's month worked out from 到達 / 離開 records, the government calendar and the rate
 * plan copied from the paper contract. The caregiver checks it, adds 禮金, marks what was paid in
 * cash and sends it; the parent confirms what was sent; the caregiver marks it paid.
 */
@Injectable()
export class BillsService {
  constructor(private readonly prisma: PrismaService, private readonly calendar: CalendarService) {}

  /** Which side of this child the user is on. */
  async sideOf(userId: string, childId: string): Promise<{ side: Side; role: string }> {
    const now = new Date();
    const grants = await this.prisma.accessGrant.findMany({
      where: { user_id: userId, child_id: childId, revoked_at: null, starts_at: { lte: now }, OR: [{ ends_at: null }, { ends_at: { gt: now } }] },
      select: { role: true },
    });
    if (grants.some((g) => g.role === 'CAREGIVER')) return { side: 'CAREGIVER', role: 'CAREGIVER' };
    const parent = grants.find((g) => g.role === 'GUARDIAN' || g.role === 'CO_PARENT');
    if (parent) return { side: 'PARENT', role: parent.role };
    throw new ForbiddenException('沒有這個孩子的照護權限');
  }
  private async caregiverOnly(userId: string, childId: string) {
    const s = await this.sideOf(userId, childId);
    if (s.side !== 'CAREGIVER') throw new ForbiddenException('只有保母可以修改帳單');
    return s;
  }

  // ---------------------------------------------------------------- rate plan

  async getPlan(userId: string, childId: string) {
    const { side } = await this.sideOf(userId, childId);
    const row = await this.prisma.childRatePlan.findUnique({ where: { child_id: childId } });
    return {
      plan: (row?.plan as unknown as RatePlan) || null,
      template: row?.template || null,
      parent_checked_at: row?.parent_checked_at || null,
      updated_at: row?.updated_at || null,
      can_edit: side === 'CAREGIVER',
      can_check: side === 'PARENT' && Boolean(row) && !row!.parent_checked_at,
      templates: RATE_PLAN_TEMPLATES,
    };
  }

  async savePlan(userId: string, childId: string, template: string, plan: RatePlan) {
    await this.caregiverOnly(userId, childId);
    if (!(template in RATE_PLAN_TEMPLATES)) throw new BadRequestException('請選擇新寶寶或舊寶寶的範本');
    const problems = validateRatePlan(plan);
    if (problems.length) throw new BadRequestException(problems.join('、'));
    const before = await this.prisma.childRatePlan.findUnique({ where: { child_id: childId } });
    const same = before && canonical(before.plan) === canonical(plan);
    await this.prisma.childRatePlan.upsert({
      where: { child_id: childId },
      create: { child_id: childId, template, plan: plan as any, updated_by: userId },
      // A changed price asks the parent to check against the paper again.
      update: { template, plan: plan as any, updated_by: userId, ...(same ? {} : { parent_checked_at: null, parent_checked_by: null }) },
    });
    // Changed hours or monthly fee on a plan already in use: the 居托中心 has to be told within 7 days.
    const old = before?.plan as unknown as RatePlan | undefined;
    if (old && canonical(old.monthly) !== canonical(plan.monthly)) {
      const at = new Date();
      await this.prisma.complianceTask.createMany({
        data: [{ user_id: userId, child_id: childId, kind: 'CHANGE', ref: `${childId}:${at.toISOString().slice(0, 10)}`, happened_at: at, due_at: new Date(at.getTime() + 7 * 864e5) }],
        skipDuplicates: true,
      });
    }
    return this.getPlan(userId, childId);
  }

  async checkPlan(userId: string, childId: string) {
    const { side } = await this.sideOf(userId, childId);
    if (side !== 'PARENT') throw new ForbiddenException('由家長核對');
    const res = await this.prisma.childRatePlan.updateMany({ where: { child_id: childId }, data: { parent_checked_at: new Date(), parent_checked_by: userId } });
    if (!res.count) throw new NotFoundException('保母還沒填寫收費方式');
    return this.getPlan(userId, childId);
  }

  // ---------------------------------------------------------------- absences

  async setAbsence(userId: string, childId: string, date: string, input: { kind: string; receipt?: boolean; note?: string }) {
    await this.caregiverOnly(userId, childId);
    if (!DATE.test(date) || isNaN(Date.parse(date))) throw new BadRequestException('日期格式要是 YYYY-MM-DD');
    if (input.kind !== 'SICK' && input.kind !== 'PERSONAL') throw new BadRequestException('請選擇病假或事假');
    if (input.note && input.note.length > 100) throw new BadRequestException('備註最多 100 字');
    const data = { kind: input.kind, receipt: input.kind === 'SICK' && Boolean(input.receipt), note: input.note?.trim() || null };
    await this.prisma.childAbsence.upsert({
      where: { child_id_date: { child_id: childId, date: asDate(date) } },
      create: { child_id: childId, date: asDate(date), created_by: userId, ...data },
      update: data,
    });
    return { ok: true };
  }

  async clearAbsence(userId: string, childId: string, date: string) {
    await this.caregiverOnly(userId, childId);
    if (!DATE.test(date)) throw new BadRequestException('日期格式要是 YYYY-MM-DD');
    await this.prisma.childAbsence.deleteMany({ where: { child_id: childId, date: asDate(date) } });
    return { ok: true };
  }

  // ---------------------------------------------------------------- the month

  /** Works out the month from the records as they are now. */
  async compute(childId: string, period: string, plan: RatePlan, extras: Extra[], cashKeys: string[], now = new Date()) {
    const dates = monthDates(period);
    const first = dates[0];
    const last = dates[dates.length - 1];
    const lookFrom = shiftDate(first, -45);
    const caregiver = await this.calendar.caregiverOf(childId);
    const calendar = await this.calendar.days(caregiver, lookFrom, last);
    const holidays = new Set(calendar.filter((d) => d.holiday).map((d) => d.date));

    // A day before for nothing, a day and a half after for a 夜托 that ends next month.
    const events = await this.prisma.careEvent.findMany({
      where: { child_id: childId, event_type: { in: ['CHECK_IN', 'CHECK_OUT'] }, current_revision_id: { not: null } },
      select: { event_type: true, current_revision_id: true },
    });
    const revisions = events.length ? await this.prisma.careEventRevision.findMany({
      where: {
        id: { in: events.map((e) => e.current_revision_id!) },
        action: { not: 'VOID' },
        occurred_at: { gte: new Date(asDate(first).getTime() - 8 * 3600_000 - 864e5), lt: new Date(asDate(last).getTime() + 2.5 * 864e5) },
      },
      select: { id: true, occurred_at: true },
    }) : [];
    const typeOf = new Map(events.map((e) => [e.current_revision_id!, e.event_type as Point['type']]));
    const points: Point[] = revisions.map((r) => ({ at: r.occurred_at, type: typeOf.get(r.id)! }));
    const { stays, warnings } = pairStays(points, dates, now);

    const absenceRows = await this.prisma.childAbsence.findMany({ where: { child_id: childId, date: { gte: asDate(lookFrom), lte: asDate(last) } } });
    const dayKey = (d: Date) => d.toISOString().slice(0, 10);
    const absences = new Map<string, AbsenceRow>(absenceRows.map((a) => [dayKey(a.date), { date: dayKey(a.date), kind: a.kind as AbsenceRow['kind'], receipt: a.receipt }]));
    const days = buildDays(dates, holidays, stays, absences);
    // A 臨托 that was absence-marked by mistake: say so rather than drop either.
    for (const d of days) if (d.absence && d.stays.length) warnings.push(`${Number(d.date.slice(5, 7))}/${Number(d.date.slice(8))} 已記錄請假，但也有到達紀錄，請確認`);

    // 假日餐食 per meal goes by the 用餐 records; a holiday stay without one is said, not guessed.
    if (plan.meals.mode === 'MONTHLY' && plan.meals.holiday_per_meal) {
      const meals = await this.prisma.careEvent.findMany({ where: { child_id: childId, event_type: 'MEAL', current_revision_id: { not: null } }, select: { current_revision_id: true } });
      const eaten = meals.length ? await this.prisma.careEventRevision.findMany({
        where: { id: { in: meals.map((e) => e.current_revision_id!) }, action: { not: 'VOID' }, occurred_at: { gte: new Date(asDate(first).getTime() - 8 * 3600_000), lt: new Date(asDate(last).getTime() + 16 * 3600_000) } },
        select: { occurred_at: true },
      }) : [];
      const count = new Map<string, number>();
      for (const r of eaten) count.set(localDate(r.occurred_at), (count.get(localDate(r.occurred_at)) || 0) + 1);
      for (const d of days) {
        d.meals = count.get(d.date) || 0;
        if (d.day_type === 'HOLIDAY' && d.stays.length && !d.meals) warnings.push(`${Number(d.date.slice(5, 7))}/${Number(d.date.slice(8))} 假日有來，但沒有用餐紀錄，因此假日餐食沒有計入帳單`);
      }
    }
    const trace: Trace = {};
    const bill = calculateMonth({
      period, plan, days,
      sick_streak_before: sickStreakBefore(plan, first, holidays, absences),
      personal_streak_before: leaveStreakBefore('PERSONAL', plan, first, holidays, absences),
      extras,
      cash_paid_keys: cashKeys,
    }, trace);
    return {
      bill,
      trace,
      warnings,
      absences: absenceRows.filter((a) => a.date.toISOString().slice(0, 7) === period).map((a) => ({ date: a.date.toISOString().slice(0, 10), kind: a.kind, receipt: a.receipt, note: a.note })),
      holidays: dates.filter((d) => holidays.has(d)),
      days: await this.dayCells(childId, dates, calendar, stays, absences),
    };
  }

  /** What the month calendar shows for each day: off or not, times at the caregiver's, leave, agreed 托育安排. */
  private async dayCells(childId: string, dates: string[], calendar: Array<{ date: string; holiday: boolean; name: string | null }>, stays: Map<string, Array<{ start: number; end: number }>>, absences: Map<string, AbsenceRow>) {
    const info = new Map(calendar.map((d) => [d.date, d]));
    const agreed = await this.prisma.careArrangement.findMany({
      where: { child_id: childId, status: 'ACCEPTED', care_date: { gte: asDate(dates[0]), lte: asDate(dates[dates.length - 1]) } },
      select: { care_date: true, kind: true, start_time: true, end_time: true },
    });
    const plans = new Map<string, Array<{ kind: string; start_time: string | null; end_time: string | null }>>();
    for (const a of agreed) {
      const k = a.care_date.toISOString().slice(0, 10);
      plans.set(k, [...(plans.get(k) || []), { kind: a.kind, start_time: a.start_time, end_time: a.end_time }]);
    }
    return dates.map((date) => {
      const c = info.get(date);
      const a = absences.get(date);
      return {
        date,
        holiday: Boolean(c?.holiday),
        holiday_name: c?.holiday ? c.name : null,
        stays: stays.get(date) || [],
        absence: a ? { kind: a.kind, receipt: a.receipt } : null,
        arrangements: plans.get(date) || [],
      };
    });
  }

  async month(userId: string, childId: string, period: string) {
    if (!PERIOD.test(period)) throw new BadRequestException('月份格式要是 YYYY-MM');
    const { side } = await this.sideOf(userId, childId);
    const child = await this.prisma.child.findUnique({ where: { id: childId }, select: { display_alias: true } });
    const planRow = await this.prisma.childRatePlan.findUnique({ where: { child_id: childId } });
    const row = await this.prisma.childBill.findUnique({ where: { child_id_period: { child_id: childId, period } } });
    const base = {
      period,
      child: { id: childId, name: child?.display_alias || '寶寶' },
      side,
      status: (row?.status || 'DRAFT') as 'DRAFT' | 'SENT' | 'CONFIRMED',
      sent_at: row?.sent_at || null,
      confirmed_at: row?.confirmed_at || null,
      paid_at: row?.paid_at || null,
      paid_method: row?.paid_method || null,
      paid_claimed_at: row?.paid_claimed_at || null,
      paid_claimed_method: row?.paid_claimed_method || null,
      lock_version: row?.lock_version || 0,
      plan: planRow ? { name: (planRow.plan as any).name as string, parent_checked_at: planRow.parent_checked_at } : null,
    };
    if (!planRow) return { ...base, bill: null, warnings: [], absences: [], holidays: [], days: [], bonuses: [], changed_since_sent: false, preview: false, queries: [], hand_check: null, subsidy: null };

    const plan = planRow.plan as unknown as RatePlan;
    const extras = ((row?.extras as unknown) as Extra[]) || [];
    const live = await this.compute(childId, period, plan, extras, row?.cash_paid_keys || []);
    const sent = row?.sent_bill as unknown as MonthBill | null;
    // Parents see what was sent; until then, a preview that may still change.
    const showSent = side === 'PARENT' && sent;
    const shown = showSent ? sent : live.bill;
    const hand = row?.hand_check as unknown as (HandCheck & { at?: string }) | null;
    const subsidy = subsidyView(await this.subsidyOf(childId), plan, shown);
    return {
      ...base,
      queries: await this.queries(childId, period, userId, side),
      // The caregiver's own sums against the records as they are now; hers alone to see.
      hand_check: side === 'CAREGIVER' && hand ? { ...reconcile(live.bill, hand, live.trace), by_type: hand.by_type || {}, at: hand.at || null } : null,
      subsidy: subsidy ? { ...subsidy, warnings: side === 'CAREGIVER' ? subsidy.warnings : [] } : null,
      bill: shown,
      warnings: side === 'CAREGIVER' ? live.warnings : [],
      absences: live.absences,
      holidays: live.holidays,
      days: live.days,
      bonuses: plan.festival_bonuses,
      changed_since_sent: Boolean(sent && row?.sent_hash !== billHash(live.bill)),
      preview: side === 'PARENT' && !sent,
    };
  }

  private async row(childId: string, period: string) {
    if (!PERIOD.test(period)) throw new BadRequestException('月份格式要是 YYYY-MM');
    return this.prisma.childBill.upsert({ where: { child_id_period: { child_id: childId, period } }, create: { child_id: childId, period }, update: {} });
  }

  async setExtras(userId: string, childId: string, period: string, extras: Extra[]) {
    await this.caregiverOnly(userId, childId);
    if (!Array.isArray(extras) || extras.length > 10) throw new BadRequestException('其他項目最多 10 個');
    const clean = extras.map((x, i) => {
      const label = String(x.label || '').trim();
      if (!label || label.length > 20) throw new BadRequestException('項目名稱要 1 到 20 字');
      const amount = x.amount === null ? null : Number(x.amount);
      if (amount !== null && !(Number.isInteger(amount) && Math.abs(amount) <= 1_000_000)) throw new BadRequestException(`${label}的金額要是整數`);
      return { key: String(x.key || `x${i}`).slice(0, 40), label, amount };
    });
    await this.row(childId, period);
    await this.prisma.childBill.update({ where: { child_id_period: { child_id: childId, period } }, data: { extras: clean as any, lock_version: { increment: 1 } } });
    return this.month(userId, childId, period);
  }

  /** A charge collected in cash on the day: shown on the bill, not due again. */
  async setCash(userId: string, childId: string, period: string, key: string, paid: boolean) {
    await this.caregiverOnly(userId, childId);
    if (!key || key.length > 60) throw new BadRequestException('項目不正確');
    const row = await this.row(childId, period);
    const keys = new Set(row.cash_paid_keys);
    if (paid) keys.add(key); else keys.delete(key);
    await this.prisma.childBill.update({ where: { id: row.id }, data: { cash_paid_keys: [...keys], lock_version: { increment: 1 } } });
    return this.month(userId, childId, period);
  }

  async send(userId: string, childId: string, period: string) {
    await this.caregiverOnly(userId, childId);
    const planRow = await this.prisma.childRatePlan.findUnique({ where: { child_id: childId } });
    if (!planRow) throw new ConflictException('請先填寫收費方式');
    const row = await this.row(childId, period);
    const live = await this.compute(childId, period, planRow.plan as unknown as RatePlan, (row.extras as unknown as Extra[]) || [], row.cash_paid_keys);
    if (live.bill.missing.length) throw new ConflictException(`還有金額沒填寫：${live.bill.missing.join('、')}`);
    const hash = billHash(live.bill);
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.childBill.updateMany({
        where: { id: row.id, lock_version: row.lock_version },
        data: { status: 'SENT', sent_bill: live.bill as any, sent_hash: hash, sent_by: userId, sent_at: new Date(), confirmed_at: null, confirmed_by: null, lock_version: { increment: 1 } },
      });
      if (res.count !== 1) throw new ConflictException('帳單剛被更新，請重新整理');
      await tx.job.createMany({
        data: [{ kind: BILL_NOTICE_KIND, dedupe_key: `bill:${row.id}:sent:${hash.slice(0, 16)}`, payload_refs: { billId: row.id, event: 'SENT', actorUserId: userId }, status: 'READY', attempts: 0, next_run_at: new Date() }],
        skipDuplicates: true,
      });
    });
    return this.month(userId, childId, period);
  }

  async confirm(userId: string, childId: string, period: string) {
    const { side } = await this.sideOf(userId, childId);
    if (side !== 'PARENT') throw new ForbiddenException('由家長確認帳單');
    const row = await this.prisma.childBill.findUnique({ where: { child_id_period: { child_id: childId, period } } });
    if (!row || row.status === 'DRAFT') throw new ConflictException('保母還沒送出這個月的帳單');
    if (row.status === 'CONFIRMED') return this.month(userId, childId, period);
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.childBill.updateMany({ where: { id: row.id, status: 'SENT', sent_hash: row.sent_hash }, data: { status: 'CONFIRMED', confirmed_by: userId, confirmed_at: new Date(), lock_version: { increment: 1 } } });
      if (res.count !== 1) throw new ConflictException('保母剛更新了帳單，請重新整理再確認');
      // Confirming the bill settles what was asked about it.
      await tx.billQuery.updateMany({ where: { child_id: childId, period, status: { not: 'CLOSED' } }, data: { status: 'CLOSED', closed_by: userId, closed_at: new Date() } });
      await tx.job.createMany({
        data: [{ kind: BILL_NOTICE_KIND, dedupe_key: `bill:${row.id}:confirmed:${(row.sent_hash || '').slice(0, 16)}`, payload_refs: { billId: row.id, event: 'CONFIRMED', actorUserId: userId }, status: 'READY', attempts: 0, next_run_at: new Date() }],
        skipDuplicates: true,
      });
    });
    return this.month(userId, childId, period);
  }

  async setPaid(userId: string, childId: string, period: string, method: 'CASH' | 'TRANSFER' | null) {
    await this.caregiverOnly(userId, childId);
    if (method !== null && method !== 'CASH' && method !== 'TRANSFER') throw new BadRequestException('請選擇現金或轉帳');
    const row = await this.row(childId, period);
    if (method && row.status === 'DRAFT') throw new ConflictException('帳單送出後才能記收款');
    await this.prisma.$transaction(async (tx) => {
      await tx.childBill.update({ where: { id: row.id }, data: { paid_at: method ? new Date() : null, paid_method: method, lock_version: { increment: 1 } } });
      // The parents hear that the money arrived.
      if (method && !row.paid_at) await tx.job.createMany({
        data: [{ kind: BILL_NOTICE_KIND, dedupe_key: `bill:${row.id}:paid:${(row.sent_hash || '').slice(0, 16)}`, payload_refs: { billId: row.id, event: 'PAID', actorUserId: userId }, status: 'READY', attempts: 0, next_run_at: new Date() }],
        skipDuplicates: true,
      });
    });
    return this.month(userId, childId, period);
  }

  /** A parent says they paid. The caregiver is told and records the payment once it arrives. */
  async claimPaid(userId: string, childId: string, period: string, method: 'CASH' | 'TRANSFER') {
    const { side } = await this.sideOf(userId, childId);
    if (side !== 'PARENT') throw new ForbiddenException('由家長告訴保母已付款');
    if (method !== 'CASH' && method !== 'TRANSFER') throw new BadRequestException('請選擇現金或轉帳');
    const row = await this.prisma.childBill.findUnique({ where: { child_id_period: { child_id: childId, period } } });
    if (!row || row.status === 'DRAFT') throw new ConflictException('保母還沒送出這個月的帳單');
    if (row.paid_at) return this.month(userId, childId, period);
    await this.prisma.$transaction(async (tx) => {
      await tx.childBill.update({ where: { id: row.id }, data: { paid_claimed_at: new Date(), paid_claimed_method: method } });
      await tx.job.createMany({
        data: [{ kind: BILL_NOTICE_KIND, dedupe_key: `bill:${row.id}:claimed:${(row.sent_hash || '').slice(0, 16)}:${method}`, payload_refs: { billId: row.id, event: 'PAID_CLAIMED', actorUserId: userId, method }, status: 'READY', attempts: 0, next_run_at: new Date() }],
        skipDuplicates: true,
      });
    });
    return this.month(userId, childId, period);
  }

  /** The bill as a parent would see it, for the PDF. */
  async forPdf(userId: string, childId: string, period: string) {
    const m = await this.month(userId, childId, period);
    if (!m.bill) throw new ConflictException('保母還沒填寫收費方式');
    return m;
  }

  templates(): Record<Template, RatePlan> { return RATE_PLAN_TEMPLATES; }

  // ---------------------------------------------------------------- questions about a line

  private async queries(childId: string, period: string, userId: string, side: Side) {
    const rows = await this.prisma.billQuery.findMany({ where: { child_id: childId, period }, orderBy: { asked_at: 'asc' } });
    return rows.map((q) => ({
      id: q.id, line_key: q.line_key, line_label: q.line_label, line_amount: q.line_amount,
      question: q.question, asked_at: q.asked_at, answer: q.answer, answered_at: q.answered_at, status: q.status as 'OPEN' | 'ANSWERED' | 'CLOSED',
      can_answer: side === 'CAREGIVER' && q.status !== 'CLOSED',
      can_close: side === 'PARENT' && q.status !== 'CLOSED',
      mine: q.asked_by === userId,
    }));
  }

  private queryJob(tx: any, billId: string, queryId: string, event: 'QUERY' | 'ANSWER', actorUserId: string, stamp: number) {
    return tx.job.createMany({
      data: [{ kind: BILL_NOTICE_KIND, dedupe_key: `bill:${billId}:${event.toLowerCase()}:${queryId}:${stamp}`, payload_refs: { billId, event, actorUserId, queryId }, status: 'READY', attempts: 0, next_run_at: new Date() }],
      skipDuplicates: true,
    });
  }

  /** A parent asks about one line of the bill that was sent. The caregiver is told. */
  async askQuery(userId: string, childId: string, period: string, lineKey: string, question: string) {
    const { side } = await this.sideOf(userId, childId);
    if (side !== 'PARENT') throw new ForbiddenException('由家長提出疑問');
    const text = (question || '').trim();
    if (!text || text.length > 200) throw new BadRequestException('請寫下疑問，最多 200 字');
    const row = await this.prisma.childBill.findUnique({ where: { child_id_period: { child_id: childId, period } } });
    if (!row || row.status === 'DRAFT') throw new ConflictException('保母還沒送出這個月的帳單');
    if (row.status === 'CONFIRMED') throw new ConflictException('這個月的帳單已經確認了，有問題請直接跟保母說');
    const line = (row.sent_bill as unknown as MonthBill).lines.find((l) => l.key === lineKey);
    if (!line) throw new NotFoundException('帳單上沒有這一筆');
    if (await this.prisma.billQuery.count({ where: { child_id: childId, period, line_key: lineKey, status: 'OPEN' } })) throw new ConflictException('這一筆已經詢問過了，等保母回覆');
    await this.prisma.$transaction(async (tx) => {
      const q = await tx.billQuery.create({ data: { child_id: childId, period, line_key: lineKey, line_label: line.label, line_amount: line.amount, question: text, asked_by: userId } });
      await this.queryJob(tx, row.id, q.id, 'QUERY', userId, q.asked_at.getTime());
    });
    return this.month(userId, childId, period);
  }

  /** The caregiver answers; changing the records and sending the bill again is done as usual. */
  async answerQuery(userId: string, childId: string, period: string, queryId: string, answer: string) {
    await this.caregiverOnly(userId, childId);
    const text = (answer || '').trim();
    if (!text || text.length > 200) throw new BadRequestException('請寫下回覆，最多 200 字');
    const q = await this.prisma.billQuery.findFirst({ where: { id: queryId, child_id: childId, period } });
    if (!q) throw new NotFoundException('找不到這個疑問');
    if (q.status === 'CLOSED') throw new ConflictException('這個疑問已經結束了');
    const row = await this.row(childId, period);
    const at = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.billQuery.update({ where: { id: q.id }, data: { answer: text, answered_by: userId, answered_at: at, status: 'ANSWERED' } });
      await this.queryJob(tx, row.id, q.id, 'ANSWER', userId, at.getTime());
    });
    return this.month(userId, childId, period);
  }

  /** The parent says the question is settled. */
  async closeQuery(userId: string, childId: string, period: string, queryId: string) {
    const { side } = await this.sideOf(userId, childId);
    if (side !== 'PARENT') throw new ForbiddenException('由家長結束疑問');
    const res = await this.prisma.billQuery.updateMany({ where: { id: queryId, child_id: childId, period, status: { not: 'CLOSED' } }, data: { status: 'CLOSED', closed_by: userId, closed_at: new Date() } });
    if (!res.count) throw new NotFoundException('找不到這個疑問');
    return this.month(userId, childId, period);
  }

  // ---------------------------------------------------------------- the caregiver's own sums

  async setHandCheck(userId: string, childId: string, period: string, hand: HandCheck | null) {
    await this.caregiverOnly(userId, childId);
    if (hand !== null) {
      const problems = validateHandCheck(hand);
      if (problems.length) throw new BadRequestException(problems.join('、'));
    }
    const row = await this.row(childId, period);
    const clean = hand && { total: hand.total, by_type: hand.by_type || {}, at: new Date().toISOString() };
    await this.prisma.childBill.update({ where: { id: row.id }, data: { hand_check: clean === null ? Prisma.DbNull : (clean as any) } });
    return this.month(userId, childId, period);
  }

  // ---------------------------------------------------------------- 準公共補助

  private async subsidyOf(childId: string): Promise<SubsidyConfig> {
    const r = await this.prisma.childSubsidy.findUnique({ where: { child_id: childId } });
    return r ? { quasi_public: r.quasi_public, category: r.category as SubsidyConfig['category'], birth_order: r.birth_order, amount: r.amount, fee_cap: r.fee_cap } : DEFAULT_SUBSIDY;
  }

  async getSubsidy(userId: string, childId: string) {
    const { side } = await this.sideOf(userId, childId);
    const config = await this.subsidyOf(childId);
    return { config: side === 'CAREGIVER' ? config : { ...config, fee_cap: null }, can_edit: side === 'CAREGIVER', table: SUBSIDY_TABLE, source: SUBSIDY_SOURCE };
  }

  async setSubsidy(userId: string, childId: string, config: SubsidyConfig) {
    await this.caregiverOnly(userId, childId);
    const problems = validateSubsidy(config);
    if (problems.length) throw new BadRequestException(problems.join('、'));
    const data = { quasi_public: config.quasi_public, category: config.category, birth_order: config.birth_order, amount: config.amount, fee_cap: config.fee_cap, updated_by: userId };
    await this.prisma.childSubsidy.upsert({ where: { child_id: childId }, create: { child_id: childId, ...data }, update: data });
    return this.getSubsidy(userId, childId);
  }

  // ---------------------------------------------------------------- 試算

  /**
   * A likely month before there are any records: the plan (the caregiver may try one she has not
   * saved), a few counts, and that month's real calendar.
   */
  async estimate(userId: string, childId: string, input: { plan?: RatePlan; scenario: Scenario; period?: string }) {
    const { side } = await this.sideOf(userId, childId);
    const saved = await this.prisma.childRatePlan.findUnique({ where: { child_id: childId } });
    const plan = side === 'CAREGIVER' && input.plan ? input.plan : (saved?.plan as unknown as RatePlan | undefined);
    if (!plan) throw new ConflictException('保母還沒填寫收費方式');
    const problems = [...validateRatePlan(plan), ...validateScenario(input.scenario)];
    if (problems.length) throw new BadRequestException(problems.join('、'));
    const next = new Date(Date.now() + 8 * 3600_000);
    next.setUTCMonth(next.getUTCMonth() + 1, 1);
    const period = input.period || next.toISOString().slice(0, 7);
    if (!PERIOD.test(period)) throw new BadRequestException('月份格式要是 YYYY-MM');
    const dates = monthDates(period);
    const calendar = await this.calendar.days(await this.calendar.caregiverOf(childId), dates[0], dates[dates.length - 1]);
    const holidays = new Set(calendar.filter((d) => d.holiday).map((d) => d.date));
    const e = estimateDays(plan, dates, holidays, input.scenario);
    const bill = calculateMonth({ period, plan, days: e.days });
    const subsidy = subsidyView(await this.subsidyOf(childId), plan, bill);
    return { period, bill, regular_days: e.regular_days, holidays: holidays.size, left_out: e.left_out, subsidy: subsidy ? { ...subsidy, warnings: side === 'CAREGIVER' ? subsidy.warnings : [] } : null };
  }
}
