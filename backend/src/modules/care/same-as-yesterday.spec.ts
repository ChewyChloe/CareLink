import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { ManualEventService } from './manual-event.service';
import { parseSameAsYesterday, yesterdaysRecords } from './same-as-yesterday';

describe('跟昨天一樣', () => {
  it.each([
    ['跟昨天一樣', ['FEED', 'MEAL']], ['今天也跟昨天一樣', ['FEED', 'MEAL']], ['喝奶跟昨天一樣', ['FEED']],
    ['副食品同昨天', ['MEAL']], ['睡覺照昨天', ['SLEEP_START', 'SLEEP_END']],
  ])('%s', (text, kinds) => expect(parseSameAsYesterday(text)).toEqual(kinds));

  it.each(['跟昨天一樣嗎？', '11:40 喝奶 150', '昨天很乖'])('%s is something else', (text) => expect(parseSameAsYesterday(text)).toBeNull());
});

describe('yesterday at the same times (live PostgreSQL)', () => {
  jest.setTimeout(30000);
  const prisma = new PrismaService();
  const manual = new ManualEventService(prisma);
  const run = crypto.randomUUID().slice(0, 8);
  let caregiver: any, child: any;
  const save = (event_type: string, iso: string, payload: any) => manual.createManualEvent(child.id, caregiver.id, { event_type, occurred_at: iso, payload } as any);

  beforeAll(async () => {
    await prisma.$connect();
    caregiver = await prisma.user.create({ data: { line_provider_id: 'ci', line_sub: `Uyday${run}` } });
    child = await prisma.child.create({ data: { display_alias: '布丁', created_by: caregiver.id } });
    const rel = await prisma.careRelationship.create({ data: { child_id: child.id, caregiver_user_id: caregiver.id, starts_at: new Date('2026-01-01') } });
    await prisma.accessGrant.create({ data: { user_id: caregiver.id, child_id: child.id, relationship_id: rel.id, role: 'CAREGIVER', scopes: ['CARE_READ', 'CARE_WRITE'] } });
    await save('FEED', '2026-12-04T09:00:00+08:00', { amount: 150, unit: 'ml', milk_type: 'FORMULA' });
    await save('MEAL', '2026-12-04T11:30:00+08:00', { meal_type: '午餐', description: '南瓜粥', completion: 'FULL' });
    await save('FEED', '2026-12-04T15:00:00+08:00', { amount: 120, unit: 'ml', milk_type: 'FORMULA' });
    await save('SLEEP_START', '2026-12-04T13:00:00+08:00', {});
    await save('FEED', '2026-12-03T10:00:00+08:00', { amount: 90, unit: 'ml', milk_type: 'FORMULA' });
  });

  afterAll(async () => {
    const ev = await prisma.careEvent.findMany({ where: { child_id: child.id }, select: { id: true } });
    await prisma.auditLog.deleteMany({ where: { resource_id: { in: ev.map((e) => e.id) } } });
    await prisma.careEventRevision.deleteMany({ where: { care_event_id: { in: ev.map((e) => e.id) } } });
    await prisma.careEvent.deleteMany({ where: { child_id: child.id } });
    await prisma.accessGrant.deleteMany({ where: { child_id: child.id } });
    await prisma.careRelationship.deleteMany({ where: { child_id: child.id } });
    await prisma.child.delete({ where: { id: child.id } });
    await prisma.user.delete({ where: { id: caregiver.id } });
    await prisma.$disconnect();
  });

  it('copies only the kinds asked, at the same times today, up to now', async () => {
    const items = await yesterdaysRecords(prisma, child.id, ['FEED', 'MEAL'], new Date('2026-12-05T12:00:00+08:00'));
    expect(items.map((i) => [i.event_type, i.occurred_at])).toEqual([
      ['FEED', '2026-12-05T01:00:00.000Z'],
      ['MEAL', '2026-12-05T03:30:00.000Z'],
    ]);
    expect(items[0].payload).toEqual({ amount: 150, amount_ml: 150, unit: 'ml', milk_type: 'FORMULA' });
    expect(items[1].payload).toMatchObject({ description: '南瓜粥' });
  });
});
