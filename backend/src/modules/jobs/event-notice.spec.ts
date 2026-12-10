import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { EventNoticeWorker } from './event-notice.worker';
import { EVENT_NOTICE_KIND, queueEventChangeNotice, queueEventNotices, worthNotice } from '../notifications/event-notice';
import { buildEventNoticeBubble, eventNoticeAltText } from '../line/flex/event-notice-flex.builder';

describe('event notice card', () => {
  const base = { childAlias: '湯圓', time: '13:05', recordedBy: '保母', appUrl: 'https://liff.line.me/x/timeline', assetBase: 'https://app.example.com' };
  it('says what happened, plainly', () => {
    const json = JSON.stringify(buildEventNoticeBubble({ ...base, eventType: 'TEMPERATURE', payload: { value_celsius: 38.2, measurement_site: '耳溫' } }));
    expect(json).toContain('湯圓的體溫');
    expect(json).toContain('https://app.example.com/line/temperature.png');
    expect(json).toContain('保母記錄');
    expect(json).not.toMatch(/正常|健康|乖|發燒|偏高|NT\$|元/);
    expect(eventNoticeAltText({ ...base, eventType: 'HEALTH', payload: { condition: 'INJURY', description: '跌倒擦傷膝蓋，已清潔' } }))
      .toBe('湯圓受傷了，13:05，跌倒擦傷膝蓋，已清潔');
  });
  it('only illness, injury and a temperature from 37.5 are sent at once', () => {
    expect(worthNotice('HEALTH', { condition: 'COLD' })).toBe(true);
    expect(worthNotice('TEMPERATURE', { value_celsius: 37.5 })).toBe(true);
    expect(worthNotice('TEMPERATURE', { value_celsius: 36.8 })).toBe(false);
    for (const t of ['FEED', 'SLEEP_START', 'DIAPER', 'CHECK_IN', 'CHECK_OUT', 'MEDICATION']) expect(worthNotice(t, {})).toBe(false);
  });
});

