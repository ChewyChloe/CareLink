import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { CalendarService } from '../calendar/calendar.service';
import { BillsService } from '../bills/bills.service';
import { TimelineService } from '../care/timeline.service';
import { RATE_PLAN_TEMPLATES } from '../billing/rate-plan';
import { CARE_REMINDER_KIND, CareReminderWorker } from '../jobs/care-reminder.worker';
import { eveningPickup } from '../jobs/extraction.worker';
import { PickupService } from './pickup.service';
import { overtimeMinutes, pickupAskCard, pickupDoneCard, MAX_ASKS } from './pickup-check';

const at = (date: string, hm: string) => new Date(`${date}T${hm}:00+08:00`);
const plan = RATE_PLAN_TEMPLATES.NEW_BABY; // regular day ends 18:00, Mon–Fri
const FRI = '2031-01-10', SAT = '2031-01-11';

describe('late pickup rules (pure)', () => {
  it('only a pickup after the regular day on a regular care day is 延托', () => {
    expect(overtimeMinutes(plan, FRI, false, '19:30')).toBe(90);
    expect(overtimeMinutes(plan, FRI, false, '17:30')).toBe(0);
    expect(overtimeMinutes(plan, FRI, true, '19:30')).toBe(0); // a holiday: that is 臨托
    expect(overtimeMinutes(plan, SAT, false, '19:30')).toBe(0);
    expect(overtimeMinutes({ ...plan, monthly: { ...plan.monthly, amount: null } }, FRI, false, '19:30')).toBe(0);
    expect(overtimeMinutes(null, FRI, false, '19:30')).toBe(0);
  });

  it('"7 點半才到" said in the afternoon is 19:30; a time still ahead is kept', () => {
    expect(eveningPickup(at(FRI, '07:30').toISOString(), at(FRI, '14:00'))).toBe(at(FRI, '19:30').toISOString());
    expect(eveningPickup(at(FRI, '19:30').toISOString(), at(FRI, '14:00'))).toBe(at(FRI, '19:30').toISOString());
    expect(eveningPickup(at(FRI, '08:30').toISOString(), at(FRI, '06:50'))).toBe(at(FRI, '08:30').toISOString());
    expect(eveningPickup(null, at(FRI, '14:00'))).toBeNull();
  });

  it('the cards carry the answers as postbacks and no prices', () => {
    const ask = pickupAskCard({ eventId: 'e1', child: '湯圓', pickup: '19:30', scheduleEnd: '18:00', overtime: 90, round: 1, assetBase: null });
    const json = JSON.stringify(ask.flex);
    expect(json).toContain('action=pickup_done&event=e1');
    expect(json).toContain('action=pickup_later&event=e1&round=1');
    expect(json).toContain('晚 1 小時 30 分');
    expect(json).not.toMatch(/\$|元|NT/);
    expect(JSON.stringify(pickupAskCard({ eventId: 'e1', child: '湯圓', pickup: '19:30', scheduleEnd: '18:00', overtime: 90, round: MAX_ASKS, assetBase: null }).flex)).not.toContain('pickup_later');
    const done = JSON.stringify(pickupDoneCard({ child: '湯圓', time: '19:30', overtime: 90, month: 1, cash: { childId: 'c', period: '2031-01', key: `OVERTIME:${FRI}` }, appUrl: null, assetBase: null }).flex);
    expect(done).toContain(`action=pickup_cash&child=c&period=2031-01&key=OVERTIME:${FRI}`);
    expect(done).toContain('已算進 1 月帳單');
    expect(done).not.toMatch(/\$|元|NT/);
  });
});

