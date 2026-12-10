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
  it('a request carries 可以 / 這次沒辦法 buttons that answer in LINE; an answer card does not', () => {
    const ask = JSON.stringify(buildArrangementFlex({ event: 'REQUESTED', childAlias: '湯圓', kindLabel: '臨托', whoLabel: '保母', summary: '12/7 臨托', reply: { id: 'a1', version: 2 } }));
    expect(ask).toContain('action=arrangement_reply&id=a1&decision=ACCEPT&v=2');
    expect(ask).toContain('這次沒辦法');
    const answer = JSON.stringify(buildArrangementFlex({ event: 'ACCEPTED', childAlias: '湯圓', kindLabel: '臨托', whoLabel: '家長', summary: '12/7 臨托' }));
    expect(answer).toContain('家長答應了臨托');
    expect(answer).not.toContain('postback');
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
  /** Runs the notice jobs for one change and returns who got a push. */
  const deliver = async (arrangementId: string, event: string) => {
    pushes.length = 0;
    for (const j of (await jobsFor(arrangementId)).filter((x) => (x.payload_refs as any).event === event)) await worker.processJob(j.id);
    return pushes.map((p) => p.to).sort();
  };
  const sub = (k: string) => `arr-${run}-${k}`;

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
    expect(jobs).toHaveLength(1);

    pushes.length = 0;
    for (const j of jobs) await worker.processJob(j.id);
    expect(pushes).toEqual([{ to: sub('caregiver'), alt: expect.stringContaining('延托') }]);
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
    // the answer goes back to the parents' side
    expect(await deliver(a.id, 'ACCEPTED')).toEqual([sub('guardian'), sub('guardian2')].sort());
  });

  it('a caregiver can ask too; both parents are reminded; cancelling tells them again', async () => {
    const a = await service.create(ids.caregiver, ids.child, { care_date: shift(today, 1), kind: 'TEMP', start_time: '09:00', end_time: '15:00' });
    const req = (await jobsFor(a.id)).filter((j) => (j.payload_refs as any).event === 'REQUESTED');
    expect(req).toHaveLength(1);
    await expect(service.cancel(ids.guardian, a.id)).rejects.toThrow('還沒回覆的安排');
    const c = await service.cancel(ids.caregiver, a.id);
    expect(c.status).toBe('CANCELLED');
    // the pending "please answer" pushes are dropped once the request is withdrawn
    pushes.length = 0;
    for (const j of req) expect((await worker.processJob(j.id)).status).toBe('SUCCEEDED');
    expect(pushes.filter((p) => p.alt.includes('臨托'))).toHaveLength(0);
    expect(await deliver(a.id, 'CANCELLED')).toEqual([sub('guardian'), sub('guardian2')].sort());
  });

  it('once agreed, the side that said yes can cancel too; the asker is told', async () => {
    const a = await service.create(ids.guardian, ids.child, { care_date: shift(today, 2), kind: 'TEMP', start_time: '09:00', end_time: '12:00' });
    await service.respond(ids.caregiver, a.id, 'ACCEPT', undefined);
    expect((await service.list(ids.caregiver, ids.child)).find((x) => x.id === a.id)).toMatchObject({ can_cancel: true, can_change: true });
    expect((await service.cancel(ids.caregiver, a.id)).status).toBe('CANCELLED');
    const told = await deliver(a.id, 'CANCELLED');
    expect(told).toEqual([sub('guardian'), sub('guardian2')].sort());
    expect(pushes[0].alt).toContain('臨托');
  });

  it('either side changes the time of an agreed one; it waits for the other side again', async () => {
    const a = await service.create(ids.guardian, ids.child, { care_date: shift(today, 3), kind: 'OVERTIME', end_time: '19:00' });
    await service.respond(ids.caregiver, a.id, 'ACCEPT', undefined);
    await expect(service.change(ids.outsider, a.id, { end_time: '19:30' })).rejects.toThrow();
    const c = await service.change(ids.caregiver, a.id, { end_time: '18:30' });
    expect(c).toMatchObject({ status: 'PENDING', end_time: '18:30', requested_role: 'CAREGIVER', requested_by_me: true });
    expect(await deliver(a.id, 'CHANGED')).toEqual([sub('guardian'), sub('guardian2')].sort());
    // the parent answers the new time
    expect((await service.list(ids.guardian, ids.child)).find((x) => x.id === a.id)).toMatchObject({ can_respond: true });
    expect((await service.respond(ids.guardian, a.id, 'ACCEPT', undefined)).status).toBe('ACCEPTED');
    await expect(service.change(ids.guardian, a.id, { end_time: '17:00', start_time: null })).resolves.toMatchObject({ end_time: '17:00' });
  });

  it('with a LINE group, each change is one card in the group; the last try goes to people instead', async () => {
    const group = await prisma.lineGroup.create({ data: { channel_id: `ch-${run}`, line_group_id: `Carr${run}` } });
    await prisma.lineGroupChild.create({ data: { child_id: ids.child, group_id: group.id, linked_by: ids.caregiver } });
    try {
      const a = await service.create(ids.guardian, ids.child, { care_date: shift(today, 2), kind: 'TEMP', start_time: '08:00', end_time: '17:00' });
      expect(await deliver(a.id, 'REQUESTED')).toEqual([`Carr${run}`]);
      await service.respond(ids.caregiver, a.id, 'DECLINE', '那天要回診');
      const [job] = (await jobsFor(a.id)).filter((x) => (x.payload_refs as any).event === 'DECLINED');
      await prisma.job.update({ where: { id: job.id }, data: { attempts: 4 } });
      pushes.length = 0;
      await worker.processJob(job.id);
      expect(pushes.map((p) => p.to).sort()).toEqual([sub('guardian'), sub('guardian2')].sort());
    } finally {
      await prisma.lineGroupChild.deleteMany({ where: { group_id: group.id } });
      await prisma.lineGroup.delete({ where: { id: group.id } });
    }
  });

  it('rejects past dates, missing pickup time and people without access', async () => {
    await expect(service.create(ids.guardian, ids.child, { care_date: shift(today, -1), kind: 'TEMP' })).rejects.toThrow('已經過去');
    await expect(service.create(ids.guardian, ids.child, { care_date: today, kind: 'OVERTIME' })).rejects.toThrow('幾點接');
    await expect(service.create(ids.guardian, ids.child, { care_date: today, kind: 'TEMP', start_time: '15:00', end_time: '09:00' })).rejects.toThrow('晚於');
    await expect(service.list(ids.outsider, ids.child)).rejects.toThrow('沒有這個孩子的照護權限');
  });
});
