import * as crypto from 'crypto';
import { dayLabel, forecastDiapers, piecesIn } from './supply-forecast';
import { PrismaService } from '../../prisma/prisma.service';
import { CalendarService } from '../calendar/calendar.service';
import { SupplyReminderService } from './supply-reminder.service';
import { SupplyForecastService } from './supply-forecast.service';

const at = (date: string, hm: string) => new Date(`${date}T${hm}:00+08:00`);
const times = (date: string, n: number) => Array.from({ length: n }, (_, i) => at(date, `${String(9 + i).padStart(2, '0')}:00`));

// 2031-01-06 is a Monday.
const MON = '2031-01-06', TUE = '2031-01-07', WED = '2031-01-08', THU = '2031-01-09', FRI = '2031-01-10';

describe('diaper forecast (pure)', () => {
  it('reads a count of pieces and nothing else', () => {
    expect(piecesIn('剩5片')).toBe(5);
    expect(piecesIn('還有 20 片')).toBe(20);
    expect(piecesIn('剩約半包')).toBeNull();
    expect(piecesIn('1包')).toBeNull();
    expect(piecesIn(null)).toBeNull();
  });

  it('labels days the way people say them', () => {
    expect(dayLabel(FRI, FRI)).toBe('今天');
    expect(dayLabel('2031-01-11', FRI)).toBe('明天');
    expect(dayLabel('2031-01-12', FRI)).toBe('後天');
    expect(dayLabel('2031-01-13', FRI)).toBe('1/13（一）');
  });

  const week = [...times(MON, 6), ...times(TUE, 6), ...times(WED, 6), ...times(THU, 6)];

  it('says nothing until someone has counted', () => {
    const f = forecastDiapers({ stock: [], changes: week, now: at(FRI, '16:00'), careWeekdays: [], daysOff: new Set() });
    expect(f.left).toBeNull();
    expect(f.per_day).toBe(6);
    expect(f.runs_out_on).toBeNull();
  });

  it('says nothing with fewer than three days of diaper records', () => {
    const f = forecastDiapers({ stock: [{ kind: 'COUNT', count: 10, at: at(FRI, '08:00') }], changes: [...times(WED, 6), ...times(THU, 6)], now: at(FRI, '16:00'), careWeekdays: [], daysOff: new Set() });
    expect(f.left).toBe(10);
    expect(f.per_day).toBeNull();
    expect(f.runs_out_on).toBeNull();
  });

  it('counts down from the last count, adds deliveries, and skips days the child does not come', () => {
    const stock = [{ kind: 'COUNT' as const, count: 10, at: at(FRI, '08:00') }];
    const changes = [...week, at(FRI, '09:00'), at(FRI, '11:00')];
    // Every day: 8 left, 4 more today, 4 left for Saturday's 6 → out tomorrow.
    let f = forecastDiapers({ stock, changes, now: at(FRI, '16:00'), careWeekdays: [], daysOff: new Set() });
    expect(f).toMatchObject({ left: 8, per_day: 6, runs_out_on: '2031-01-11', runs_out_label: '明天', care_days_left: 2 });
    // Weekdays only: the next care day is Monday.
    f = forecastDiapers({ stock, changes, now: at(FRI, '16:00'), careWeekdays: [1, 2, 3, 4, 5], daysOff: new Set() });
    expect(f).toMatchObject({ runs_out_on: '2031-01-13', runs_out_label: '1/13（一）', care_days_left: 2 });
    // A delivery of 60 pieces after the count.
    f = forecastDiapers({ stock: [...stock, { kind: 'ADD', count: 60, at: at(FRI, '12:00') }], changes, now: at(FRI, '16:00'), careWeekdays: [1, 2, 3, 4, 5], daysOff: new Set() });
    expect(f.left).toBe(68);
    expect(f.care_days_left).toBe(12);
  });

  it('says today when none are left', () => {
    const f = forecastDiapers({ stock: [{ kind: 'COUNT', count: 1, at: at(FRI, '08:00') }], changes: [...week, at(FRI, '09:00'), at(FRI, '10:00')], now: at(FRI, '16:00'), careWeekdays: [], daysOff: new Set() });
    expect(f).toMatchObject({ left: 0, runs_out_label: '今天', care_days_left: 0 });
  });
});

