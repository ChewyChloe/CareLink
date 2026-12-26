import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { CalendarService } from '../calendar/calendar.service';
import { RATE_PLAN_TEMPLATES } from '../billing/rate-plan';
import { BillNoticeWorker } from '../jobs/bill-notice.worker';
import { BILL_NOTICE_KIND, BillsService } from './bills.service';
import { renderBillPdf } from './bill-pdf';

describe('帳單 (live PostgreSQL)', () => {
  jest.setTimeout(60000);
  const prisma = new PrismaService();
  const calendar = new CalendarService(prisma);
  const bills = new BillsService(prisma, calendar);
  const pushes: Array<{ to: string; alt: string; flex: any }> = [];
  const worker = new BillNoticeWorker(prisma, { pushFlexMessage: async (to: string, alt: string, flex: any) => { pushes.push({ to, alt, flex }); return true; } } as any);
  const run = crypto.randomUUID().slice(0, 8);
  const ids = { caregiver: crypto.randomUUID(), mom: crypto.randomUUID(), stranger: crypto.randomUUID(), child: crypto.randomUUID(), rel: crypto.randomUUID() };
  const P = '2026-12';
  const plan = structuredClone(RATE_PLAN_TEMPLATES.NEW_BABY);
  plan.sick_leave.daily_fee = 900;

  const record = async (type: 'CHECK_IN' | 'CHECK_OUT', local: string) => {
    const e = await prisma.careEvent.create({ data: { child_id: ids.child, relationship_id: ids.rel, event_type: type, created_by: ids.caregiver } });
    const r = await prisma.careEventRevision.create({ data: { care_event_id: e.id, revision_no: 1, occurred_at: new Date(`${local}+08:00`), payload: {}, action: 'RECORD', confirmed_by: ids.caregiver } });
    await prisma.careEvent.update({ where: { id: e.id }, data: { current_revision_id: r.id } });
  };
  const jobs = () => prisma.job.findMany({ where: { kind: BILL_NOTICE_KIND, payload_refs: { path: ['billId'], not: '' } } }).then((js) => js.filter((j) => (j.payload_refs as any).actorUserId && [ids.caregiver, ids.mom].includes((j.payload_refs as any).actorUserId)));

  beforeAll(async () => {
    await prisma.$connect();
    for (const k of ['caregiver', 'mom', 'stranger'] as const) await prisma.user.create({ data: { id: ids[k], line_provider_id: 'bill-test', line_sub: `bill-${run}-${k}`, status: 'ACTIVE' } });
    await prisma.child.create({ data: { id: ids.child, display_alias: '湯圓', created_by: ids.caregiver } });
    await prisma.careRelationship.create({ data: { id: ids.rel, child_id: ids.child, caregiver_user_id: ids.caregiver, starts_at: new Date('2026-01-01T00:00:00Z') } });
    await prisma.accessGrant.createMany({ data: [
      { user_id: ids.caregiver, child_id: ids.child, relationship_id: ids.rel, role: 'CAREGIVER', scopes: ['CARE_READ', 'CARE_WRITE'] },
      { user_id: ids.mom, child_id: ids.child, relationship_id: ids.rel, role: 'GUARDIAN', scopes: ['CARE_READ'] },
    ] });
    // 12/25 off whatever the synced calendar says, so the test does not depend on it.
    await calendar.setOverride(ids.caregiver, '2026-12-25', true, '行憲紀念日');
    await record('CHECK_IN', '2026-12-01T08:00:00'); await record('CHECK_OUT', '2026-12-01T18:31:00'); // 延托 31 分
    await record('CHECK_IN', '2026-12-05T09:00:00'); await record('CHECK_OUT', '2026-12-05T13:00:00'); // Saturday: 假日臨托 4 小時
    await record('CHECK_IN', '2026-12-03T08:00:00'); // no pickup recorded
  });

  afterAll(async () => {
    const bill = await prisma.childBill.findMany({ where: { child_id: ids.child } });
    await prisma.job.deleteMany({ where: { kind: BILL_NOTICE_KIND, OR: bill.map((b) => ({ dedupe_key: { startsWith: `bill:${b.id}:` } })) } });
    await prisma.childBill.deleteMany({ where: { child_id: ids.child } });
    await prisma.childAbsence.deleteMany({ where: { child_id: ids.child } });
    await prisma.childRatePlan.deleteMany({ where: { child_id: ids.child } });
    const events = await prisma.careEvent.findMany({ where: { child_id: ids.child }, select: { id: true } });
    await prisma.careEvent.updateMany({ where: { child_id: ids.child }, data: { current_revision_id: null } });
    await prisma.careEventRevision.deleteMany({ where: { care_event_id: { in: events.map((e) => e.id) } } });
    await prisma.careEvent.deleteMany({ where: { child_id: ids.child } });
    await prisma.holidayOverride.deleteMany({ where: { caregiver_user_id: ids.caregiver } });
    await prisma.accessGrant.deleteMany({ where: { child_id: ids.child } });
    await prisma.careRelationship.deleteMany({ where: { child_id: ids.child } });
    await prisma.child.delete({ where: { id: ids.child } });
    await prisma.user.deleteMany({ where: { id: { in: [ids.caregiver, ids.mom, ids.stranger] } } });
    await prisma.$disconnect();
  });

  it('asks for the rate plan first; only the caregiver writes it and the parent checks it against the paper', async () => {
    expect((await bills.month(ids.caregiver, ids.child, P)).bill).toBeNull();
    await expect(bills.savePlan(ids.mom, ids.child, 'NEW_BABY', plan)).rejects.toThrow('只有保母');
    await expect(bills.savePlan(ids.caregiver, ids.child, 'NEW_BABY', { ...plan, unit_minutes: 7 })).rejects.toThrow('計費單位');
    await bills.savePlan(ids.caregiver, ids.child, 'NEW_BABY', plan);
    expect((await bills.getPlan(ids.mom, ids.child)).can_check).toBe(true);
    expect((await bills.checkPlan(ids.mom, ids.child)).parent_checked_at).toBeTruthy();
    // the same plan saved again keeps the check; a changed price asks again
    await bills.savePlan(ids.caregiver, ids.child, 'NEW_BABY', plan);
    expect((await bills.getPlan(ids.mom, ids.child)).parent_checked_at).toBeTruthy();
    await bills.savePlan(ids.caregiver, ids.child, 'NEW_BABY', { ...plan, overtime_hourly: 200 });
    expect((await bills.getPlan(ids.mom, ids.child)).parent_checked_at).toBeNull();
    await bills.savePlan(ids.caregiver, ids.child, 'NEW_BABY', plan);
    await expect(bills.getPlan(ids.stranger, ids.child)).rejects.toThrow('沒有這個孩子的照護權限');
  });

  it('works the month out from 到達 / 離開, the calendar and sick leave', async () => {
    for (const d of ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17']) await bills.setAbsence(ids.caregiver, ids.child, d, { kind: 'SICK', receipt: true });
    await expect(bills.setAbsence(ids.mom, ids.child, '2026-12-18', { kind: 'PERSONAL' })).rejects.toThrow('只有保母');
    const m = await bills.month(ids.caregiver, ids.child, P);
    const by = Object.fromEntries(m.bill!.lines.map((l) => [l.key, l.amount]));
    expect(by).toMatchObject({ BASE: 19000, 'OVERTIME:2026-12-01': 196, 'TEMP:2026-12-05': 800, 'MEAL:WORKDAY': 200, 'MEAL:HOLIDAY': 200, SICK_REFUND: -450 });
    expect(m.bill!.amount_due).toBe(19000 + 196 + 800 + 400 - 450);
    expect(m.warnings).toEqual(['12/3 有到達，但沒有記錄離開時間，這次沒有計入帳單']);
    expect(m.holidays).toContain('2026-12-25');
    expect(m.absences).toHaveLength(4);
    // the month calendar: one cell per day
    expect(m.days).toHaveLength(31);
    const cell = (d: string) => m.days.find((x) => x.date === d)!;
    expect(cell('2026-12-01').stays).toEqual([{ start: 480, end: 18 * 60 + 31 }]);
    expect(cell('2026-12-05').holiday).toBe(true);
    expect(cell('2026-12-14').absence).toEqual({ kind: 'SICK', receipt: true });
    expect(cell('2026-12-25')).toMatchObject({ holiday: true, stays: [] });
  });

  it('festival bonus and cash: a missing amount blocks sending; cash paid is not due again', async () => {
    await bills.setExtras(ids.caregiver, ids.child, P, [{ key: 'spring', label: '春節禮金', amount: null }]);
    await expect(bills.send(ids.caregiver, ids.child, P)).rejects.toThrow('還有金額沒填寫：春節禮金');
    await bills.setExtras(ids.caregiver, ids.child, P, [{ key: 'spring', label: '春節禮金', amount: 1000 }]);
    const m = await bills.setCash(ids.caregiver, ids.child, P, 'TEMP:2026-12-05', true);
    expect(m.bill!.cash_paid_total).toBe(800);
    expect(m.bill!.amount_due).toBe(20946 - 800);
    await expect(bills.setCash(ids.mom, ids.child, P, 'BASE', true)).rejects.toThrow('只有保母');
  });

  it('parents see a preview, then what was sent; they confirm; both sides are told on LINE without amounts', async () => {
    expect((await bills.month(ids.mom, ids.child, P)).preview).toBe(true);
    await expect(bills.confirm(ids.mom, ids.child, P)).rejects.toThrow('還沒送出');
    await expect(bills.setPaid(ids.caregiver, ids.child, P, 'CASH')).rejects.toThrow('送出後');
    const sent = await bills.send(ids.caregiver, ids.child, P);
    expect(sent.status).toBe('SENT');

    // a change after sending: the caregiver sees it, the parent still sees what was sent
    await bills.setCash(ids.caregiver, ids.child, P, 'OVERTIME:2026-12-01', true);
    expect((await bills.month(ids.caregiver, ids.child, P)).changed_since_sent).toBe(true);
    const mom = await bills.month(ids.mom, ids.child, P);
    expect(mom.preview).toBe(false);
    expect(mom.bill!.amount_due).toBe(20146);
    await bills.setCash(ids.caregiver, ids.child, P, 'OVERTIME:2026-12-01', false);

    pushes.length = 0;
    for (const j of await jobs()) await worker.processJob(j.id);
    expect(pushes.map((p) => p.to)).toEqual([`bill-${run}-mom`]);
    expect(pushes[0].alt).toContain('12 月的帳單好了');
    expect(JSON.stringify(pushes[0].flex)).not.toMatch(/NT\$|20,?146|元/);

    expect((await bills.confirm(ids.mom, ids.child, P)).status).toBe('CONFIRMED');
    pushes.length = 0;
    for (const j of await jobs()) await worker.processJob(j.id);
    expect(pushes.map((p) => p.to)).toEqual([`bill-${run}-caregiver`]);

    const paid = await bills.setPaid(ids.caregiver, ids.child, P, 'TRANSFER');
    expect(paid.paid_method).toBe('TRANSFER');
    expect((await bills.setPaid(ids.caregiver, ids.child, P, null)).paid_at).toBeNull();
  });

  it('renders the bill as a PDF in 粉圓', async () => {
    const m = await bills.forPdf(ids.mom, ids.child, P);
    const pdf = await renderBillPdf({ childName: m.child.name, period: P, bill: m.bill!, status: m.status, sentAt: m.sent_at, confirmedAt: m.confirmed_at, paidAt: m.paid_at, paidMethod: m.paid_method, days: m.days });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeLessThan(400_000); // the font is cut down to the characters used
    expect(pdf.toString('latin1')).toContain('Huninn');
  });
});
