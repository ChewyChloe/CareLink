import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { CARE_REMINDER_KIND, CareReminderWorker } from './care-reminder.worker';
import { CalendarService } from '../calendar/calendar.service';

const at = (date: string, hm: string) => new Date(`${date}T${hm}:00+08:00`);
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

describe('CareReminderWorker (live PostgreSQL)', () => {
  jest.setTimeout(30000);
  const prisma = new PrismaService();
  const run = crypto.randomUUID().slice(0, 8);
  const pushed: Array<{ to: string; alt: string }> = [];
  const line: any = { pushFlexMessage: async (to: string, alt: string) => { pushed.push({ to, alt }); return true; } };
  const calendar = new CalendarService(prisma);
  const worker = new CareReminderWorker(prisma, calendar, line);
  // Dates far ahead so other data never matches: a Friday and the Saturday after it.
  let friday = '2031-01-03';
  while (new Date(`${friday}T00:00:00Z`).getUTCDay() !== 5) friday = addDays(friday, 1);
  const saturday = addDays(friday, 1);
  let caregiver: any, mom: any, child: any, rel: any;
  const users: string[] = [];
  const arrangements: string[] = [];

  const arrange = async (date: string, kind: string, start: string | null, end: string | null, status = 'ACCEPTED') => {
    const a = await prisma.careArrangement.create({ data: {
      child_id: child.id, care_date: new Date(`${date}T00:00:00Z`), kind, start_time: start, end_time: end,
      requested_by: mom.id, requested_role: 'GUARDIAN', status,
    } });
    arrangements.push(a.id); return a;
  };
  const jobFor = (type: string, id: string) => prisma.job.findUnique({ where: { kind_dedupe_key: { kind: CARE_REMINDER_KIND, dedupe_key: `${type}:${id}` } } });

  beforeAll(async () => {
    process.env.LINE_MINI_APP_CHANNEL_ID = 'mini-123';
    await prisma.$connect();
    for (const name of ['care', 'mom']) users.push((await prisma.user.create({ data: { line_provider_id: 'ci', line_sub: `U${name}${run}` } })).id);
    [caregiver, mom] = await prisma.user.findMany({ where: { id: { in: users } }, orderBy: { line_sub: 'asc' } }).then((u) => [u.find((x) => x.line_sub.startsWith('Ucare')), u.find((x) => x.line_sub.startsWith('Umom'))]);
    child = await prisma.child.create({ data: { display_alias: '湯圓', created_by: caregiver.id } });
    rel = await prisma.careRelationship.create({ data: { child_id: child.id, caregiver_user_id: caregiver.id, starts_at: new Date() } });
    await prisma.accessGrant.create({ data: { user_id: caregiver.id, child_id: child.id, relationship_id: rel.id, role: 'CAREGIVER', scopes: ['CARE_READ'] } });
    await prisma.accessGrant.create({ data: { user_id: mom.id, child_id: child.id, relationship_id: rel.id, role: 'GUARDIAN', scopes: ['CARE_READ'] } });
  });
  beforeEach(() => { pushed.length = 0; });

  afterAll(async () => {
    await prisma.disasterClosure.deleteMany({ where: { date: { gte: new Date(`${friday}T00:00:00Z`), lte: new Date(`${addDays(friday, 14)}T00:00:00Z`) } } });
    await prisma.holidayOverride.deleteMany({ where: { caregiver_user_id: caregiver.id } });
    await prisma.job.deleteMany({ where: { kind: CARE_REMINDER_KIND, dedupe_key: { in: arrangements.flatMap((id) => [`LATE_PICKUP:${id}`, `HOLIDAY_EVE:${id}`]) } } });
    const ev = await prisma.careEvent.findMany({ where: { child_id: child.id }, select: { id: true } });
    await prisma.careEventRevision.deleteMany({ where: { care_event_id: { in: ev.map((e) => e.id) } } });
    await prisma.careEvent.deleteMany({ where: { child_id: child.id } });
    await prisma.careArrangement.deleteMany({ where: { child_id: child.id } });
    await prisma.accessGrant.deleteMany({ where: { child_id: child.id } });
    await prisma.careRelationship.deleteMany({ where: { child_id: child.id } });
    await prisma.child.delete({ where: { id: child.id } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  });

  it('with no calendar row, weekends count as days off', async () => {
    expect(await calendar.isHoliday(caregiver.id, saturday)).toBe(true);
    expect(await calendar.isHoliday(caregiver.id, friday)).toBe(false);
  });

  it('reminds the parents once, 20 minutes after the agreed pickup time', async () => {
    const a = await arrange(friday, 'TEMP', '09:00', '17:30');
    await worker.scan(at(friday, '17:45'));
    expect(await jobFor('LATE_PICKUP', a.id)).toBeNull();
    await worker.scan(at(friday, '17:52'));
    await worker.scan(at(friday, '17:53')); // scanned again: still one
    const job = await jobFor('LATE_PICKUP', a.id);
    const res = await worker.processJob(job!.id, at(friday, '17:53'));
    expect(res.status).toBe('SUCCEEDED');
    expect(pushed.map((p) => p.to)).toEqual([mom.line_sub]);
    expect(pushed[0].alt).toBe('湯圓還在保母家，17:30，約好的接回時間，現在 17:53，過了 23 分鐘');
    expect(pushed[0].alt).not.toMatch(/遲到|NT\$|元/);
  });

  it('says nothing once the child has gone home', async () => {
    const a = await arrange(friday, 'OVERTIME', null, '19:00');
    const e = await prisma.careEvent.create({ data: { child_id: child.id, relationship_id: rel.id, event_type: 'CHECK_OUT', created_by: caregiver.id } });
    const r = await prisma.careEventRevision.create({ data: { care_event_id: e.id, revision_no: 1, occurred_at: at(friday, '19:10'), payload: {}, action: 'RECORD', confirmed_by: caregiver.id } });
    await prisma.careEvent.update({ where: { id: e.id }, data: { current_revision_id: r.id } });
    await worker.scan(at(friday, '19:25'));
    expect(await worker.processJob((await jobFor('LATE_PICKUP', a.id))!.id, at(friday, '19:25'))).toEqual({ status: 'SUCCEEDED', reason: 'picked up' });
    expect(pushed).toEqual([]);
  });

  it('the evening before a holiday 臨托, both sides are reminded', async () => {
    const a = await arrange(saturday, 'TEMP', '09:00', '18:00');
    const cancelled = await arrange(saturday, 'TEMP', '10:00', '12:00', 'CANCELLED');
    await worker.scan(at(friday, '19:30'));
    expect(await jobFor('HOLIDAY_EVE', a.id)).toBeNull();
    await worker.scan(at(friday, '20:05'));
    expect(await jobFor('HOLIDAY_EVE', cancelled.id)).toBeNull();
    const res = await worker.processJob((await jobFor('HOLIDAY_EVE', a.id))!.id, at(friday, '20:05'));
    expect(res.status).toBe('SUCCEEDED');
    expect(pushed.map((p) => p.to).sort()).toEqual([caregiver.line_sub, mom.line_sub].sort());
    expect(pushed[0].alt).toContain('臨托');
    expect(pushed[0].alt).toContain('09:00–18:00');
  });

  it('a request taken back before the evening is not sent', async () => {
    const a = await arrange(saturday, 'TEMP', '13:00', '17:00');
    await worker.scan(at(friday, '20:30'));
    await prisma.careArrangement.update({ where: { id: a.id }, data: { status: 'CANCELLED' } });
    expect(await worker.processJob((await jobFor('HOLIDAY_EVE', a.id))!.id, at(friday, '20:31'))).toEqual({ status: 'SUCCEEDED', reason: 'now CANCELLED' });
    expect(pushed).toEqual([]);
  });

  it('a typhoon closure in the caregiver city makes a weekday 臨托 a holiday one', async () => {
    const thursday = addDays(friday, 6);
    const nextFriday = addDays(friday, 7);
    const a = await arrange(nextFriday, 'TEMP', '08:00', '17:00');
    await worker.scan(at(thursday, '20:30'));
    expect(await jobFor('HOLIDAY_EVE', a.id)).toBeNull(); // an ordinary Friday
    await prisma.user.update({ where: { id: caregiver.id }, data: { city: '新北市' } });
    // another city's closure does not count
    await prisma.disasterClosure.create({ data: { city: '臺北市', date: new Date(`${nextFriday}T00:00:00Z`), scope: 'FULL', text: '明天停止上班、停止上課。' } });
    await worker.scan(at(thursday, '21:10'));
    expect(await jobFor('HOLIDAY_EVE', a.id)).toBeNull();
    await prisma.disasterClosure.create({ data: { city: '新北市', date: new Date(`${nextFriday}T00:00:00Z`), scope: 'FULL', text: '明天停止上班、停止上課。' } });
    await worker.scan(at(thursday, '21:40'));
    expect(await jobFor('HOLIDAY_EVE', a.id)).not.toBeNull();
    const info = (await calendar.days(caregiver.id, nextFriday, nextFriday))[0];
    expect(info).toMatchObject({ holiday: true, source: 'CLOSURE' });
  });

  it("the caregiver's own setting wins over the calendar", async () => {
    const nextSaturday = addDays(saturday, 7);
    await calendar.setOverride(caregiver.id, nextSaturday, false, '照常收托');
    const a = await arrange(nextSaturday, 'TEMP', '09:00', '12:00');
    await worker.scan(at(addDays(friday, 7), '20:10'));
    expect(await jobFor('HOLIDAY_EVE', a.id)).toBeNull();
    expect((await calendar.days(caregiver.id, nextSaturday, nextSaturday))[0]).toMatchObject({ holiday: false, source: 'OVERRIDE', name: '照常收托' });
    await calendar.setOverride(caregiver.id, nextSaturday, null);
    expect((await calendar.days(caregiver.id, nextSaturday, nextSaturday))[0].source).toBe('WEEKEND');
  });
});