describe('SupplyForecastService (live PostgreSQL)', () => {
  jest.setTimeout(30000);
  const prisma = new PrismaService();
  const run = crypto.randomUUID().slice(0, 8);
  const calendar = new CalendarService(prisma);
  const reminders = new SupplyReminderService(prisma);
  const service = new SupplyForecastService(prisma, calendar, reminders);
  let caregiver: any, mom: any, child: any, rel: any;

  const diaper = async (when: Date) => {
    const ev = await prisma.careEvent.create({ data: { child_id: child.id, relationship_id: rel.id, event_type: 'DIAPER', created_by: caregiver.id } });
    const r = await prisma.careEventRevision.create({ data: { care_event_id: ev.id, revision_no: 1, occurred_at: when, payload: {}, action: 'RECORD', confirmed_by: caregiver.id } });
    await prisma.careEvent.update({ where: { id: ev.id }, data: { current_revision_id: r.id } });
  };

  beforeAll(async () => {
    await prisma.$connect();
    caregiver = await prisma.user.create({ data: { line_provider_id: 'ci', line_sub: `Ucare${run}` } });
    mom = await prisma.user.create({ data: { line_provider_id: 'ci', line_sub: `Umom${run}` } });
    child = await prisma.child.create({ data: { display_alias: '湯圓', created_by: caregiver.id } });
    rel = await prisma.careRelationship.create({ data: { child_id: child.id, caregiver_user_id: caregiver.id, starts_at: new Date(), status: 'ACTIVE' } });
    await prisma.accessGrant.create({ data: { user_id: caregiver.id, child_id: child.id, relationship_id: rel.id, role: 'CAREGIVER', scopes: ['CARE_READ', 'CARE_WRITE', 'HANDOFF_WRITE'] } });
    await prisma.accessGrant.create({ data: { user_id: mom.id, child_id: child.id, relationship_id: rel.id, role: 'GUARDIAN', scopes: ['CARE_READ'] } });
    for (const d of [MON, TUE, WED, THU]) for (const t of times(d, 6)) await diaper(t);
  });

  afterAll(async () => {
    const tasks = await prisma.supplyTask.findMany({ where: { relationship_id: rel.id }, select: { id: true } });
    await prisma.job.deleteMany({ where: { OR: [{ dedupe_key: { in: tasks.map((t) => `supply:${t.id}`) } }, { dedupe_key: { startsWith: `diaper:${child.id}` } }] } });
    await prisma.supplyTask.deleteMany({ where: { relationship_id: rel.id } });
    await prisma.supplyStock.deleteMany({ where: { child_id: child.id } });
    const ev = await prisma.careEvent.findMany({ where: { child_id: child.id }, select: { id: true } });
    await prisma.careEventRevision.deleteMany({ where: { care_event_id: { in: ev.map((e) => e.id) } } });
    await prisma.careEvent.deleteMany({ where: { child_id: child.id } });
    await prisma.accessGrant.deleteMany({ where: { child_id: child.id } });
    await prisma.careRelationship.deleteMany({ where: { child_id: child.id } });
    await prisma.child.delete({ where: { id: child.id } });
    await prisma.user.deleteMany({ where: { id: { in: [caregiver.id, mom.id] } } });
    await prisma.$disconnect();
  });

  it('a "剩 10 片" from LINE is a count; when diapers will not last, the parents get one 交班 reminder', async () => {
    await reminders.createReminder(caregiver.id, child.id, { item_name: '尿布', remaining_quantity: '剩10片', due_at: at(FRI, '08:00').toISOString(), draft_id: undefined });
    await prisma.supplyStock.updateMany({ where: { child_id: child.id }, data: { recorded_at: at(FRI, '08:00') } });
    // That reminder is still open, so nothing new yet.
    expect(await service.scan(at(FRI, '16:00'))).toEqual([]);
    await prisma.supplyTask.updateMany({ where: { relationship_id: rel.id }, data: { status: 'CANCELLED' } });

    expect(await service.scan(at(FRI, '14:00'))).toEqual([]); // before 15:00
    expect(await service.scan(at(FRI, '16:00'))).toEqual([child.id]);
    expect(await service.scan(at(FRI, '16:10'))).toEqual([]); // once
    const task = await prisma.supplyTask.findFirstOrThrow({ where: { relationship_id: rel.id, status: 'PENDING' } });
    expect(task).toMatchObject({ item_name: '尿布', assigned_to: mom.id });
    expect(task.remaining_quantity).toMatch(/^剩約 10 片，(今天|明天|後天|\d+\/\d+（.）)大概會用完$/);
    // The estimate is not taken as a new count.
    expect(await prisma.supplyStock.count({ where: { child_id: child.id } })).toBe(1);
  });

  it('only people looking after the child can see or count', async () => {
    const stranger = await prisma.user.create({ data: { line_provider_id: 'ci', line_sub: `Ux${run}` } });
    await expect(service.forecast(stranger.id, child.id)).rejects.toThrow('照護權限');
    await prisma.user.delete({ where: { id: stranger.id } });
    const f = await service.setCount(mom.id, child.id, 30);
    expect(f.left).toBe(30);
  });
});
