import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { buildDayDigest, DigestEvent } from './day-digest';
import { buildDailySummaryCarousel, dailySummaryAltText, glyphKeys } from '../line/flex/daily-summary-flex.builder';
import { DailySummaryWorker, publicAssetBase } from '../jobs/daily-summary.worker';

const at = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+08:00`);
const ev = (type: string, when: Date, payload: Record<string, any> = {}, action = 'RECORD'): DigestEvent => ({
  id: crypto.randomUUID(), event_type: type, occurred_at: when, payload, action,
});
const DAY = '2026-12-05';
const day: DigestEvent[] = [
  ev('CHECK_IN', at(DAY, '08:05')),
  ev('FEED', at(DAY, '09:30'), { amount: 150, unit: 'ml', milk_type: 'FORMULA' }),
  ev('FEED', at(DAY, '14:00'), { amount: 120, unit: 'ml' }),
  ev('SLEEP_START', at(DAY, '10:40')),
  ev('SLEEP_END', at(DAY, '12:05')),
  ev('MEAL', at(DAY, '12:30'), { meal_type: '午餐', description: '南瓜粥', completion: 'FULL' }),
  ev('DIAPER', at(DAY, '10:10'), { condition: 'WET' }),
  ev('TEMPERATURE', at(DAY, '13:00'), { value_celsius: 36.8, measurement_site: '耳溫' }),
  ev('ACTIVITY', at(DAY, '15:00'), { title: '繪本共讀', duration_minutes: 20 }),
  ev('CHECK_OUT', at(DAY, '17:40'), { person: '媽媽' }),
];

describe('buildDayDigest', () => {
  it('sums the day from confirmed records only', () => {
    const d = buildDayDigest([...day, ev('FEED', at(DAY, '16:00'), { amount: 999 }, 'VOID'), ev('PLANNED_PICKUP', at(DAY, '18:00'))], DAY);
    expect(d).toMatchObject({
      total: 10, check_in: '08:05', check_out: { time: '17:40', person: '媽媽' },
      feed_total_ml: 270, sleep_total_minutes: 85, diapers: 1,
    });
    expect(d.feeds[0]).toEqual({ time: '09:30', ml: 150, kind: '配方奶' });
    expect(d.meals[0]).toEqual({ time: '12:30', text: '午餐 南瓜粥', completion: '吃光光' });
    expect(d.activities[0].text).toBe('繪本共讀・20 分鐘');
  });
  it('counts only the part of a sleep that falls on that day', () => {
    const d = buildDayDigest([ev('SLEEP_START', at('2026-12-04', '23:00')), ev('SLEEP_END', at(DAY, '01:30'))], DAY);
    expect(d.sleep_total_minutes).toBe(90);
    expect(d.total).toBe(1); // the wake-up is on this day, the start is not
  });
});

describe('buildDailySummaryCarousel', () => {
  const digest = buildDayDigest(day, DAY);
  const flex = buildDailySummaryCarousel({ childAlias: '湯圓', digest, appUrl: 'https://liff.line.me/x/timeline', assetBase: 'https://app.example.com' });
  const json = JSON.stringify(flex);

  it('is a few full cards: overview, 吃喝睡, 照護與活動, then the journal', () => {
    expect(flex.type).toBe('carousel');
    // titles are 粉圓 images, since LINE text cannot use a custom font
    const titles = flex.contents.map((b: any) => b.body.contents[1].contents.at(-1).contents[0].url);
    expect(titles).toEqual(['day', 'eat-sleep', 'care', 'journal'].map((k) => `https://app.example.com/line/type/title-${k}.png`));
    // the overview has the 2×2 of the day's numbers
    const cover = JSON.stringify(flex.contents[0]);
    for (const k of ['g-2', 'g-7', 'g-0', 'g-space', 'g-ml', 'g-h', 'g-m', 'g-meal', 'g-times']) expect(cover).toContain(`/line/type/${k}.png`);
    // milk, meals and naps share one timeline, in time order
    expect(JSON.stringify(flex.contents[1]).match(/"text":"\d\d:\d\d"/g)).toEqual(['"text":"09:30"', '"text":"10:40"', '"text":"12:30"', '"text":"14:00"']);
    expect(json).toContain('08:05 到・17:40 媽媽接回');
    expect(json).toContain('https://app.example.com/line/milk.png');
    expect(flex.contents.at(-1).footer.contents[0].action).toEqual({ type: 'uri', label: '打開今日日誌', uri: 'https://liff.line.me/x/timeline' });
  });
  it('leaves out cards with nothing to show, and images without an HTTPS origin', () => {
    const only = buildDailySummaryCarousel({ childAlias: '湯圓', digest: buildDayDigest([day[1]], DAY), assetBase: null });
    expect(only.contents).toHaveLength(2); // overview + 吃喝睡; no journal card without a link
    expect(JSON.stringify(only)).not.toContain('"type":"image"');
    // without images the titles and numbers fall back to text
    expect(JSON.stringify(only)).toContain('"text":"今天的一天"');
    expect(JSON.stringify(only)).toContain('"text":"150 ml"');
  });
  it('numbers are split into glyph images; anything without a glyph stays text', () => {
    expect(glyphKeys('270 ml')).toEqual(['2', '7', '0', 'space', 'ml']);
    expect(glyphKeys('1h25m')).toEqual(['1', 'h', '2', '5', 'm']);
    expect(glyphKeys('36.8°C')).toBeNull();
  });
  it('makes no judgements and shows no prices', () => {
    expect(json).not.toMatch(/正常|健康|乖|NT\$|元/);
  });
  it('alt text says the day in one line', () => {
    expect(dailySummaryAltText('湯圓', digest)).toBe('湯圓 12/5 的一天：喝奶 270 ml、睡 1 小時 25 分、吃 1 餐、1 個活動');
  });
  it('asset base takes the first HTTPS origin', () => {
    expect(publicAssetBase('http://localhost:5173, https://app.example.com/')).toBe('https://app.example.com');
    expect(publicAssetBase('http://localhost:5173')).toBeNull();
  });
});

