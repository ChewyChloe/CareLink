import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { ArrangementsService, taipeiToday } from './arrangements.service';
import { describeArrangement } from './arrangement-text';
import { ArrangementNoticeWorker } from '../jobs/arrangement-notice.worker';
import { buildArrangementFlex } from '../line/flex/arrangement-flex.builder';

const shift = (key: string, days: number) => {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

describe('describeArrangement', () => {
  it('says what was asked in one line', () => {
    expect(describeArrangement({ care_date: '2026-12-06', kind: 'OVERTIME', end_time: '19:00' })).toBe('12/6 延托，19:00 接');
    expect(describeArrangement({ care_date: '2026-12-07', kind: 'TEMP', start_time: '09:00', end_time: '15:00' })).toBe('12/7 臨托 09:00–15:00');
    expect(describeArrangement({ care_date: '2026-12-06', kind: 'NIGHT', start_time: '19:00', end_time: '07:00' })).toBe('12/6 夜托 19:00 起，隔天 07:00 接');
  });
  it('the LINE bubble carries no price', () => {
    const json = JSON.stringify(buildArrangementFlex({ event: 'REQUESTED', childAlias: '湯圓', kindLabel: '延托', whoLabel: '家長', summary: '12/6 延托，19:00 接', appUrl: 'https://liff.line.me/x' }));
    expect(json).toContain('家長想安排延托');
    expect(json).not.toMatch(/NT\$|元|\$/);
  });
});

describe('ArrangementsService (live PostgreSQL)', () => {
  jest.setTimeout(30000);
  const prisma = new PrismaService();
  const service = new ArrangementsService(prisma);
  const run = crypto.randomUUID().slice(0, 8);
  const ids = { guardian: crypto.randomUUID(), guardian2: crypto.randomUUID(), caregiver: crypto.randomUUID(), outsider: crypto.randomUUID(), child: crypto.randomUUID() };
  const today = taipeiToday();
  const pushes: Array<{ to: string; alt: string }> = [];
  const worker = new ArrangementNoticeWorker(prisma, { pushFlexMessage: async (to: string, alt: string) => { pushes.push({ to, alt }); return true; } } as any);

  const jobsFor = (arrangementId: string) =>
    prisma.job.findMany({ where: { kind: 'ARRANGEMENT_NOTICE', dedupe_key: { startsWith: `arrangement:${arrangementId}:` } } });

  beforeAll(async () => {
    await prisma.$connect();
    for (const [k, id] of Object.entries(ids)) {
      if (k === 'child') continue;
      await prisma.user.create({ data: { id, line_provider_id: 'arr-test', line_sub: `arr-${run}-${k}`, status: 'ACTIVE' } });
    }
    await prisma.child.create({ data: { id: ids.child, display_alias: '湯圓', created_by: ids.guardian } });
    await prisma.accessGrant.createMany({
      data: [
        { user_id: ids.guardian, child_id: ids.child, role: 'GUARDIAN', scopes: ['CARE_READ'] },
        { user_id: ids.guardian2, child_id: ids.child, role: 'GUARDIAN', scopes: ['CARE_READ'] },
        { user_id: ids.caregiver, child_id: ids.child, role: 'CAREGIVER', scopes: ['CARE_READ', 'CARE_WRITE'] },
      ],
    });
  });

  afterAll(async () => {
    const arr = await prisma.careArrangement.findMany({ where: { child_id: ids.child }, select: { id: true } });
    for (const a of arr) await prisma.job.deleteMany({ where: { dedupe_key: { startsWith: `arrangement:${a.id}:` } } });
    await prisma.careArrangement.deleteMany({ where: { child_id: ids.child } });
    await prisma.accessGrant.deleteMany({ where: { child_id: ids.child } });
    await prisma.child.deleteMany({ where: { id: ids.child } });
    await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
    await prisma.$disconnect();
  });

  it('a parent asks for 延托: every caregiver is reminded on LINE, not the other parent', async () => {
    const a = await service.create(ids.guardian, ids.child, { care_date: today, kind: 'OVERTIME', end_time: '19:00', note: '開會' });
    expect(a).toMatchObject({ status: 'PENDING', requested_role: 'GUARDIAN', requested_by_me: true, can_respond: false, can_cancel: true });
    expect(a.summary).toContain('延托，19:00 接');
    const jobs = await jobsFor(a.id);
    expect(jobs.map((j) => (j.payload_refs as any).recipientUserId)).toEqual([ids.caregiver]);

    pushes.length = 0;
    for (const j of jobs) await worker.processJob(j.id);
    expect(pushes).toEqual([{ to: `arr-${run}-caregiver`, alt: expect.stringContaining('延托') }]);
    // a second run never pushes twice
    for (const j of jobs) expect((await worker.processJob(j.id)).status).toBe('SKIPPED');
    expect(pushes).toHaveLength(1);
  });

  it('the caregiver answers; the parent who asked is told; the asker cannot answer', async () => {
    const a = await service.create(ids.guardian, ids.child, { care_date: today, kind: 'NIGHT', start_time: '19:00', end_time: '07:00' });
    await expect(service.respond(ids.guardian, a.id, 'ACCEPT', undefined)).rejects.toThrow('要由另一方回覆');
    const listed = await service.list(ids.caregiver, ids.child);
    expect(listed.find((x) => x.id === a.id)).toMatchObject({ can_respond: true, can_cancel: false });

    const r = await service.respond(ids.caregiver, a.id, 'ACCEPT', '沒問題');
    expect(r.status).toBe('ACCEPTED');
    await expect(service.respond(ids.caregiver, a.id, 'DECLINE', undefined)).rejects.toThrow('已經回覆過');
    const accepted = (await jobsFor(a.id)).filter((j) => (j.payload_refs as any).event === 'ACCEPTED');
    expect(accepted.map((j) => (j.payload_refs as any).recipientUserId)).toEqual([ids.guardian]);
  });

  it('a caregiver can ask too; both parents are reminded; cancelling tells them again', async () => {
    const a = await service.create(ids.caregiver, ids.child, { care_date: shift(today, 1), kind: 'TEMP', start_time: '09:00', end_time: '15:00' });
    const req = (await jobsFor(a.id)).filter((j) => (j.payload_refs as any).event === 'REQUESTED');
    expect(req.map((j) => (j.payload_refs as any).recipientUserId).sort()).toEqual([ids.guardian, ids.guardian2].sort());
    await expect(service.cancel(ids.guardian, a.id)).rejects.toThrow('只有提出的人可以取消');
    const c = await service.cancel(ids.caregiver, a.id);
    expect(c.status).toBe('CANCELLED');
    // the pending "please answer" pushes are dropped once the request is withdrawn
    pushes.length = 0;
    for (const j of req) expect((await worker.processJob(j.id)).status).toBe('SUCCEEDED');
    expect(pushes.filter((p) => p.alt.includes('臨托'))).toHaveLength(0);
    const cancelled = (await jobsFor(a.id)).filter((j) => (j.payload_refs as any).event === 'CANCELLED');
    expect(cancelled).toHaveLength(2);
  });

  it('rejects past dates, missing pickup time and people without access', async () => {
    await expect(service.create(ids.guardian, ids.child, { care_date: shift(today, -1), kind: 'TEMP' })).rejects.toThrow('已經過去');
    await expect(service.create(ids.guardian, ids.child, { care_date: today, kind: 'OVERTIME' })).rejects.toThrow('幾點接');
    await expect(service.create(ids.guardian, ids.child, { care_date: today, kind: 'TEMP', start_time: '15:00', end_time: '09:00' })).rejects.toThrow('晚於');
    await expect(service.list(ids.outsider, ids.child)).rejects.toThrow('沒有這個孩子的照護權限');
  });
});
