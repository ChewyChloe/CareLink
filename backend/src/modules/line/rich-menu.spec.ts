import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { MENU_TILES, RICH_MENU_LINK_KIND, RICH_MENU_SIZE, menuRoleFor, menuVersion, queueRichMenuLink, richMenuBody } from './rich-menu';
import { RichMenuLinkWorker } from '../jobs/rich-menu-link.worker';

describe('richMenuBody', () => {
  for (const role of ['guardian', 'caregiver'] as const) {
    it(`${role}: six tiles cover the whole 2500×1686 image without gaps or overlaps`, () => {
      const body = richMenuBody(role, 'LIFF123');
      expect(body.size).toEqual(RICH_MENU_SIZE);
      expect(body.chatBarText.length).toBeLessThanOrEqual(14);
      const area = body.areas.reduce((n, a) => n + a.bounds.width * a.bounds.height, 0);
      expect(area).toBe(RICH_MENU_SIZE.width * RICH_MENU_SIZE.height);
      for (const a of body.areas) {
        expect(a.bounds.x + a.bounds.width).toBeLessThanOrEqual(RICH_MENU_SIZE.width);
        expect(a.bounds.y + a.bounds.height).toBeLessThanOrEqual(RICH_MENU_SIZE.height);
        expect(a.action.label.length).toBeLessThanOrEqual(20);
      }
      expect(body.areas.map((a) => a.action.uri)).toEqual(MENU_TILES[role].map((t) => `https://liff.line.me/LIFF123${t.path}`));
    });
  }
  it('both menus open 快速記錄, 寶寶時間軸, 用品交班, 本月托育費, 契約管理, 個人設定 in that order', () => {
    for (const role of ['guardian', 'caregiver'] as const) {
      expect(richMenuBody(role, 'x').areas.map((a) => [a.action.label, a.action.uri.replace('https://liff.line.me/x', '')])).toEqual([
        ['快速記錄', '/entry'], ['寶寶時間軸', '/timeline'], ['用品交班', '/handoff'],
        ['本月托育費', '/billing'], ['契約管理', '/billing/plan'], ['個人設定', '/children'],
      ]);
    }
  });
  it('the menu name carries a fingerprint that changes with the picture or the LIFF ID', () => {
    const a = menuVersion('guardian', 'x', Buffer.from('one'));
    expect(a).toMatch(/^[0-9a-f]{12}$/);
    expect(menuVersion('guardian', 'x', Buffer.from('one'))).toBe(a);
    expect(menuVersion('guardian', 'x', Buffer.from('two'))).not.toBe(a);
    expect(menuVersion('guardian', 'y', Buffer.from('one'))).not.toBe(a);
    expect(richMenuBody('guardian', 'x', a).name).toBe(`carelink-guardian-${a}`);
    expect(richMenuBody('guardian', 'x').name).toBe('carelink-guardian');
  });
});

describe('rich menu linking (live PostgreSQL)', () => {
  jest.setTimeout(30000);
  const prisma = new PrismaService();
  const run = crypto.randomUUID().slice(0, 8);
  const ids = { parent: crypto.randomUUID(), nanny: crypto.randomUUID(), child: crypto.randomUUID() };
  const calls: string[] = [];
  let aliasReady = true;
  const fakeApi: any = {
    getAlias: async (alias: string) => (aliasReady ? { ok: true, status: 200, json: { richMenuId: `menu-${alias}` } } : { ok: false, status: 404, json: null }),
    linkUser: async (sub: string, id: string) => { calls.push(`${sub}->${id}`); return { ok: true, status: 200, json: {} }; },
  };
  const worker = new RichMenuLinkWorker(prisma);
  worker.apiFactory = () => fakeApi;
  const jobsFor = (userId: string) => prisma.job.findMany({ where: { kind: RICH_MENU_LINK_KIND, dedupe_key: { startsWith: `richmenu:${userId}:` } } });

  beforeAll(async () => {
    process.env.LINE_CHANNEL_ACCESS_TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN || 'test-token';
    await prisma.$connect();
    for (const k of ['parent', 'nanny'] as const) {
      await prisma.user.create({ data: { id: ids[k], line_provider_id: 'menu-test', line_sub: `menu-${run}-${k}`, status: 'ACTIVE' } });
    }
    await prisma.child.create({ data: { id: ids.child, display_alias: '湯圓', created_by: ids.parent } });
    await prisma.accessGrant.createMany({ data: [
      { user_id: ids.parent, child_id: ids.child, role: 'GUARDIAN', scopes: ['CARE_READ'] },
      { user_id: ids.nanny, child_id: ids.child, role: 'CAREGIVER', scopes: ['CARE_READ', 'CARE_WRITE'] },
    ] });
  });

  afterAll(async () => {
    await prisma.job.deleteMany({ where: { kind: RICH_MENU_LINK_KIND, dedupe_key: { in: [ids.parent, ids.nanny].flatMap((u) => [`richmenu:${u}:guardian`, `richmenu:${u}:caregiver`]) } } });
    await prisma.accessGrant.deleteMany({ where: { child_id: ids.child } });
    await prisma.child.deleteMany({ where: { id: ids.child } });
    await prisma.user.deleteMany({ where: { id: { in: [ids.parent, ids.nanny] } } });
    await prisma.$disconnect();
  });

  it('picks the caregiver menu only for someone who looks after a child', async () => {
    expect(await menuRoleFor(prisma, ids.parent)).toBe('guardian');
    expect(await menuRoleFor(prisma, ids.nanny)).toBe('caregiver');
  });

  it('links each person once, to the menu behind their alias', async () => {
    await queueRichMenuLink(prisma, ids.parent, 'guardian');
    await queueRichMenuLink(prisma, ids.nanny, 'caregiver');
    await queueRichMenuLink(prisma, ids.nanny, 'caregiver'); // a second login adds nothing
    for (const u of [ids.parent, ids.nanny]) for (const j of await jobsFor(u)) await worker.processJob(j.id);
    expect(calls.sort()).toEqual([`menu-${run}-nanny->menu-carelink-caregiver`, `menu-${run}-parent->menu-carelink-guardian`]);
    for (const j of await jobsFor(ids.nanny)) expect((await worker.processJob(j.id)).status).toBe('SKIPPED');
  });

  it('waits and retries while the menus are not set up yet', async () => {
    aliasReady = false;
    await prisma.accessGrant.updateMany({ where: { user_id: ids.nanny }, data: { revoked_at: new Date() } });
    expect(await menuRoleFor(prisma, ids.nanny)).toBe('guardian');
    await queueRichMenuLink(prisma, ids.nanny, 'guardian'); // their menu changed, so a new job
    const job = (await jobsFor(ids.nanny)).find((j) => j.dedupe_key.endsWith(':guardian'))!;
    const fresh = new RichMenuLinkWorker(prisma); // no menu ids remembered from before
    fresh.apiFactory = () => fakeApi;
    expect(await fresh.processJob(job.id)).toEqual({ status: 'RETRY' });
    const after = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
    expect(after.last_error_code).toBe('MENU_NOT_SET_UP');
    expect(after.next_run_at.getTime()).toBeGreaterThan(Date.now());
  });
});
