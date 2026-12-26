import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { CalendarService } from '../calendar/calendar.service';
import { RATE_PLAN_TEMPLATES } from '../billing/rate-plan';
import { EMPTY_SCENARIO } from '../billing/estimate';
import { BillNoticeWorker } from '../jobs/bill-notice.worker';
import { ComplianceWorker, COMPLIANCE_KIND } from '../jobs/compliance.worker';
import { ComplianceService } from '../compliance/compliance.service';
import { LedgerService } from '../visit-pack/ledger.service';
import { BILL_NOTICE_KIND, BillsService } from './bills.service';

describe('疑問、對帳、補助、試算、文件期限 (live PostgreSQL)', () => {
  jest.setTimeout(60000);
  const prisma = new PrismaService();
  const calendar = new CalendarService(prisma);
  const bills = new BillsService(prisma, calendar);
  const compliance = new ComplianceService(prisma);
  const ledger = new LedgerService(prisma);
  const pushes: Array<{ to: string; alt: string }> = [];
  const line = { pushFlexMessage: async (to: string, alt: string) => { pushes.push({ to, alt }); return true; } } as any;
  const billWorker = new BillNoticeWorker(prisma, line);
  const complianceWorker = new ComplianceWorker(prisma, compliance, line);
  const run = crypto.randomUUID().slice(0, 8);
  const ids = { caregiver: crypto.randomUUID(), mom: crypto.randomUUID(), child: crypto.randomUUID(), rel: crypto.randomUUID() };
  const P = '2026-11';
  const plan = structuredClone(RATE_PLAN_TEMPLATES.NEW_BABY);
  const started = new Date(Date.now() - 2 * 864e5);

  const record = async (type: string, local: string, payload: any = {}) => {
    const e = await prisma.careEvent.create({ data: { child_id: ids.child, relationship_id: ids.rel, event_type: type, created_by: ids.caregiver } });
    const r = await prisma.careEventRevision.create({ data: { care_event_id: e.id, revision_no: 1, occurred_at: new Date(local), payload, action: 'RECORD', confirmed_by: ids.caregiver } });
    await prisma.careEvent.update({ where: { id: e.id }, data: { current_revision_id: r.id } });
  };
  const drain = async () => { for (const j of await prisma.job.findMany({ where: { kind: BILL_NOTICE_KIND, status: 'READY', dedupe_key: { startsWith: 'bill:' } } })) await billWorker.processJob(j.id); };

  beforeAll(async () => {
    await prisma.$connect();
    for (const k of ['caregiver', 'mom'] as const) await prisma.user.create({ data: { id: ids[k], line_provider_id: 'load-test', line_sub: `load-${run}-${k}`, status: 'ACTIVE', ...(k === 'caregiver' ? { city: '臺北市' } : {}) } });
    await prisma.child.create({ data: { id: ids.child, display_alias: '米粒', created_by: ids.caregiver } });
    await prisma.careRelationship.create({ data: { id: ids.rel, child_id: ids.child, caregiver_user_id: ids.caregiver, starts_at: started } });
    await prisma.accessGrant.createMany({ data: [
      { user_id: ids.caregiver, child_id: ids.child, relationship_id: ids.rel, role: 'CAREGIVER', scopes: ['CARE_READ', 'CARE_WRITE'] },
      { user_id: ids.mom, child_id: ids.child, relationship_id: ids.rel, role: 'GUARDIAN', scopes: ['CARE_READ'] },
    ] });
    await record('CHECK_IN', '2026-11-10T08:00:00+08:00'); await record('CHECK_OUT', '2026-11-10T18:40:00+08:00'); // 延托 40 分 → 196
    await bills.savePlan(ids.caregiver, ids.child, 'NEW_BABY', plan);
  });

  afterAll(async () => {
    const bill = await prisma.childBill.findMany({ where: { child_id: ids.child } });
    await prisma.job.deleteMany({ where: { OR: [...bill.map((b) => ({ dedupe_key: { startsWith: `bill:${b.id}:` } })), { kind: COMPLIANCE_KIND, dedupe_key: { startsWith: ids.caregiver } }] } });
    await prisma.complianceTask.deleteMany({ where: { user_id: ids.caregiver } });
    await prisma.caregiverDocument.deleteMany({ where: { user_id: ids.caregiver } });
    await prisma.billQuery.deleteMany({ where: { child_id: ids.child } });
    await prisma.childSubsidy.deleteMany({ where: { child_id: ids.child } });
    await prisma.childBill.deleteMany({ where: { child_id: ids.child } });
    await prisma.childRatePlan.deleteMany({ where: { child_id: ids.child } });
    const events = await prisma.careEvent.findMany({ where: { child_id: ids.child }, select: { id: true } });
    await prisma.careEvent.updateMany({ where: { child_id: ids.child }, data: { current_revision_id: null } });
    await prisma.careEventRevision.deleteMany({ where: { care_event_id: { in: events.map((e) => e.id) } } });
    await prisma.careEvent.deleteMany({ where: { child_id: ids.child } });
    await prisma.accessGrant.deleteMany({ where: { child_id: ids.child } });
    await prisma.careRelationship.deleteMany({ where: { child_id: ids.child } });
    await prisma.child.delete({ where: { id: ids.child } });
    await prisma.user.deleteMany({ where: { id: { in: [ids.caregiver, ids.mom] } } });
    await prisma.$disconnect();
  });

  describe('帳單單筆疑問', () => {
    it('帳單送出前不能問；保母不能自己問', async () => {
      await expect(bills.askQuery(ids.mom, ids.child, P, 'OVERTIME:2026-11-10', '這天幾點接的？')).rejects.toThrow('還沒送出');
      await bills.send(ids.caregiver, ids.child, P);
      await expect(bills.askQuery(ids.caregiver, ids.child, P, 'OVERTIME:2026-11-10', 'x')).rejects.toThrow('由家長提出');
      await expect(bills.askQuery(ids.mom, ids.child, P, 'NOPE', '這是什麼')).rejects.toThrow('沒有這一筆');
    });

    it('家長問一筆 → 保母收到 LINE（不含金額）→ 保母回覆 → 家長收到', async () => {
      await drain(); pushes.length = 0;
      const m = await bills.askQuery(ids.mom, ids.child, P, 'OVERTIME:2026-11-10', '那天我記得 18:20 就到了');
      expect(m.queries).toHaveLength(1);
      expect(m.queries[0]).toMatchObject({ line_label: '延托', line_amount: 196, status: 'OPEN', can_close: true, can_answer: false });
      await expect(bills.askQuery(ids.mom, ids.child, P, 'OVERTIME:2026-11-10', '再問一次')).rejects.toThrow('已經詢問過');
      await drain();
      expect(pushes).toHaveLength(1);
      expect(pushes[0].to).toBe(`load-${run}-caregiver`);
      expect(pushes[0].alt).toContain('疑問');
      expect(pushes[0].alt).not.toContain('196');

      pushes.length = 0;
      const seen = await bills.month(ids.caregiver, ids.child, P);
      const a = await bills.answerQuery(ids.caregiver, ids.child, P, seen.queries[0].id, '離開紀錄是 18:40，我有拍接送照片');
      expect(a.queries[0]).toMatchObject({ status: 'ANSWERED', answer: '離開紀錄是 18:40，我有拍接送照片' });
      await drain();
      expect(pushes.map((p) => p.to)).toEqual([`load-${run}-mom`]);
    });

    it('疑問和回覆都封進紀錄驗證鏈', async () => {
      const kinds = (await prisma.ledgerEntry.findMany({ where: { child_id: ids.child, kind: 'BILL_QUERY' } })).length;
      expect(kinds).toBe(2); // asked, answered
      expect((await ledger.check(ids.child)).ok).toBe(true);
    });

    it('家長確認帳單，疑問跟著結束', async () => {
      const m = await bills.confirm(ids.mom, ids.child, P);
      expect(m.status).toBe('CONFIRMED');
      expect(m.queries[0].status).toBe('CLOSED');
      await expect(bills.askQuery(ids.mom, ids.child, P, 'BASE', '還有')).rejects.toThrow('已經確認');
    });
  });

  describe('月底對帳', () => {
    it('保母填寫自己算的，系統指出差在哪一筆；家長看不到', async () => {
      const live = await bills.month(ids.caregiver, ids.child, P);
      const total = live.bill!.subtotal;
      // She charged the 40 minutes as half an hour: 98 instead of 196.
      const m = await bills.setHandCheck(ids.caregiver, ids.child, P, { total: total - 98 });
      expect(m.hand_check).toMatchObject({ match: false, diff: -98, system_total: total });
      expect(m.hand_check!.hints[0].text).toContain('實際 40 分鐘');
      expect((await bills.month(ids.mom, ids.child, P)).hand_check).toBeNull();
      await expect(bills.setHandCheck(ids.mom, ids.child, P, { total: 1 })).rejects.toThrow('只有保母');
      expect((await bills.setHandCheck(ids.caregiver, ids.child, P, { total })).hand_check!.match).toBe(true);
      expect((await bills.setHandCheck(ids.caregiver, ids.child, P, null)).hand_check).toBeNull();
    });

    it('對帳不會讓送出的帳單變成「有變動」', async () => {
      expect((await bills.month(ids.caregiver, ids.child, P)).changed_since_sent).toBe(false);
    });
  });

  describe('準公共補助', () => {
    it('保母設定後，雙方都看到補助和家長實際負擔；帳單應付不變', async () => {
      const before = await bills.month(ids.mom, ids.child, P);
      expect(before.subsidy).toBeNull();
      await expect(bills.setSubsidy(ids.mom, ids.child, { quasi_public: true, category: 'GENERAL', birth_order: 1, amount: null, fee_cap: null })).rejects.toThrow('只有保母');
      await bills.setSubsidy(ids.caregiver, ids.child, { quasi_public: true, category: 'GENERAL', birth_order: 2, amount: null, fee_cap: 18000 });
      const mom = await bills.month(ids.mom, ids.child, P);
      expect(mom.subsidy).toMatchObject({ monthly: 14000, amount: 14000, family_bears: mom.bill!.subtotal - 14000, warnings: [] });
      expect(mom.bill!.amount_due).toBe(before.bill!.amount_due);
      // The ceiling is the caregiver's own business.
      expect((await bills.month(ids.caregiver, ids.child, P)).subsidy!.warnings[0]).toContain('超過');
      expect((await bills.getSubsidy(ids.mom, ids.child)).config.fee_cap).toBeNull();
    });
  });

  describe('簽約前試算', () => {
    it('保母可以用還沒存的收費方式試算；家長只能用存好的', async () => {
      const trial = structuredClone(plan); trial.monthly.amount = 25000;
      const c = await bills.estimate(ids.caregiver, ids.child, { plan: trial, scenario: { ...EMPTY_SCENARIO, overtime_times: 2, overtime_minutes: 40 }, period: '2027-03' });
      expect(c.bill.lines.find((l) => l.key === 'BASE')!.amount).toBe(25000);
      expect(c.bill.lines.filter((l) => l.type === 'OVERTIME')).toHaveLength(2);
      expect(c.subsidy!.family_bears).toBe(c.bill.subtotal - 14000);
      const p = await bills.estimate(ids.mom, ids.child, { plan: trial, scenario: EMPTY_SCENARIO, period: '2027-03' });
      expect(p.bill.lines.find((l) => l.key === 'BASE')!.amount).toBe(19000);
      expect((await prisma.childRatePlan.findUnique({ where: { child_id: ids.child } }))!.plan).toMatchObject({ monthly: { amount: 19000 } });
    });
  });

  describe('文件與期限', () => {
    it('新收托 → 7 日內報備；準公共 → 提醒家長 15 日內申請補助；做一次就好', async () => {
      const o = await compliance.overview(ids.caregiver);
      expect(o.tasks.map((t) => t.kind).sort()).toEqual(['START', 'SUBSIDY']);
      const start = o.tasks.find((t) => t.kind === 'START')!;
      expect(start).toMatchObject({ child: '米粒', deadline: '7 日內', open: true, points: 2 });
      expect(start.docs).toContain('托育服務契約書影本');
      expect(await compliance.sync(ids.caregiver)).toBe(0);
    });

    it('家長看不到這一頁', async () => {
      await expect(compliance.overview(ids.mom)).rejects.toThrow('給保母用');
    });

    it('改了收托時間 → 異動報備；只改延托時薪不用', async () => {
      const p2 = structuredClone(plan); p2.overtime_hourly = 200;
      await bills.savePlan(ids.caregiver, ids.child, 'NEW_BABY', p2);
      expect((await compliance.overview(ids.caregiver)).tasks.some((t) => t.kind === 'CHANGE')).toBe(false);
      p2.monthly.end = '17:30';
      await bills.savePlan(ids.caregiver, ids.child, 'NEW_BABY', p2);
      expect((await compliance.overview(ids.caregiver)).tasks.filter((t) => t.kind === 'CHANGE')).toHaveLength(1);
    });

    it('紀錄裡寫到腸病毒 → 48 小時內通報', async () => {
      await record('HEALTH', new Date(Date.now() - 3600_000).toISOString(), { condition: 'SICK', description: '醫生診斷腸病毒' });
      const t = (await compliance.overview(ids.caregiver)).tasks.find((x) => x.kind === 'INFECTION')!;
      expect(t).toMatchObject({ deadline: '48 小時內', urgency: 'URGENT' });
      // A second record the same day is the same illness.
      await record('HEALTH', new Date(Date.now() - 1800_000).toISOString(), { condition: 'FEVER', note: '腸病毒發燒 38.5' });
      expect((await compliance.overview(ids.caregiver)).tasks.filter((x) => x.kind === 'INFECTION')).toHaveLength(1);
    });

    it('收托滿半年 → 更新兒童資料卡；領補助的孩子連續請假 15 天 → 補助異動通報', async () => {
      const day = (n: number) => new Date(new Date(Date.now() - n * 864e5).toISOString().slice(0, 10) + 'T00:00:00Z');
      const half = new Date(); half.setUTCMonth(half.getUTCMonth() - 6); half.setUTCDate(half.getUTCDate() - 3);
      await prisma.careRelationship.update({ where: { id: ids.rel }, data: { starts_at: half } });
      await prisma.childAbsence.createMany({ data: Array.from({ length: 14 }, (_, i) => ({ child_id: ids.child, date: day(i + 1), kind: 'PERSONAL', created_by: ids.caregiver })) });
      let kinds = (await compliance.overview(ids.caregiver)).tasks.map((t) => t.kind);
      expect(kinds).toContain('CARD_REVIEW');
      expect(kinds).not.toContain('SUBSIDY_CHANGE');
      await prisma.childAbsence.create({ data: { child_id: ids.child, date: day(15), kind: 'PERSONAL', created_by: ids.caregiver } });
      const o = await compliance.overview(ids.caregiver);
      kinds = o.tasks.map((t) => t.kind);
      expect(kinds.filter((k) => k === 'SUBSIDY_CHANGE')).toHaveLength(1);
      expect(o.tasks.find((t) => t.kind === 'SUBSIDY_CHANGE')!.deadline).toBe('15 日內');
      await prisma.childAbsence.deleteMany({ where: { child_id: ids.child } });
      await prisma.complianceTask.deleteMany({ where: { user_id: ids.caregiver, kind: { in: ['CARD_REVIEW', 'SUBSIDY_CHANGE'] } } });
      await prisma.careRelationship.update({ where: { id: ids.rel }, data: { starts_at: started } });
    });

    it('按已送就不再算；可以改回來', async () => {
      const o = await compliance.overview(ids.caregiver);
      const id = o.tasks.find((t) => t.kind === 'START')!.id;
      const done = await compliance.setTask(ids.caregiver, id, 'DONE');
      expect(done.tasks.find((t) => t.id === id)).toMatchObject({ open: false, done: true });
      expect(done.open_count).toBe(o.open_count - 1);
      await expect(compliance.setTask(ids.mom, id, 'DONE')).rejects.toThrow('找不到');
      expect((await compliance.setTask(ids.caregiver, id, 'OPEN')).tasks.find((t) => t.id === id)!.open).toBe(true);
    });

    it('換證與體檢日期：填寫上次體檢日自動算兩年後', async () => {
      const soon = new Date(Date.now() + 8 * 3600_000 + 30 * 864e5).toISOString().slice(0, 10);
      let o = await compliance.setDocument(ids.caregiver, 'REGISTRATION', { due_date: soon });
      expect(o.documents.find((d) => d.kind === 'REGISTRATION')).toMatchObject({ due_date: soon, days_left: 30, urgency: 'SOON' });
      o = await compliance.setDocument(ids.caregiver, 'HEALTH_CHECK', { last_date: '2025-03-10' });
      expect(o.documents.find((d) => d.kind === 'HEALTH_CHECK')!.due_date).toBe('2027-03-10');
      o = await compliance.setDocument(ids.caregiver, 'TRAINING', { hours: 12 });
      expect(o.documents.find((d) => d.kind === 'TRAINING')!.status).toContain('還差 6 小時');
      await expect(compliance.setDocument(ids.caregiver, 'NOPE', {})).rejects.toThrow('沒有這個項目');
      await expect(compliance.setDocument(ids.caregiver, 'INSURANCE', { due_date: '明天' })).rejects.toThrow('日期格式');
    });

    it('早上一張卡片，只傳給保母本人，寫最近的幾件', async () => {
      pushes.length = 0;
      expect(await complianceWorker.scan(new Date(), true)).toBeGreaterThanOrEqual(1);
      const job = await prisma.job.findFirstOrThrow({ where: { kind: COMPLIANCE_KIND, dedupe_key: { startsWith: ids.caregiver } } });
      expect((await complianceWorker.processJob(job.id)).status).toBe('SUCCEEDED');
      expect(pushes).toHaveLength(1);
      expect(pushes[0].to).toBe(`load-${run}-caregiver`);
      expect(pushes[0].alt).toContain('米粒');
      expect(pushes[0].alt).toContain('還有 2 件');
      // The same morning again: nothing more.
      expect(await complianceWorker.scan(new Date(), true)).toBe(0);
    });
  });
});