describe('EventNoticeWorker (live PostgreSQL)', () => {
  jest.setTimeout(30000);
  const prisma = new PrismaService();
  const run = crypto.randomUUID().slice(0, 8);
  const pushed: Array<{ to: string; alt: string; key?: string }> = [];
  let failFor = new Set<string>();
  const line: any = {
    pushFlexMessage: async (to: string, alt: string, _flex: unknown, key?: string) => {
      if (failFor.has(to)) return false;
      pushed.push({ to, alt, key }); return true;
    },
  };
  const worker = new EventNoticeWorker(prisma, line);
  let caregiver: any, mom: any, dad: any, gone: any, child: any, rel: any;
  const users: string[] = [];

  const user = async (name: string, over: Record<string, any> = {}) => {
    const u = await prisma.user.create({ data: { line_provider_id: 'ci', line_sub: `U${name}-${run}`, ...over } });
    users.push(u.id); return u;
  };
  const grant = (userId: string, role: string, over: Record<string, any> = {}) => prisma.accessGrant.create({ data: {
    user_id: userId, child_id: child.id, relationship_id: rel.id, role, scopes: ['CARE_READ', 'CARE_WRITE'], ...over } });

  async function record(type: string, by: string, payload: Record<string, any> = {}, action = 'RECORD') {
    const e = await prisma.careEvent.create({ data: { child_id: child.id, relationship_id: rel.id, event_type: type, created_by: by } });
    const r = await prisma.careEventRevision.create({ data: {
      care_event_id: e.id, revision_no: 1, occurred_at: new Date('2026-12-05T05:05:00Z'), payload, action, confirmed_by: by } });
    await prisma.careEvent.update({ where: { id: e.id }, data: { current_revision_id: r.id } });
    return e;
  }
  const jobFor = (eventId: string) => prisma.job.findUniqueOrThrow({ where: { kind_dedupe_key: { kind: EVENT_NOTICE_KIND, dedupe_key: `notice:${eventId}` } } });

  beforeAll(async () => {
    process.env.VITE_LIFF_ID = 'mini-123';
    await prisma.$connect();
    caregiver = await user('care'); mom = await user('mom'); dad = await user('dad'); gone = await user('gone');
    child = await prisma.child.create({ data: { display_alias: '湯圓', created_by: caregiver.id } });
    rel = await prisma.careRelationship.create({ data: { child_id: child.id, caregiver_user_id: caregiver.id, starts_at: new Date() } });
    await grant(caregiver.id, 'CAREGIVER');
    await grant(mom.id, 'GUARDIAN');
    await grant(dad.id, 'CO_PARENT');
    await grant(gone.id, 'GUARDIAN', { revoked_at: new Date() });
  });
  beforeEach(() => { pushed.length = 0; failFor = new Set(); });

  afterAll(async () => {
    const events = await prisma.careEvent.findMany({ where: { child_id: child.id }, select: { id: true } });
    await prisma.job.deleteMany({ where: { kind: EVENT_NOTICE_KIND, dedupe_key: { in: events.flatMap((e) => [`notice:${e.id}`, `notice:${e.id}:r2`, `notice:${e.id}:r3`]) } } });
    await prisma.careEventRevision.deleteMany({ where: { care_event_id: { in: events.map((e) => e.id) } } });
    await prisma.careEvent.deleteMany({ where: { child_id: child.id } });
    await prisma.accessGrant.deleteMany({ where: { child_id: child.id } });
    await prisma.careRelationship.deleteMany({ where: { child_id: child.id } });
    await prisma.child.deleteMany({ where: { id: child.id } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  });

  it('queues only the kinds that may need it, once each', async () => {
    const temp = await record('TEMPERATURE', caregiver.id, { value_celsius: 37.9 });
    const feed = await record('FEED', caregiver.id, { amount: 120 });
    expect(await queueEventNotices(prisma, [temp, feed])).toBe(1);
    await queueEventNotices(prisma, [temp]); // saved twice: still one job
    expect(await prisma.job.count({ where: { kind: EVENT_NOTICE_KIND, dedupe_key: { in: [`notice:${temp.id}`, `notice:${feed.id}`] } } })).toBe(1);
  });

  it("the caregiver's record goes to each current parent once", async () => {
    const e = await record('HEALTH', caregiver.id, { condition: 'INJURY', description: '跌倒擦傷' });
    await queueEventNotices(prisma, [e]);
    const job = await jobFor(e.id);
    expect((await worker.processJob(job.id)).status).toBe('SUCCEEDED');
    expect(pushed.map((p) => p.to).sort()).toEqual([dad.line_sub, mom.line_sub].sort());
    expect(pushed[0].alt).toContain('湯圓受傷了');
    expect(pushed[0].key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect((await worker.processJob(job.id)).status).toBe('SKIPPED');
    expect(pushed).toHaveLength(2);
  });

  it("a parent's record goes to the caregiver", async () => {
    const e = await record('HEALTH', mom.id, { condition: 'COLD', description: '昨晚開始流鼻水' });
    await queueEventNotices(prisma, [e]);
    await worker.processJob((await jobFor(e.id)).id);
    expect(pushed.map((p) => p.to)).toEqual([caregiver.line_sub]);
    expect(pushed[0].alt).toContain('湯圓感冒了');
  });

  it('a temperature under 37.5 waits for the evening summary', async () => {
    const e = await record('TEMPERATURE', caregiver.id, { value_celsius: 36.7 });
    await queueEventNotices(prisma, [e]);
    expect(await worker.processJob((await jobFor(e.id)).id)).toEqual({ status: 'SUCCEEDED', reason: 'not for notice' });
    expect(pushed).toEqual([]);
  });

  it('a record taken back before sending is not sent', async () => {
    const e = await record('HEALTH', caregiver.id, { condition: 'SICK' }, 'VOID');
    await queueEventNotices(prisma, [e]);
    expect(await worker.processJob((await jobFor(e.id)).id)).toEqual({ status: 'SUCCEEDED', reason: 'voided' });
    expect(pushed).toEqual([]);
  });

  async function revise(e: any, no: number, payload: Record<string, any>, action: 'CORRECT' | 'VOID') {
    const prev = await prisma.careEventRevision.findFirstOrThrow({ where: { care_event_id: e.id, revision_no: no - 1 } });
    const r = await prisma.careEventRevision.create({ data: {
      care_event_id: e.id, revision_no: no, occurred_at: prev.occurred_at, payload, action, reason: '打錯', supersedes_revision_id: prev.id, confirmed_by: caregiver.id } });
    await prisma.careEvent.update({ where: { id: e.id }, data: { current_revision_id: r.id } });
    await queueEventChangeNotice(prisma, { id: e.id, event_type: e.event_type, child_id: child.id }, no, action === 'VOID' ? 'WITHDRAWN' : 'CORRECTED');
    return prisma.job.findUniqueOrThrow({ where: { kind_dedupe_key: { kind: EVENT_NOTICE_KIND, dedupe_key: `notice:${e.id}:r${no}` } } });
  }

  it('a temperature changed up to a fever is told, marked as a correction', async () => {
    const e = await record('TEMPERATURE', caregiver.id, { value_celsius: 37.0 });
    await queueEventNotices(prisma, [{ ...e, child_id: child.id }]);
    expect((await worker.processJob((await jobFor(e.id)).id)).reason).toBe('not for notice');
    const job = await revise(e, 2, { value_celsius: 38.5 }, 'CORRECT');
    expect((await worker.processJob(job.id)).status).toBe('SUCCEEDED');
    expect(pushed.map((p) => p.to).sort()).toEqual([mom.line_sub, dad.line_sub].sort());
    expect(pushed[0].alt).toMatch(/^更正：湯圓的體溫，38.5°C/);
  });

  it('a fever that was told and then deleted is taken back; one never told is not', async () => {
    const e = await record('TEMPERATURE', caregiver.id, { value_celsius: 38.8 });
    await queueEventNotices(prisma, [{ ...e, child_id: child.id }]);
    await worker.processJob((await jobFor(e.id)).id);
    pushed.length = 0;
    const job = await revise(e, 2, { value_celsius: 38.8 }, 'VOID');
    expect((await worker.processJob(job.id)).status).toBe('SUCCEEDED');
    expect(pushed).toHaveLength(2);
    expect(pushed[0].alt).toContain('湯圓這筆體溫紀錄已刪除');

    pushed.length = 0;
    const quiet = await record('TEMPERATURE', caregiver.id, { value_celsius: 36.9 });
    await queueEventNotices(prisma, [{ ...quiet, child_id: child.id }]);
    await worker.processJob((await jobFor(quiet.id)).id);
    expect((await worker.processJob((await revise(quiet, 2, { value_celsius: 36.9 }, 'VOID')).id)).reason).toBe('nobody was told');
    expect(pushed).toEqual([]);
  });

  it('a fever corrected before its notice went out is sent once, with the latest value', async () => {
    const e = await record('TEMPERATURE', caregiver.id, { value_celsius: 38.0 });
    await queueEventNotices(prisma, [{ ...e, child_id: child.id }]);
    const job = await revise(e, 2, { value_celsius: 39.0 }, 'CORRECT');
    expect((await worker.processJob((await jobFor(e.id)).id)).status).toBe('SKIPPED');
    await worker.processJob(job.id);
    expect(pushed).toHaveLength(2);
    expect(pushed[0].alt).toContain('39');
  });

  it('a failed push is tried again for that parent only', async () => {
    const e = await record('TEMPERATURE', caregiver.id, { value_celsius: 38.4 });
    await queueEventNotices(prisma, [e]);
    const job = await jobFor(e.id);
    failFor = new Set([dad.line_sub]);
    expect((await worker.processJob(job.id)).status).toBe('RETRY');
    expect(pushed.map((p) => p.to)).toEqual([mom.line_sub]);
    failFor = new Set();
    await prisma.job.update({ where: { id: job.id }, data: { next_run_at: new Date() } });
    expect((await worker.processJob(job.id)).status).toBe('SUCCEEDED');
    expect(pushed.map((p) => p.to)).toEqual([mom.line_sub, dad.line_sub]);
  });

  it('goes to the LINE group instead when the child has one', async () => {
    const group = await prisma.lineGroup.create({ data: { channel_id: `ch-${run}`, line_group_id: `C${run}` } });
    await prisma.lineGroupChild.create({ data: { child_id: child.id, group_id: group.id, linked_by: caregiver.id } });
    try {
      const e = await record('HEALTH', caregiver.id, { condition: 'FEVER' });
      await queueEventNotices(prisma, [e]);
      await worker.processJob((await jobFor(e.id)).id);
      expect(pushed.map((p) => p.to)).toEqual([`C${run}`]);
      // the account was taken out of the group: private messages again
      await prisma.lineGroup.update({ where: { id: group.id }, data: { left_at: new Date() } });
      pushed.length = 0;
      const e2 = await record('HEALTH', caregiver.id, { condition: 'FEVER' });
      await queueEventNotices(prisma, [e2]);
      await worker.processJob((await jobFor(e2.id)).id);
      expect(pushed.map((p) => p.to).sort()).toEqual([dad.line_sub, mom.line_sub].sort());
    } finally {
      await prisma.lineGroup.delete({ where: { id: group.id } });
    }
  });
});
