import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { ManualEventService } from './manual-event.service';
import { answerCareQuestion, parseCareQuestion } from './care-question';

describe('questions about today', () => {
  it.each([
    ['今天最後一次喝奶什麼時候？', 'FEED'], ['今天喝了幾次', 'FEED'], ['最後一次吃飯是幾點?', 'MEAL'],
    ['還在睡嗎', 'SLEEP'], ['多久沒換尿布了？', 'DIAPER'], ['今天有大便嗎', 'BOWEL_MOVEMENT'],
    ['藥吃了沒', 'MEDICATION'], ['今天有發燒嗎', 'TEMPERATURE'], ['今天洗澡了嗎', 'HYGIENE'],
  ])('%s → %s', (text, kind) => expect(parseCareQuestion(text)).toEqual({ kind }));

  it.each(['11:40喝奶150', '明天可以帶尿布嗎？', '尿布快沒了', '你好嗎', '今天7點半才到'])('%s is not a question about records', (text) => {
    expect(parseCareQuestion(text)).toBeNull();
  });
});

describe('answers from saved records (live PostgreSQL)', () => {
  jest.setTimeout(30000);
  const prisma = new PrismaService();
  const manual = new ManualEventService(prisma);
  const run = crypto.randomUUID().slice(0, 8);
  let caregiver: any, child: any;
  const now = new Date('2026-12-05T16:30:00+08:00');
  const save = (event_type: string, at: string, payload: any) => manual.createManualEvent(child.id, caregiver.id, { event_type, occurred_at: `2026-12-05T${at}:00+08:00`, payload } as any);

  beforeAll(async () => {
    await prisma.$connect();
    caregiver = await prisma.user.create({ data: { line_provider_id: 'ci', line_sub: `Uask${run}` } });
    child = await prisma.child.create({ data: { display_alias: '豆花', created_by: caregiver.id } });
    const rel = await prisma.careRelationship.create({ data: { child_id: child.id, caregiver_user_id: caregiver.id, starts_at: new Date('2026-01-01') } });
    await prisma.accessGrant.create({ data: { user_id: caregiver.id, child_id: child.id, relationship_id: rel.id, role: 'CAREGIVER', scopes: ['CARE_READ', 'CARE_WRITE'] } });
    await save('FEED', '09:00', { amount: 150, unit: 'ml', milk_type: 'FORMULA' });
    await save('FEED', '14:20', { amount: 120, unit: 'ml', milk_type: 'FORMULA' });
    await save('SLEEP_START', '15:10', {});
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

  it('says the last time, how many and how much', async () => {
    const c = { id: child.id, displayAlias: '豆花' };
    expect(await answerCareQuestion(prisma, c, { kind: 'FEED' }, now)).toBe('豆花今天喝奶 2 次，共 270 ml\n最後一次 14:20，120 ml，2 小時 10 分鐘前');
    expect(await answerCareQuestion(prisma, c, { kind: 'SLEEP' }, now)).toBe('豆花 15:10 睡著，還在睡，已經睡 1 小時 20 分鐘');
    expect(await answerCareQuestion(prisma, c, { kind: 'MEAL' }, now)).toBe('豆花今天還沒有副食品的紀錄');
  });
});
