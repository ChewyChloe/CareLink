import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { EventNoticeWorker } from './event-notice.worker';
import { EVENT_NOTICE_KIND, queueEventNotices } from '../notifications/event-notice';
import { buildEventNoticeBubble, eventNoticeAltText } from '../line/flex/event-notice-flex.builder';

describe('event notice card', () => {
  const base = { childAlias: '湯圓', time: '13:05', recordedBy: '保母', appUrl: 'https://liff.line.me/x/timeline', assetBase: 'https://app.example.com' };
  it('says what happened, plainly', () => {
    const t = buildEventNoticeBubble({ ...base, eventType: 'TEMPERATURE', payload: { value_celsius: 38.2, measurement_site: '耳溫' } });
    const json = JSON.stringify(t);
    expect(json).toContain('湯圓量了體溫');
    expect(json).toContain('https://app.example.com/line/temperature.png');
    expect(json).toContain('保母記錄');
    expect(eventNoticeAltText({ ...base, eventType: 'CHECK_OUT', payload: { person: '媽媽' } })).toContain('湯圓接回家了');
    for (const type of ['TEMPERATURE', 'MEDICATION', 'CHECK_IN', 'CHECK_OUT', 'PLANNED_PICKUP']) {
      const j = JSON.stringify(buildEventNoticeBubble({ ...base, eventType: type, payload: { value_celsius: 38.2, name: '退燒藥', person: '爸爸', pickup_time: '17:30' } }));
      expect(j).not.toMatch(/正常|健康|乖|發燒|NT\$|元/);
    }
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
    process.env.LINE_MINI_APP_CHANNEL_ID = 'mini-123';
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
    await prisma.job.deleteMany({ where: { kind: EVENT_NOTICE_KIND, dedupe_key: { in: events.map((e) => `notice:${e.id}`) } } });
    await prisma.careEventRevision.deleteMany({ where: { care_event_id: { in: events.map((e) => e.id) } } });
    await prisma.careEvent.deleteMany({ where: { child_id: child.id } });
    await prisma.accessGrant.deleteMany({ where: { child_id: child.id } });
    await prisma.careRelationship.deleteMany({ where: { child_id: child.id } });
    await prisma.child.deleteMany({ where: { id: child.id } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  });

  it('queues only the important kinds, once each', async () => {
    const temp = await record('TEMPERATURE', caregiver.id, { value_celsius: 37.9 });
    const feed = await record('FEED', caregiver.id, { amount: 120 });
    expect(await queueEventNotices(prisma, [temp, feed])).toBe(1);
    await queueEventNotices(prisma, [temp]); // saved twice: still one job
    expect(await prisma.job.count({ where: { kind: EVENT_NOTICE_KIND, dedupe_key: { in: [`notice:${temp.id}`, `notice:${feed.id}`] } } })).toBe(1);
  });

  it("the caregiver's record goes to each current parent once, not to the caregiver", async () => {
    const e = await record('TEMPERATURE', caregiver.id, { value_celsius: 37.9, measurement_site: '耳溫' });
    await queueEventNotices(prisma, [e]);
    const job = await jobFor(e.id);
    const res = await worker.processJob(job.id);
    expect(res.status).toBe('SUCCEEDED');
    expect(pushed.map((p) => p.to).sort()).toEqual([dad.line_sub, mom.line_sub].sort());
    expect(pushed[0].alt).toContain('湯圓量了體溫');
    expect(pushed[0].key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect((await worker.processJob(job.id)).status).toBe('SKIPPED');
    expect(pushed).toHaveLength(2);
  });

  it("a parent's planned pickup goes to the caregiver and the other parent", async () => {
    const e = await record('PLANNED_PICKUP', mom.id, { pickup_time: '17:30', person: '媽媽' });
    await queueEventNotices(prisma, [e]);
    await worker.processJob((await jobFor(e.id)).id);
    expect(pushed.map((p) => p.to).sort()).toEqual([caregiver.line_sub, dad.line_sub].sort());
  });

  it('a record taken back before sending is not sent', async () => {
    const e = await record('MEDICATION', caregiver.id, { name: '退燒藥' }, 'VOID');
    await queueEventNotices(prisma, [e]);
    expect(await worker.processJob((await jobFor(e.id)).id)).toEqual({ status: 'SUCCEEDED', reason: 'voided' });
    expect(pushed).toEqual([]);
  });

  it('a failed push is tried again for that parent only', async () => {
    const e = await record('CHECK_OUT', caregiver.id, { person: '爸爸' });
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
});