describe('PickupService (live PostgreSQL)', () => {
  jest.setTimeout(30000);
  const prisma = new PrismaService();
  const run = crypto.randomUUID().slice(0, 8);
  const calendar = new CalendarService(prisma);
  const bills = new BillsService(prisma, calendar);
  const pickups = new PickupService(prisma, new TimelineService(prisma), bills, calendar);
  const pushed: Array<{ to: string; alt: string }> = [];
  const line: any = { pushFlexMessage: async (to: string, alt: string) => { pushed.push({ to, alt }); return true; } };
  const worker = new CareReminderWorker(prisma, calendar, line, pickups);
  let caregiver: any, mom: any, child: any, rel: any, planned: string;

  const record = async (type: string, when: Date, by: string) => {
    const ev = await prisma.careEvent.create({ data: { child_id: child.id, relationship_id: rel.id, event_type: type, created_by: by } });
    const r = await prisma.careEventRevision.create({ data: { care_event_id: ev.id, revision_no: 1, occurred_at: when, payload: type === 'PLANNED_PICKUP' ? { temporal_status: 'PLANNED' } : {}, action: 'RECORD', confirmed_by: by } });
    await prisma.careEvent.update({ where: { id: ev.id }, data: { current_revision_id: r.id } });
    return ev.id;
  };
  const jobs = () => prisma.job.findMany({ where: { kind: CARE_REMINDER_KIND, dedupe_key: { startsWith: `PICKUP_CHECK:${planned}` } }, orderBy: { dedupe_key: 'asc' } });

  beforeAll(async () => {
    process.env.VITE_LIFF_ID = 'mini-123';
    await prisma.$connect();
    caregiver = await prisma.user.create({ data: { line_provider_id: 'ci', line_sub: `Ucare${run}` } });
    mom = await prisma.user.create({ data: { line_provider_id: 'ci', line_sub: `Umom${run}` } });
    child = await prisma.child.create({ data: { display_alias: '湯圓', created_by: caregiver.id } });
    rel = await prisma.careRelationship.create({ data: { child_id: child.id, caregiver_user_id: caregiver.id, starts_at: new Date('2030-01-01'), status: 'ACTIVE' } });
    await prisma.accessGrant.create({ data: { user_id: caregiver.id, child_id: child.id, relationship_id: rel.id, role: 'CAREGIVER', scopes: ['CARE_READ', 'CARE_WRITE'] } });
    await prisma.accessGrant.create({ data: { user_id: mom.id, child_id: child.id, relationship_id: rel.id, role: 'GUARDIAN', scopes: ['CARE_READ'] } });
    await prisma.childRatePlan.create({ data: { child_id: child.id, template: 'NEW_BABY', plan: plan as any, updated_by: caregiver.id } });
    await record('CHECK_IN', at(FRI, '08:30'), caregiver.id);
    planned = await record('PLANNED_PICKUP', at(FRI, '19:30'), mom.id);
  });

  afterAll(async () => {
    await prisma.job.deleteMany({ where: { kind: CARE_REMINDER_KIND, dedupe_key: { startsWith: `PICKUP_CHECK:${planned}` } } });
    await prisma.childBill.deleteMany({ where: { child_id: child.id } });
    await prisma.childRatePlan.deleteMany({ where: { child_id: child.id } });
    const ev = await prisma.careEvent.findMany({ where: { child_id: child.id }, select: { id: true } });
    await prisma.careEventRevision.deleteMany({ where: { care_event_id: { in: ev.map((e) => e.id) } } });
    await prisma.careEvent.updateMany({ where: { child_id: child.id }, data: { attendance_session_id: null } });
    await prisma.attendanceSession.deleteMany({ where: { relationship_id: rel.id } });
    await prisma.careEvent.deleteMany({ where: { child_id: child.id } });
    await prisma.auditLog.deleteMany({ where: { actor_user_id: { in: [caregiver.id, mom.id] } } });
    await prisma.accessGrant.deleteMany({ where: { child_id: child.id } });
    await prisma.careRelationship.deleteMany({ where: { child_id: child.id } });
    await prisma.child.delete({ where: { id: child.id } });
    await prisma.user.deleteMany({ where: { id: { in: [caregiver.id, mom.id] } } });
    await prisma.$disconnect();
  });

  it('at the time the parent gave, the caregiver alone is asked, once', async () => {
    await worker.scan(at(FRI, '19:20'));
    expect(await jobs()).toHaveLength(0);
    await worker.scan(at(FRI, '19:31'));
    await worker.scan(at(FRI, '19:32'));
    const [job] = await jobs();
    expect(job).toBeDefined();
    expect(await jobs()).toHaveLength(1);
    const res = await worker.processJob(job.id, at(FRI, '19:31'));
    expect(res.status).toBe('SUCCEEDED');
    expect(pushed).toEqual([{ to: caregiver.line_sub, alt: '湯圓今天約 19:30 接，接走了嗎？' }]);
  });

  it('還沒 asks again 20 minutes later; a parent cannot answer', async () => {
    await expect(pickups.askLater(mom.id, planned, 1)).rejects.toThrow('只有保母');
    await pickups.askLater(caregiver.id, planned, 1, at(FRI, '19:31'));
    const second = (await jobs())[1];
    expect(second.dedupe_key).toBe(`PICKUP_CHECK:${planned}:2`);
    expect(second.next_run_at.toISOString()).toBe(at(FRI, '19:51').toISOString());
  });

  it('已接走 records the 離開 at that time once, and the 延托 is on the bill; 已收現金 marks it paid', async () => {
    await expect(pickups.pickedUp(mom.id, planned)).rejects.toThrow('只有保母');
    const r = await pickups.pickedUp(caregiver.id, planned);
    expect(r).toMatchObject({ time: '19:30', overtime: 90, cash: { childId: child.id, period: '2031-01', key: `OVERTIME:${FRI}` } });
    await pickups.pickedUp(caregiver.id, planned);
    expect(await prisma.careEvent.count({ where: { child_id: child.id, event_type: 'CHECK_OUT' } })).toBe(1);

    let month = await bills.month(caregiver.id, child.id, '2031-01');
    const line = month.bill!.lines.find((l) => l.key === `OVERTIME:${FRI}`)!;
    expect(line).toMatchObject({ type: 'OVERTIME', amount: 294, cash_paid: false }); // 3 half hours at 196/hr
    await pickups.paidInCash(caregiver.id, child.id, '2031-01', `OVERTIME:${FRI}`);
    month = await bills.month(caregiver.id, child.id, '2031-01');
    expect(month.bill!.lines.find((l) => l.key === `OVERTIME:${FRI}`)!.cash_paid).toBe(true);
    await expect(pickups.paidInCash(caregiver.id, child.id, '2031-01', 'BASE')).rejects.toThrow('延托');

    // Once picked up, a later ask is dropped instead of sent.
    pushed.length = 0;
    const second = (await jobs())[1];
    await prisma.job.update({ where: { id: second.id }, data: { next_run_at: new Date(0) } });
    expect((await worker.processJob(second.id, at(FRI, '19:51'))).reason).toBe('picked up');
    expect(pushed).toEqual([]);
  });
});
