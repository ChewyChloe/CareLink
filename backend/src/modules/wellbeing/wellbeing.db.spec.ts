import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { CalendarService } from '../calendar/calendar.service';
import { TimelineService } from '../care/timeline.service';
import { WellbeingWorker } from '../jobs/wellbeing.worker';
import { ChildrenService } from '../relationships/children.service';
import { PartnersService } from '../relationships/partners.service';
import { MedicationService } from './medication.service';
import { WellbeingPostback } from './wellbeing.postback';
import { WellbeingService } from './wellbeing.service';

const at = (s: string) => new Date(`${s}:00+08:00`);
/** The postback data of the button with that label. */
const press = (flex: any, label: string) => new URLSearchParams(JSON.stringify(flex).match(new RegExp(`"label":"${label}","data":"([^"]*)"`))![1]);

describe('wellbeing (live PostgreSQL)', () => {
  jest.setTimeout(30000);
  const prisma = new PrismaService();
  const timeline = new TimelineService(prisma);
  const wellbeing = new WellbeingService(prisma);
  const medication = new MedicationService(prisma, timeline);
  const postback = new WellbeingPostback(wellbeing, medication);
  const children = new ChildrenService(prisma, new PartnersService(prisma));
  const run = crypto.randomUUID().slice(0, 8);
  const pushes: Array<{ to: string; alt: string; flex: any }> = [];
  let ok = true;
  const line = { pushFlexMessage: async (to: string, alt: string, flex: any) => { if (ok) pushes.push({ to, alt, flex }); return ok; } } as any;
  const worker = new WellbeingWorker(prisma, wellbeing, medication, new CalendarService(prisma), line);
  let cg: string, mom: string, other: string, kid: string;

  const runJob = async (dedupe: string, now: Date) => {
    const j = await prisma.job.findUniqueOrThrow({ where: { kind_dedupe_key: { kind: 'WELLBEING', dedupe_key: dedupe } } });
    pushes.length = 0;
    return worker.processJob(j.id, now);
  };
  const record = (type: string, when: string, payload: any) => timeline.createManualEvent(kid, cg, { event_type: type, occurred_at: at(when).toISOString(), payload });

  beforeAll(async () => {
    await prisma.$connect();
    [cg, mom, other] = await Promise.all(['cg', 'mom', 'out'].map(async (n) => (await prisma.user.create({ data: { line_provider_id: 'ci', line_sub: `Uwb${n}${run}` } })).id));
    kid = (await children.createChild(cg, '湯圓')).id;
    await prisma.child.update({ where: { id: kid }, data: { birth_date: new Date('2025-12-10') } });
    await prisma.accessGrant.updateMany({ where: { child_id: kid }, data: { starts_at: new Date('2020-01-01') } });
    const rel = await prisma.careRelationship.findFirstOrThrow({ where: { child_id: kid } });
    await prisma.accessGrant.create({ data: { child_id: kid, user_id: mom, relationship_id: rel.id, role: 'GUARDIAN', scopes: ['CARE_READ'], starts_at: new Date('2020-01-01') } as any });
  });
  afterAll(async () => {
    await prisma.job.deleteMany({ where: { OR: [{ dedupe_key: { contains: kid } }, { kind: 'WELLBEING' }] } });
    await prisma.careEvent.deleteMany({ where: { child_id: kid } });
    await prisma.accessGrant.deleteMany({ where: { child_id: kid } });
    await prisma.careRelationship.deleteMany({ where: { child_id: kid } });
    await prisma.child.deleteMany({ where: { id: kid } });
    await prisma.user.deleteMany({ where: { id: { in: [cg, mom, other] } } });
    await prisma.$disconnect();
  });

  it('the parents write the medicine, the caregiver checks it twice, and one record is made', async () => {
    const now = new Date();
    const due = new Date(now.getTime() + 2 * 3600_000);
    const input = { medicine_name: '退燒藥水', dosage_text: '4 ml', due_at: [due.toISOString()] };
    await expect(medication.create(cg, kid, input, now)).rejects.toThrow('由家長填寫');
    await expect(medication.create(other, kid, input, now)).rejects.toThrow('not found');
    await expect(medication.create(mom, kid, { ...input, due_at: ['2020-01-01T00:00:00Z'] }, now)).rejects.toThrow('時間');
    const { orders } = await medication.create(mom, kid, input, now);
    await expect(medication.create(mom, kid, input, now)).rejects.toThrow('已經排過了');
    const o = await prisma.medicationOrder.findUniqueOrThrow({ where: { id: orders[0].id } });

    await runJob(`MED_NEW:${o.batch_id}`, now);
    expect(pushes).toHaveLength(1);
    expect(pushes[0].to).toBe(`Uwbcg${run}`);
    expect((await postback.handle(mom, press(pushes[0].flex, '我看到了'))).text).toContain('由保母');
    expect((await postback.handle(cg, press(pushes[0].flex, '我看到了'))).text).toContain('再提醒你');
    expect((await medication.list(mom, kid, now)).orders[0]).toMatchObject({ status: 'SEEN' });

    // too early is the wrong button
    await expect(medication.given(cg, o.id, now)).rejects.toThrow('還沒到');
    await prisma.job.createMany({ data: (await medication.due(due)).filter((j) => j.dedupe_key.includes(o.id)) });
    await runJob(`MED_DUE:${o.id}`, due);
    const tap = press(pushes[0].flex, '已經餵了');
    // pressed twice at once: one record
    await prisma.medicationOrder.update({ where: { id: o.id }, data: { due_at: now } });
    const said = (await Promise.all([postback.handle(cg, tap), postback.handle(cg, tap)])).map((r) => r.text!);
    expect(said.filter((t) => t.startsWith('已記錄'))).toHaveLength(1);
    expect(said.filter((t) => t.includes('請不要再餵'))).toHaveLength(1);
    const events = await prisma.careEvent.findMany({ where: { child_id: kid, event_type: 'MEDICATION' }, include: { revisions: true } });
    expect(events).toHaveLength(1);
    expect(events[0].revisions[0].payload).toMatchObject({ medication_name: '退燒藥水', dosage_text: '4 ml' });
    expect(await prisma.medicationOrder.findUnique({ where: { id: o.id } })).toMatchObject({ status: 'GIVEN', care_event_id: events[0].id });
    await expect(medication.cancel(mom, o.id)).rejects.toThrow('已經回報過');
    // nothing more goes out for a dose already reported
    await prisma.job.create({ data: medication.job('MED_LATE', o.id) as any });
    expect(await runJob(`MED_LATE:${o.id}`, due)).toMatchObject({ reason: 'reported' });
  });

  it('a dose not given is told to the parents; a cancelled one to the caregiver', async () => {
    const now = new Date();
    const times = [1, 2].map((h) => new Date(now.getTime() + h * 3600_000 - 60_000).toISOString());
    await medication.create(mom, kid, { medicine_name: '咳嗽藥', dosage_text: '一包', due_at: times }, now);
    const [a, b] = await prisma.medicationOrder.findMany({ where: { child_id: kid, medicine_name: '咳嗽藥' }, orderBy: { due_at: 'asc' } });
    await medication.skip(cg, a.id, '睡著了', now);
    await runJob(`MED_SKIPPED:${a.id}`, now);
    expect(pushes.map((p) => p.to)).toEqual([`Uwbmom${run}`]);
    await medication.cancel(mom, b.id, now);
    await runJob(`MED_CANCELLED:${b.id}`, now);
    expect(pushes[0]).toMatchObject({ to: `Uwbcg${run}` });
    expect((await medication.given(cg, b.id, now)).message).toContain('不用餵');
  });

  it('asks each side the same questions apart, one after another', async () => {
    // 2026-12-11 is a Friday; the child turned one on 12/10.
    const noon = at('2026-12-11T13:10');
    const jobs = await worker.devJobs('CAREGIVER', noon, kid);
    expect(jobs).toHaveLength(1);
    await prisma.job.createMany({ data: jobs });
    expect(await worker.devJobs('CAREGIVER', noon, kid)).toEqual([]);
    await runJob(jobs[0].dedupe_key, noon);
    expect(pushes.map((p) => p.to)).toEqual([`Uwbcg${run}`]);
    let flex = pushes[0].flex;
    expect(JSON.stringify(flex)).toContain('1/4');
    // answered on the day it was asked
    const answer = async (u: string, f: any, label: string) => {
      const p = press(f, label);
      await wellbeing.answerDev(u, kid, Number(p.get('s')), p.get('q')!, p.get('a')!, noon);
      return (await wellbeing.devNext(kid, (await import('./dev-check')).DEV_STAGES[1], u === cg ? 'CAREGIVER' : 'PARENT')).card;
    };
    for (const l of ['會了', '會了', '還沒']) flex = (await answer(cg, flex, l)).flex;
    const last = await answer(cg, flex, '沒注意到');
    expect(last.alt).toContain('已記錄');
    const evening = at('2026-12-11T20:40');
    const [p] = await worker.devJobs('PARENT', evening, kid);
    await prisma.job.create({ data: p });
    await runJob(p.dedupe_key, evening);
    await answer(mom, pushes[0].flex, '還沒');
    const view = await wellbeing.development(mom, kid, noon);
    expect(view).toMatchObject({ side: 'PARENT', months: 12 });
    expect(view.stage!.questions[0]).toMatchObject({ caregiver: 'YES', parent: 'NOT_YET' });
    // all answered: not asked again. The parents left some: asked once more a week later.
    expect(await worker.devJobs('CAREGIVER', at('2026-12-21T13:10'), kid)).toEqual([]);
    expect((await worker.devJobs('PARENT', at('2026-12-21T20:40'), kid)).map((j) => j.dedupe_key.slice(-2))).toEqual([':2']);
    await expect(wellbeing.answerDev(cg, kid, 1, 'laugh', 'YES', noon)).rejects.toThrow('已經過了');
  });

  it('notices two low days, once, and not when it is put right first', async () => {
    const days = ['01', '02', '03', '04', '07', '08', '09', '10', '11'];
    for (const [i, d] of days.entries()) await record('FEED', `2026-12-${d}T10:00`, { milk_type: 'FORMULA', amount: i < 7 ? 600 : 300, unit: 'ml' });
    const now = at('2026-12-11T20:20');
    expect((await wellbeing.trends(kid, at('2026-12-11T15:00'))).items).toEqual([]); // the day is not over
    const [job] = await worker.trendJobs(now, kid);
    expect(job.payload_refs.metrics).toEqual(['MILK']);
    await prisma.job.create({ data: job });
    ok = false;
    expect((await runJob(job.dedupe_key, now)).status).toBe('RETRY');
    ok = true;
    await runJob(job.dedupe_key, now);
    expect(pushes.map((p) => p.to).sort()).toEqual([`Uwbcg${run}`, `Uwbmom${run}`]);
    expect(JSON.stringify(pushes[0].flex)).toContain('平常一天約 600 ml');
    expect(await worker.trendJobs(at('2026-12-11T21:00'), kid)).toEqual([]);

    await record('FEED', '2026-12-11T14:00', { milk_type: 'FORMULA', amount: 300, unit: 'ml' });
    await prisma.job.update({ where: { kind_dedupe_key: { kind: 'WELLBEING', dedupe_key: job.dedupe_key } }, data: { status: 'READY', payload_refs: { ...job.payload_refs, sent: [] } } });
    expect(await runJob(job.dedupe_key, now)).toMatchObject({ reason: 'no longer different' });
    await expect(wellbeing.trendsFor(other, kid)).rejects.toThrow('not found');
  });

  it('the food list comes from the meals, and either side can mark one', async () => {
    await record('MEAL', '2026-12-11T12:00', { meal_type: '午餐', description: '南瓜蒸蛋', completion: 'FULL' });
    expect((await wellbeing.foods(mom, kid)).foods.map((f) => f.food).sort()).toEqual(['南瓜', '雞蛋'].sort());
    const marked = await wellbeing.markFood(mom, kid, '花生', 'AVOID', '醫師說先不要');
    expect(marked.foods[0]).toMatchObject({ food: '花生', status: 'AVOID', times: 0 });
    expect((await wellbeing.markFood(cg, kid, '花生', null)).foods.some((f) => f.food === '花生')).toBe(false);
    await expect(wellbeing.markFood(other, kid, '花生', 'OK')).rejects.toThrow('not found');
  });

  it('the month report counts diapers and bowel movements by day', async () => {
    await record('DIAPER', '2026-12-11T09:00', { condition: 'SOILED' });
    await record('DIAPER', '2026-12-11T11:00', { condition: 'WET' });
    expect((await timeline.getReportsData(kid, mom, '2026-12')).diaper_trend).toContainEqual({ date: '2026-12-11', diapers: 2, bowels: 1 });
  });
});