describe('DailySummaryWorker (live PostgreSQL)', () => {
  jest.setTimeout(30000);
  const prisma = new PrismaService();
  const run = crypto.randomUUID().slice(0, 8);
  const ids = { mom: crypto.randomUUID(), dad: crypto.randomUUID(), caregiver: crypto.randomUUID(), child: crypto.randomUUID(), quiet: crypto.randomUUID() };
  const date = '2026-03-04';
  const pushes: Array<{ to: string; alt: string; flex: any }> = [];
  const worker = new DailySummaryWorker(prisma, { pushFlexMessage: async (to: string, alt: string, flex: any) => { pushes.push({ to, alt, flex }); return true; } } as any);
  const jobs = () => prisma.job.findMany({ where: { kind: 'DAILY_SUMMARY', dedupe_key: { startsWith: `daily:${ids.child}:` } } });

  beforeAll(async () => {
    await prisma.$connect();
    for (const k of ['mom', 'dad', 'caregiver'] as const) {
      await prisma.user.create({ data: { id: ids[k], line_provider_id: 'daily-test', line_sub: `daily-${run}-${k}`, status: 'ACTIVE' } });
    }
    for (const c of [ids.child, ids.quiet]) await prisma.child.create({ data: { id: c, display_alias: c === ids.child ? '湯圓' : '安靜', created_by: ids.mom } });
    const rel = await prisma.careRelationship.create({ data: { child_id: ids.child, caregiver_user_id: ids.caregiver, starts_at: new Date('2026-01-01'), status: 'ACTIVE' } });
    await prisma.accessGrant.createMany({
      data: [
        { user_id: ids.mom, child_id: ids.child, role: 'GUARDIAN', scopes: ['CARE_READ'] },
        { user_id: ids.dad, child_id: ids.child, role: 'CO_PARENT', scopes: ['CARE_READ'] },
        { user_id: ids.caregiver, child_id: ids.child, role: 'CAREGIVER', scopes: ['CARE_READ', 'CARE_WRITE'], relationship_id: rel.id },
        { user_id: ids.mom, child_id: ids.quiet, role: 'GUARDIAN', scopes: ['CARE_READ'] },
      ],
    });
    for (const [type, hhmm, payload] of [['FEED', '09:30', { amount: 150, unit: 'ml' }], ['MEAL', '12:30', { meal_type: '午餐', description: '南瓜粥' }]] as const) {
      const e = await prisma.careEvent.create({ data: { child_id: ids.child, relationship_id: rel.id, event_type: type, created_by: ids.caregiver } });
      const r = await prisma.careEventRevision.create({ data: { care_event_id: e.id, revision_no: 1, occurred_at: at(date, hhmm), payload, action: 'RECORD', confirmed_by: ids.caregiver } });
      await prisma.careEvent.update({ where: { id: e.id }, data: { current_revision_id: r.id } });
    }
  });

  afterAll(async () => {
    await prisma.job.deleteMany({ where: { kind: 'DAILY_SUMMARY', dedupe_key: { startsWith: `daily:${ids.child}:` } } });
    await prisma.careEvent.deleteMany({ where: { child_id: ids.child } });
    await prisma.accessGrant.deleteMany({ where: { child_id: { in: [ids.child, ids.quiet] } } });
    await prisma.careRelationship.deleteMany({ where: { child_id: ids.child } });
    await prisma.child.deleteMany({ where: { id: { in: [ids.child, ids.quiet] } } });
    await prisma.user.deleteMany({ where: { id: { in: [ids.mom, ids.dad, ids.caregiver] } } });
    await prisma.$disconnect();
  });

  it('nothing is queued before the send time', async () => {
    expect(await worker.scheduleDue(at(date, '19:59'))).toBe(0);
    expect(await jobs()).toHaveLength(0);
  });

  it('after 20:00 both parents are queued once; the caregiver and a child with no records are not', async () => {
    await worker.scheduleDue(at(date, '20:00'));
    await worker.scheduleDue(at(date, '21:30')); // a second pass adds nothing
    const queued = await jobs();
    expect(queued.map((j) => (j.payload_refs as any).recipientUserId).sort()).toEqual([ids.mom, ids.dad].sort());
    expect(await prisma.job.count({ where: { dedupe_key: { startsWith: `daily:${ids.quiet}:` } } })).toBe(0);
  });

  it('each parent gets the carousel once', async () => {
    for (const j of await jobs()) await worker.processJob(j.id);
    expect(pushes.map((p) => p.to).sort()).toEqual([`daily-${run}-dad`, `daily-${run}-mom`]);
    expect(pushes[0].alt).toBe('湯圓 3/4 的一天：喝奶 150 ml、吃 1 餐');
    expect(pushes[0].flex.type).toBe('carousel');
    for (const j of await jobs()) expect((await worker.processJob(j.id)).status).toBe('SKIPPED');
    expect(pushes).toHaveLength(2);
  });

  it('a parent whose access was revoked before sending gets nothing', async () => {
    const other = '2026-03-05';
    const e = await prisma.careEvent.findFirstOrThrow({ where: { child_id: ids.child } });
    const r = await prisma.careEventRevision.create({ data: { care_event_id: e.id, revision_no: 2, occurred_at: at(other, '09:00'), payload: { amount: 100, unit: 'ml' }, action: 'CORRECT', confirmed_by: ids.caregiver } });
    await prisma.careEvent.update({ where: { id: e.id }, data: { current_revision_id: r.id } });
    await worker.scheduleDue(at(other, '20:05'));
    await prisma.accessGrant.updateMany({ where: { user_id: ids.dad, child_id: ids.child }, data: { revoked_at: new Date() } });
    pushes.length = 0;
    for (const j of (await jobs()).filter((j) => (j.payload_refs as any).date === other)) await worker.processJob(j.id);
    expect(pushes.map((p) => p.to)).toEqual([`daily-${run}-mom`]);
  });

  it('a child still at the caregiver at 20:00 is summed up after 離開, or at 23:30 at the latest', async () => {
    const rel = await prisma.careRelationship.findFirstOrThrow({ where: { child_id: ids.child } });
    const put = async (type: string, d: string, hhmm: string) => {
      const e = await prisma.careEvent.create({ data: { child_id: ids.child, relationship_id: rel.id, event_type: type, created_by: ids.caregiver } });
      const r = await prisma.careEventRevision.create({ data: { care_event_id: e.id, revision_no: 1, occurred_at: at(d, hhmm), payload: {}, action: 'RECORD', confirmed_by: ids.caregiver } });
      await prisma.careEvent.update({ where: { id: e.id }, data: { current_revision_id: r.id } });
    };
    const queued = async (d: string) => (await jobs()).filter((j) => (j.payload_refs as any).date === d).length;
    const late = '2026-03-09';
    await put('CHECK_IN', late, '08:00');
    await worker.scheduleDue(at(late, '20:00'));
    expect(await queued(late)).toBe(0);
    await put('CHECK_OUT', late, '20:35');
    await worker.scheduleDue(at(late, '20:36'));
    expect(await queued(late)).toBe(1);

    const night = '2026-03-10';
    await put('CHECK_IN', night, '18:00');
    await worker.scheduleDue(at(night, '23:29'));
    expect(await queued(night)).toBe(0);
    await worker.scheduleDue(at(night, '23:30'));
    expect(await queued(night)).toBe(1);
  });
});
