import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { TimelineService } from '../care/timeline.service';
import { ManualEventService } from '../care/manual-event.service';
import { CalendarService } from '../calendar/calendar.service';
import { BillsService } from '../bills/bills.service';
import { ArrangementsService } from '../arrangements/arrangements.service';
import { InvitationsService } from '../relationships/invitations.service';
import { LineGroupsService } from '../line-groups/line-groups.service';
import { PhotosService } from '../photos/photos.service';
import { MessageEncryptionService } from '../line/crypto/message-encryption.service';
import { LineWebhookService } from '../line/line-webhook.service';
import { RATE_PLAN_TEMPLATES } from '../billing/rate-plan';
import { LINE_PHOTO_KIND, LineActionsService } from './line-actions.service';
import { SettingsCommandService } from './settings-command.service';

const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
const hm = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
const taipeiDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(d);
/** The postback data of the first button on a card whose data starts with the action. */
const button = (card: any, action: string) => {
  const m = JSON.stringify(card).match(new RegExp(`"data":"(action=${action}[^"]*)"`));
  if (!m) throw new Error(`no ${action} button`);
  return new URLSearchParams(m[1]);
};

describe('everything else said on LINE (live PostgreSQL)', () => {
  jest.setTimeout(30000);
  const prisma = new PrismaService();
  const run = crypto.randomUUID().slice(0, 8);
  const channel = `act-${run}`;
  const stored: string[] = [];
  const calendar = new CalendarService(prisma);
  const bills = new BillsService(prisma, calendar);
  const arrangements = new ArrangementsService(prisma);
  const invitations = new InvitationsService(prisma);
  const timeline = new TimelineService(prisma);
  const photos = new PhotosService(prisma, { kind: 'disk', put: async (key: string) => { stored.push(key); }, get: async () => PNG, remove: async () => undefined } as any);
  const actions = new LineActionsService(prisma, timeline, bills, arrangements, invitations, calendar, new LineGroupsService(prisma), photos);
  actions.fetchContent = async () => ({ ok: true, status: 200, body: PNG });
  const settings = new SettingsCommandService(prisma, undefined, invitations, calendar, bills, actions);
  const users: string[] = [];
  const children: string[] = [];
  let caregiver: any, mom: any, dad: any, kid: any;

  const user = async (name: string) => {
    const u = await prisma.user.create({ data: { line_provider_id: 'ci', line_sub: `U${name}${run}` } });
    users.push(u.id); return u;
  };
  const kidsOf = async (u: any) => (await prisma.accessGrant.findMany({ where: { user_id: u.id, revoked_at: null, child: { archived_at: null } }, include: { child: true } }))
    .map((g) => ({ id: g.child.id, displayAlias: g.child.display_alias }));
  const say = async (u: any, text: string, inGroup = false) => settings.handle({ text, userId: u.id, children: await kidsOf(u), inGroup, now: new Date() });
  const thisMonth = () => taipeiDay(new Date()).slice(0, 7);

  beforeAll(async () => {
    await prisma.$connect();
    caregiver = await user('care'); mom = await user('mom'); dad = await user('dad');
    kid = await prisma.child.create({ data: { display_alias: '湯圓', created_by: caregiver.id } });
    children.push(kid.id);
    const rel = await prisma.careRelationship.create({ data: { child_id: kid.id, caregiver_user_id: caregiver.id, starts_at: new Date(Date.now() - 86400_000) } });
    await prisma.accessGrant.create({ data: { user_id: caregiver.id, child_id: kid.id, relationship_id: rel.id, role: 'CAREGIVER', scopes: ['CARE_READ', 'CARE_WRITE', 'HANDOFF_WRITE'], starts_at: new Date(Date.now() - 86400_000) } });
    await prisma.accessGrant.create({ data: { user_id: mom.id, child_id: kid.id, relationship_id: rel.id, role: 'GUARDIAN', scopes: ['CARE_READ', 'CARE_WRITE'], starts_at: new Date(Date.now() - 86400_000) } });
    const plan = { ...RATE_PLAN_TEMPLATES.NEW_BABY, sick_leave: { ...RATE_PLAN_TEMPLATES.NEW_BABY.sick_leave, daily_fee: 600 }, festival_bonuses: [] };
    await prisma.childRatePlan.create({ data: { child_id: kid.id, template: 'NEW_BABY', plan: plan as any, updated_by: caregiver.id } });
  });

  afterAll(async () => {
    const ev = await prisma.careEvent.findMany({ where: { child_id: { in: children } }, select: { id: true } });
    await prisma.careEventAttachment.deleteMany({ where: { event_id: { in: ev.map((e) => e.id) } } });
    await prisma.careEventRevision.deleteMany({ where: { care_event_id: { in: ev.map((e) => e.id) } } });
    await prisma.careEvent.deleteMany({ where: { child_id: { in: children } } });
    await prisma.guardianInstruction.deleteMany({ where: { child_id: { in: children } } });
    await prisma.auditLog.deleteMany({ where: { actor_user_id: { in: users } } });
    const arr = await prisma.careArrangement.findMany({ where: { child_id: { in: children } }, select: { id: true } });
    await prisma.job.deleteMany({ where: { OR: [{ dedupe_key: { contains: run } }, ...arr.map((a) => ({ dedupe_key: { contains: a.id } }))] } });
    const bl = await prisma.childBill.findMany({ where: { child_id: { in: children } }, select: { id: true } });
    await prisma.job.deleteMany({ where: { OR: bl.map((b) => ({ dedupe_key: { contains: b.id } })) } });
    await prisma.careArrangement.deleteMany({ where: { child_id: { in: children } } });
    await prisma.childBill.deleteMany({ where: { child_id: { in: children } } });
    await prisma.childAbsence.deleteMany({ where: { child_id: { in: children } } });
    await prisma.childRatePlan.deleteMany({ where: { child_id: { in: children } } });
    await prisma.supplyStock.deleteMany({ where: { child_id: { in: children } } });
    await prisma.lineGroupLinkCode.deleteMany({ where: { created_by: { in: users } } });
    await prisma.consent.deleteMany({ where: { user_id: { in: users } } }).catch(() => undefined);
    await prisma.invitation.deleteMany({ where: { child_id: { in: children } } });
    await prisma.sourceMessage.deleteMany({ where: { channel_id: channel } });
    await prisma.webhookReceipt.deleteMany({ where: { channel_id: channel } });
    await prisma.accessGrant.deleteMany({ where: { child_id: { in: children } } });
    await prisma.careRelationship.deleteMany({ where: { child_id: { in: children } } });
    await prisma.child.deleteMany({ where: { id: { in: children } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  });

  it('1 changes and takes back a saved record after 確認, and only the caregiver may', async () => {
    const at = new Date(Date.now() - 2 * 60_000);
    await new ManualEventService(prisma).createManualEvent(kid.id, caregiver.id, { event_type: 'FEED', occurred_at: at.toISOString(), payload: { amount: 150, amount_unit: 'ml' } });
    const card = await say(caregiver, `${hm(at)} 喝奶改成 120`);
    expect(JSON.stringify(card)).toContain('要這樣修改嗎？');
    expect(await actions.postback(caregiver.id, button(card, 'la_edit'))).toBe('已改好 喝奶');
    const ev = await prisma.careEvent.findFirstOrThrow({ where: { child_id: kid.id, event_type: 'FEED' }, include: { revisions: true } });
    expect((ev.revisions.find((r) => r.id === ev.current_revision_id)!.payload as any).amount).toBe(120);

    expect((await say(mom, '剛剛喝奶刪掉'))!.text).toContain('紀錄由保母修改');
    const gone = await say(caregiver, '剛剛喝奶刪掉');
    expect(JSON.stringify(gone)).toContain('要刪除這筆嗎？');
    expect(await actions.postback(caregiver.id, button(gone, 'la_edit'))).toMatch(/^已刪除 \d\d:\d\d 喝奶$/);
    const after = await prisma.careEventRevision.findMany({ where: { care_event_id: ev.id }, orderBy: { revision_no: 'desc' } });
    expect(after[0].action).toBe('VOID');
  });

  it('2 a photo in a private chat asks which record, then goes with it', async () => {
    await new ManualEventService(prisma).createManualEvent(kid.id, caregiver.id, { event_type: 'ACTIVITY', occurred_at: new Date(Date.now() - 60_000).toISOString(), payload: { activity_type: 'OUTDOOR', title: '公園散步' } });
    const flexes: any[] = [];
    const line: any = { replyFlexMessage: async (_t: string, _a: string, f: any) => { flexes.push(f); return true; }, replyTextMessage: async () => true };
    const config: any = { get: (k: string) => ({ MESSAGE_ENCRYPTION_KEY: '01234567890123456789012345678901', LINE_PROVIDER_ID: 'ci' } as any)[k] };
    const webhook = new LineWebhookService(prisma, new MessageEncryptionService(config), config, undefined, line, undefined, undefined, undefined, undefined, undefined, actions);
    const ev = (id: string, index: number) => ({
      type: 'message', mode: 'active', timestamp: Date.now(), webhookEventId: `${run}-p${id}`, deliveryContext: { isRedelivery: false }, replyToken: `r-${id}`,
      source: { type: 'user', userId: caregiver.line_sub }, message: { id: `${run}img${id}`, type: 'image', imageSet: { id: `set${run}`, index, total: 2 } },
    });
    await webhook.handleWebhook({ destination: channel, events: [ev('1', 1) as any, ev('2', 2) as any] } as any, channel);
    expect(flexes).toHaveLength(1);
    expect(JSON.stringify(flexes[0])).toContain('要放在哪一筆紀錄？');
    expect(await actions.postback(caregiver.id, button(flexes[0], 'la_photo'))).toBe('已把 2 張照片放進紀錄');
    expect(stored).toHaveLength(2);
    expect(await prisma.job.count({ where: { kind: LINE_PHOTO_KIND, dedupe_key: { contains: run }, status: 'HELD' } })).toBe(0);
  });

  it('buttons on LINE cards reach the part that answers them', async () => {
    const texts: string[] = [];
    const seen: string[] = [];
    const line: any = { replyFlexMessage: async () => true, replyTextMessage: async (_t: string, t: string) => { texts.push(t); return true; } };
    const config: any = { get: (k: string) => ({ MESSAGE_ENCRYPTION_KEY: '01234567890123456789012345678901', LINE_PROVIDER_ID: 'ci' } as any)[k] };
    const wellbeing: any = { handle: async (_u: string, p: URLSearchParams) => { seen.push(p.get('action')!); return { text: '好' }; } };
    const settings: any = { confirmRatePlan: async () => '已改好收費方式' };
    const webhook = new LineWebhookService(prisma, new MessageEncryptionService(config), config, undefined, line, undefined, undefined, undefined, undefined, settings, actions, wellbeing);
    const tap = (id: string, data: string) => ({
      type: 'postback', mode: 'active', timestamp: Date.now(), webhookEventId: `${run}-b${id}`, deliveryContext: { isRedelivery: false }, replyToken: `r-${id}`,
      source: { type: 'user', userId: caregiver.line_sub }, postback: { data },
    }) as any;
    await webhook.handleWebhook({ destination: channel, events: [tap('1', 'action=la_nothing'), tap('2', 'action=rate_plan&c=x&k=y'), tap('3', 'action=med_given&id=x'), tap('4', 'action=dev_answer'), tap('5', 'action=unknown')] } as any, channel);
    expect(texts).toHaveLength(4);
    expect(texts[1]).toBe('已改好收費方式');
    expect(seen).toEqual(['med_given', 'dev_answer']);
  });

  it('3 a parent\'s instruction is saved and told to the caregiver', async () => {
    const r = await say(mom, '交代：下午 3 點吃藥');
    expect(r!.text).toBe('已交代保母：下午 3 點吃藥');
    expect(r!.push).toEqual([{ to: caregiver.line_sub, text: '湯圓的家長交代：下午 3 點吃藥' }]);
    const saved = await prisma.guardianInstruction.findFirstOrThrow({ where: { child_id: kid.id } });
    expect(saved.instruction_type).toBe('MEDICATION');
  });

  it('4 a parent says the child stays home; the caregiver records it with one tap', async () => {
    const r = await say(mom, '湯圓明天請假');
    expect(r!.text).toMatch(/^已告訴保母：湯圓 \d+\/\d+（.）請假$/);
    expect(r!.push![0].to).toBe(caregiver.line_sub);
    const tap = button(r!.push![0].flex, 'la_abs');
    expect(await actions.postback(caregiver.id, tap)).toMatch(/病假（有收據）$/);
    expect((await prisma.childAbsence.findFirstOrThrow({ where: { child_id: kid.id } })).kind).toBe('SICK');
    const own = await say(caregiver, '後天事假');
    expect(own!.text).toMatch(/^已記下湯圓 .+事假$/);
    expect(await prisma.childAbsence.count({ where: { child_id: kid.id } })).toBe(2);
  });

  it('5 adds to the bill, sends it after 確認, the parent confirms, the caregiver marks it paid', async () => {
    const m = Number(thisMonth().slice(5));
    expect((await say(caregiver, `${m}月帳單加 端午禮金 2000`))!.text).toBe(`已加到湯圓 ${m} 月帳單：端午禮金 2,000 元`);
    const card = await say(caregiver, `寄出 ${m} 月帳單`);
    expect(JSON.stringify(card)).toContain(`要寄出 ${m} 月帳單嗎？`);
    expect(await actions.postback(caregiver.id, button(card, 'la_bill_send'))).toContain('已寄出');
    expect((await say(mom, '帳單沒問題'))!.text).toBe(`已確認湯圓 ${m} 月的帳單`);
    // the parent says they paid: the caregiver is told, nothing is marked paid yet
    expect((await say(mom, '帳單已轉帳'))!.text).toContain('已告訴保母');
    const claimed = await prisma.childBill.findFirstOrThrow({ where: { child_id: kid.id } });
    expect([claimed.paid_claimed_method, claimed.paid_at]).toEqual(['TRANSFER', null]);
    expect(await prisma.job.count({ where: { kind: 'BILL_NOTICE', dedupe_key: { startsWith: `bill:${claimed.id}:claimed:` } } })).toBe(1);
    expect((await say(caregiver, `${m}月帳單收到了，轉帳`))!.text).toContain('收到轉帳');
    const bill = await prisma.childBill.findFirstOrThrow({ where: { child_id: kid.id } });
    expect([bill.status, bill.paid_method]).toEqual(['CONFIRMED', 'TRANSFER']);
    // and the parents hear that the money arrived
    expect(await prisma.job.count({ where: { kind: 'BILL_NOTICE', dedupe_key: { startsWith: `bill:${bill.id}:paid:` } } })).toBe(1);
  });

  it('6 says when there is no 延托 that day to mark as cash', async () => {
    expect((await say(caregiver, '今天延托收了現金'))!.text).toContain('沒有湯圓的延托紀錄');
  });

  it('7 a short 「好」 answers the one 托育安排 waiting; 「取消」 takes back your own', async () => {
    const tomorrow = taipeiDay(new Date(Date.now() + 86400_000));
    const a = await arrangements.create(mom.id, kid.id, { care_date: tomorrow, kind: 'TEMP', start_time: '09:00', end_time: '12:00' } as any);
    expect((await say(caregiver, '好'))!.text).toMatch(/^已回覆可以/);
    expect((await prisma.careArrangement.findUniqueOrThrow({ where: { id: a.id } })).status).toBe('ACCEPTED');
    expect(await say(caregiver, '好')).toBeNull();
    expect((await say(mom, '取消明天的臨托'))!.text).toMatch(/^已取消/);
    expect((await prisma.careArrangement.findUniqueOrThrow({ where: { id: a.id } })).status).toBe('CANCELLED');
  });

  it('8 sick leave and bonuses in the prices, on 確認', async () => {
    const card = await say(caregiver, '病假第 4 天起退一半，端午禮金 2000');
    const json = JSON.stringify(card);
    expect(json).toContain('病假退費從第幾天');
    const params = new URLSearchParams(json.match(/"data":"(action=rate_plan[^"]*)"/)![1]);
    await settings.confirmRatePlan(caregiver.id, kid.id, params.get('k')!);
    const plan = (await prisma.childRatePlan.findUniqueOrThrow({ where: { child_id: kid.id } })).plan as any;
    expect(plan.sick_leave).toMatchObject({ refund_from_day: 4, refund_ratio: 0.5, daily_fee: 600 });
    expect(plan.festival_bonuses).toEqual([{ label: '端午禮金', amount: 2000 }]);
  });

  it('9 the parent checks the prices against the paper', async () => {
    const card = await say(mom, '收費方式沒問題');
    expect(JSON.stringify(card)).toContain('跟紙本契約一樣嗎？');
    expect(await actions.postback(mom.id, button(card, 'la_plan_check'))).toBe('已核對收費方式，跟紙本一樣');
    expect((await prisma.childRatePlan.findUniqueOrThrow({ where: { child_id: kid.id } })).parent_checked_by).toBe(mom.id);
  });

  it('10 the caregiver sees the code, then activates the parent with it', async () => {
    const inv = await invitations.createInvitation(caregiver.id, { childId: kid.id, targetRole: 'GUARDIAN' });
    await invitations.acceptInvitation(dad.id, inv.token, true);
    const code = dad.id.slice(-6);
    expect((await say(caregiver, '啟用家長'))!.text).toContain(`核對碼 ${code}`);
    expect((await say(caregiver, '啟用 000000'))!.text).toContain('對不上');
    expect((await say(caregiver, `啟用 ${code}`))!.text).toMatch(/^已啟用湯圓的家長/);
    expect(await prisma.accessGrant.count({ where: { user_id: dad.id, child_id: kid.id, role: 'GUARDIAN', revoked_at: null } })).toBe(1);
  });

  it('11–14 city, diapers, name and birthday, archive, group code', async () => {
    expect((await say(caregiver, '縣市 新北'))!.text).toBe('已設定縣市：新北市。這裡宣布颱風假時，會算成假日');
    expect((await say(mom, '縣市 新北市'))!.text).toBe('縣市由保母設定喔');
    expect((await say(caregiver, '尿布還剩 20 片'))!.text).toContain('還剩 20 片');
    expect((await say(caregiver, '尿布還剩 18 片'))!.text).toContain('快用完時會提醒家長');
    expect((await prisma.supplyStock.findFirstOrThrow({ where: { child_id: kid.id } })).count).toBe(20);
    expect((await say(caregiver, '湯圓生日 2025/3/2'))!.text).toBe('已把湯圓的生日改成 2025/03/02');
    expect((await say(mom, '湯圓改名叫小湯圓'))!.text).toBe('寶寶的資料由保母修改喔');
    expect((await say(caregiver, '綁定群組'))!.text).toMatch(/綁定 \d{6}/);
    const card = await say(caregiver, '封存湯圓');
    expect(JSON.stringify(card)).toContain('確定封存湯圓？');
    expect(await actions.postback(caregiver.id, button(card, 'la_archive'))).toMatch(/^已封存湯圓。要恢復或刪除/);
    expect((await prisma.child.findUniqueOrThrow({ where: { id: kid.id } })).archived_at).not.toBeNull();
    await prisma.child.update({ where: { id: kid.id }, data: { archived_at: null } });
    expect((await say(caregiver, '湯圓改名叫小湯圓'))!.text).toBe('已把「湯圓」改名為「小湯圓」');
  });
});
