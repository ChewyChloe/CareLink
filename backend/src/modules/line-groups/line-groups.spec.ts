import { RATE_PLAN_TEMPLATES } from '../billing/rate-plan';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { MessageEncryptionService } from '../line/crypto/message-encryption.service';
import { LineWebhookService } from '../line/line-webhook.service';
import { AiService } from '../ai/ai.service';
import { DraftService } from '../care/draft.service';
import { ManualEventService } from '../care/manual-event.service';
import { SupplyReminderService } from '../handoff/supply-reminder.service';
import { ExtractionWorker } from '../jobs/extraction.worker';
import { ArrangementsService, taipeiToday } from '../arrangements/arrangements.service';
import { GROUP_TEXT, LineGroupsService, parseLinkText } from './line-groups.service';
import { NO_CHILDREN_TEXT, NOT_RECORDED_TEXT, NOTHING_FOUND_TEXT } from '../jobs/extraction.worker';

describe('parseLinkText', () => {
  it('reads the code in the forms people type', () => {
    expect(parseLinkText('綁定 123456')).toBe('123456');
    expect(parseLinkText(' 綁定１２３４５６ ')).toBe('123456');
    expect(parseLinkText('綁定 12345')).toBeNull();
    expect(parseLinkText('今天綁定 123456 好嗎')).toBeNull();
  });
});

describe('LINE groups (live PostgreSQL)', () => {
  jest.setTimeout(30000);
  const prisma = new PrismaService();
  const run = crypto.randomUUID().slice(0, 8);
  const channel = `grp-${run}`;
  const lineGroupId = `Cgroup${run}`;
  const config: any = { get: (k: string) => ({ MESSAGE_ENCRYPTION_KEY: '01234567890123456789012345678901', LINE_PROVIDER_ID: 'ci' } as any)[k] };
  const encryption = new MessageEncryptionService(config);
  const replies: string[] = [];
  const pushes: string[] = [];
  const line: any = {
    replyTextMessage: async (_t: string, text: string) => { replies.push(text); return true; },
    pushFlexMessage: async (to: string) => { pushes.push(to); return true; },
    pushTextMessage: async (to: string) => { pushes.push(to); return true; },
  };
  const webhook = new LineWebhookService(prisma, encryption, config, undefined, line);
  const groups = new LineGroupsService(prisma);
  const arrangements = new ArrangementsService(prisma);
  const answering = new LineWebhookService(prisma, encryption, config, undefined, line, undefined, undefined, arrangements);
  const extraction = new ExtractionWorker(prisma, new AiService({ get: () => undefined } as any), encryption, line, config, new DraftService(prisma), new SupplyReminderService(prisma));
  let caregiver: any, mom: any, auntie: any, big: any, small: any, other: any;
  const users: string[] = [];
  const children: string[] = [];
  let n = 0;

  const user = async (name: string) => {
    const u = await prisma.user.create({ data: { line_provider_id: 'ci', line_sub: `U${name}${run}` } });
    users.push(u.id); return u;
  };
  const child = async (alias: string) => {
    const c = await prisma.child.create({ data: { display_alias: alias, created_by: caregiver.id } });
    children.push(c.id);
    const rel = await prisma.careRelationship.create({ data: { child_id: c.id, caregiver_user_id: caregiver.id, starts_at: new Date() } });
    await prisma.accessGrant.create({ data: { user_id: caregiver.id, child_id: c.id, relationship_id: rel.id, role: 'CAREGIVER', scopes: ['CARE_READ', 'CARE_WRITE', 'HANDOFF_WRITE'] } });
    await prisma.accessGrant.create({ data: { user_id: mom.id, child_id: c.id, relationship_id: rel.id, role: 'GUARDIAN', scopes: ['CARE_READ', 'CARE_WRITE'] } });
    return c;
  };
  const event = (type: string, from: any, extra: Record<string, any> = {}) => ({
    type, mode: 'active', timestamp: Date.now(), webhookEventId: `${run}-${++n}`, deliveryContext: { isRedelivery: false },
    replyToken: `reply-${n}`, source: { type: 'group', groupId: lineGroupId, userId: from?.line_sub }, ...extra,
  }) as any;
  const say = (from: any, text: string) => webhook.handleWebhook({ destination: channel, events: [event('message', from, { message: { id: `m${run}-${++n}`, type: 'text', text } })] } as any, channel);

  beforeAll(async () => {
    await prisma.$connect();
    caregiver = await user('care'); mom = await user('mom'); auntie = await user('auntie');
    big = await child('湯圓'); small = await child('湯包'); other = await child('別家');
    // "other" belongs to another caregiver's care for this test: drop this caregiver's grant on it
    await prisma.accessGrant.updateMany({ where: { child_id: other.id, user_id: caregiver.id }, data: { revoked_at: new Date() } });
  });
  beforeEach(() => { replies.length = 0; pushes.length = 0; });

  afterAll(async () => {
    await prisma.lineGroup.deleteMany({ where: { channel_id: channel } });
    await prisma.lineGroupLinkCode.deleteMany({ where: { created_by: { in: users } } });
    const msgs = await prisma.sourceMessage.findMany({ where: { channel_id: channel }, select: { id: true } });
    const ev = await prisma.careEvent.findMany({ where: { child_id: { in: children } }, select: { id: true } });
    await prisma.careEventRevision.deleteMany({ where: { care_event_id: { in: ev.map((e) => e.id) } } });
    await prisma.attendanceSession.deleteMany({ where: { relationship: { child_id: { in: children } } } }).catch(() => undefined);
    await prisma.careEvent.deleteMany({ where: { child_id: { in: children } } });
    await prisma.auditLog.deleteMany({ where: { actor_user_id: { in: users } } }).catch(() => undefined);
    await prisma.draftBatch.deleteMany({ where: { source_message_id: { in: msgs.map((m) => m.id) } } });
    const tasks = await prisma.supplyTask.findMany({ where: { relationship: { child_id: { in: children } } }, select: { id: true } });
    await prisma.job.deleteMany({ where: { dedupe_key: { in: tasks.map((t) => `supply:${t.id}`) } } });
    await prisma.supplyTask.deleteMany({ where: { id: { in: tasks.map((t) => t.id) } } });
    await prisma.supplyDraft.deleteMany({ where: { OR: [{ child_id: { in: children } }, { created_by: { in: users } }] } });
    await prisma.supplyStock.deleteMany({ where: { child_id: { in: children } } });
    await prisma.job.deleteMany({ where: { dedupe_key: { contains: channel } } });
    await prisma.sourceMessage.deleteMany({ where: { channel_id: channel } });
    await prisma.webhookReceipt.deleteMany({ where: { channel_id: channel } });
    await prisma.accessGrant.deleteMany({ where: { child_id: { in: children } } });
    await prisma.careRelationship.deleteMany({ where: { child_id: { in: children } } });
    await prisma.child.deleteMany({ where: { id: { in: children } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  });

  it('only the caregiver makes a code, and only for their own children', async () => {
    await expect(groups.createCode(mom.id, [big.id])).rejects.toThrow('只有照顧孩子的保母');
    await expect(groups.createCode(caregiver.id, [big.id, other.id])).rejects.toThrow('只有照顧孩子的保母');
    const c = await groups.createCode(caregiver.id, [big.id, small.id]);
    expect(c.text).toMatch(/^綁定 \d{6}$/);
  });

  it('says how to link when added to a group, and ignores the group until linked', async () => {
    await webhook.handleWebhook({ destination: channel, events: [event('join', null)] } as any, channel);
    expect(replies).toEqual([GROUP_TEXT.joined]);
    const [r] = await say(mom, '12:30喝120');
    expect(r.status).toBe('group_not_linked');
    expect(await prisma.sourceMessage.count({ where: { channel_id: channel } })).toBe(0);
  });

  it('links brothers and sisters to one group when the caregiver posts the code', async () => {
    const c = await groups.createCode(caregiver.id, [big.id, small.id]);
    expect((await say(mom, c.text))[0].status).toBe('group_link_refused');
    expect(replies).toEqual([GROUP_TEXT.notOwner]);
    expect((await say(caregiver, c.text))[0].status).toBe('group_linked');
    expect(replies[1]).toBe(GROUP_TEXT.linked(['湯圓', '湯包']));
    expect((await say(caregiver, c.text))[0].status).toBe('group_link_refused'); // used once only
    const s = await groups.status(mom.id, small.id);
    expect(s.linked).toBe(true);
    expect(s.children.map((x) => x.name).sort()).toEqual(['湯包', '湯圓'].sort());
  });

  it('a group message is saved as a record without posting anything back', async () => {
    const c = await groups.createCode(caregiver.id, [big.id]); // just 湯圓 now: 湯包 keeps its link
    await say(caregiver, c.text);
    await groups.unlink(caregiver.id, small.id);
    replies.length = 0;
    const [r] = await say(caregiver, '12:30喝奶120ml');
    expect(r.status).toBe('created');
    const job = await prisma.job.findUniqueOrThrow({ where: { id: r.jobId! } });
    expect(job.payload_refs).toMatchObject({ groupId: expect.any(String) });
    const res = await extraction.processExtractJob(r.jobId!, 'mock');
    expect(res.status).toBe('SUCCEEDED');
    const draft = await prisma.draftBatch.findUniqueOrThrow({ where: { id: res.draftBatchId! } });
    expect(draft).toMatchObject({ status: 'CONFIRMED', child_id: big.id });
    expect(await prisma.careEvent.count({ where: { child_id: big.id, event_type: 'FEED' } })).toBe(1);
    expect(pushes).toEqual([]);
    expect(replies).toEqual([]);
    // something unclear (no time) waits in the app as a draft, still without a word in the group
    const [r2] = await say(caregiver, '喝奶100');
    const res2 = await extraction.processExtractJob(r2.jobId!, 'mock');
    expect((await prisma.draftBatch.findUniqueOrThrow({ where: { id: res2.draftBatchId! } })).status).toBe('NEEDS_INPUT');
    expect(pushes).toEqual([]);
  });

  it('a group voice note whose numbers are in doubt is not saved: the speaker gets a private card', async () => {
    const flexes: any[] = [];
    const flexTo = line.pushFlexMessage;
    line.pushFlexMessage = async (to: string, _alt: string, body: any) => { pushes.push(to); flexes.push(body); return true; };
    const before = await prisma.careEvent.count({ where: { child_id: big.id } });
    const [r] = await say(caregiver, '15:10喝奶130ml');
    const job = await prisma.job.findUniqueOrThrow({ where: { id: r.jobId! } });
    await prisma.job.update({ where: { id: job.id }, data: { payload_refs: { ...(job.payload_refs as any), fromVoice: true, checkNumbers: true } } });
    const res = await extraction.processExtractJob(r.jobId!, 'mock');
    line.pushFlexMessage = flexTo;
    expect((await prisma.draftBatch.findUniqueOrThrow({ where: { id: res.draftBatchId! } })).status).toBe('PENDING_CONFIRMATION');
    expect(await prisma.careEvent.count({ where: { child_id: big.id } })).toBe(before);
    expect(pushes).toEqual([caregiver.line_sub]);
    expect(replies).toEqual([]);
    expect(JSON.stringify(flexes[0])).toContain('語音裡的數字聽得不太確定');
    expect(JSON.stringify(flexes[0])).toContain('action=confirm_draft');
  });

  it("the caregiver's clear ask for supplies in the group becomes a 交班 item; a vague one or a parent's waits in the app", async () => {
    const tasks = () => prisma.supplyTask.findMany({ where: { relationship: { child_id: big.id } } });
    const [r] = await say(caregiver, '尿布剩5片，明天記得補M號一包');
    await extraction.processExtractJob(r.jobId!, 'mock');
    const [task] = await tasks();
    expect(task).toMatchObject({ item_name: '尿布', size: 'M', status: 'PENDING', assigned_to: mom.id });
    expect(await prisma.supplyDraft.findFirst({ where: { id: task.draft_id! } })).toMatchObject({ status: 'CONFIRMED' });

    const [r2] = await say(caregiver, '濕紙巾好像快沒了');
    await extraction.processExtractJob(r2.jobId!, 'mock');
    const [r3] = await say(mom, '明天幫寶寶帶奶粉一罐');
    await extraction.processExtractJob(r3.jobId!, 'mock');
    expect(await tasks()).toHaveLength(1);
    expect(await prisma.supplyDraft.count({ where: { child_id: big.id, status: 'PENDING_CONFIRMATION' } })).toBe(2);
    expect(replies).toEqual([]);
  });

  it('a message from someone not caring for the child records nothing', async () => {
    const [r] = await say(auntie, '13:00喝100');
    const res = await extraction.processExtractJob(r.jobId!, 'mock');
    expect(res.status).toBe('DEAD');
    expect(pushes).toEqual([]);
  });

  it('when the account leaves the group, notices go back to private messages', async () => {
    await webhook.handleWebhook({ destination: channel, events: [event('leave', null)] } as any, channel);
    expect((await groups.status(caregiver.id, big.id)).linked).toBe(false);
  });

  it('in a private chat, tells someone with no child yet why nothing was recorded', async () => {
    const stranger = await user('stranger');
    replies.length = 0;
    const [r] = await webhook.handleWebhook({ destination: channel, events: [{ ...event('message', stranger, { message: { id: `m${run}-${++n}`, type: 'text', text: '11:40 喝奶 150' } }), source: { type: 'user', userId: stranger.line_sub } }] } as any, channel);
    const res = await extraction.processExtractJob(r.jobId!, 'mock');
    expect(res.status).toBe('DEAD');
    expect(replies).toEqual([NO_CHILDREN_TEXT]);
  });

  it('in a private chat, one message about two babies becomes a card for each baby', async () => {
    pushes.length = 0;
    const private_ = (text: string) => webhook.handleWebhook({ destination: channel, events: [{ ...event('message', caregiver, { message: { id: `m${run}-${++n}`, type: 'text', text } }), source: { type: 'user', userId: caregiver.line_sub } }] } as any, channel);
    const [r] = await private_('湯圓 11:40喝奶150ml，湯包 12:10喝奶120ml');
    const res = await extraction.processExtractJob(r.jobId!, 'mock');
    expect(res.status).toBe('SUCCEEDED');
    const first = await prisma.draftBatch.findUniqueOrThrow({ where: { id: res.draftBatchId! } });
    const drafts = await prisma.draftBatch.findMany({ where: { source_message_id: first.source_message_id } });
    expect(drafts.map((d) => d.child_id).sort()).toEqual([big.id, small.id].sort());
    for (const d of drafts) {
      expect(d.status).toBe('PENDING_CONFIRMATION');
      expect((d.items as any[]).map((i) => i.event_type)).toEqual(['FEED']);
    }
    const amounts = Object.fromEntries(drafts.map((d) => [d.child_id, (d.items as any[])[0].payload.amount_ml]));
    expect(amounts).toEqual({ [big.id]: 150, [small.id]: 120 });
    expect(pushes).toEqual([caregiver.line_sub, caregiver.line_sub]);
  });

  it('in a private chat, a message with only a supply need gets the supply card and no empty record card', async () => {
    pushes.length = 0;
    const flexes: any[] = [];
    const spy = jest.spyOn(line, 'pushFlexMessage').mockImplementation(async (...a: any[]) => { flexes.push(a[2]); pushes.push(a[0]); return true; });
    const private_ = (text: string) => webhook.handleWebhook({ destination: channel, events: [{ ...event('message', caregiver, { message: { id: `m${run}-${++n}`, type: 'text', text } }), source: { type: 'user', userId: caregiver.line_sub } }] } as any, channel);
    const [r] = await private_('尿布剩5片，明天記得補M號一包');
    const res = await extraction.processExtractJob(r.jobId!, 'mock');
    expect(res.status).toBe('SUCCEEDED');
    expect(flexes).toHaveLength(1);
    expect(JSON.stringify(flexes[0])).toContain('action=confirm_supply_draft');
    expect(JSON.stringify(flexes[0])).toContain('M 號');
    expect((await prisma.draftBatch.findUniqueOrThrow({ where: { id: res.draftBatchId! } })).status).toBe('CANCELLED');
    spy.mockRestore();
  });

  it('in a private chat, says so when a message could not be turned into records', async () => {
    const texts: string[] = [];
    const lineSpy: any = { ...line, pushTextMessage: async (_to: string, text: string) => { texts.push(text); return true; } };
    const broken: any = { extractCareEvents: async () => { throw Object.assign(new Error('overloaded'), { status: 529 }); } };
    const failing = new ExtractionWorker(prisma, broken, encryption, lineSpy, config, new DraftService(prisma));
    const [r] = await webhook.handleWebhook({ destination: channel, events: [{ ...event('message', caregiver, { message: { id: `m${run}-${++n}`, type: 'text', text: '11:40 喝奶 150ml' } }), source: { type: 'user', userId: caregiver.line_sub } }] } as any, channel);
    let res: any;
    for (let i = 0; i < 5 && res?.status !== 'DEAD'; i++) {
      await prisma.job.update({ where: { id: r.jobId! }, data: { next_run_at: new Date(0) } });
      res = await failing.processExtractJob(r.jobId!, 'mock');
    }
    expect(res.status).toBe('DEAD');
    expect(texts).toEqual([NOT_RECORDED_TEXT]);
  });

  it('in a private chat, 延托 becomes a request to the parents; a message with nothing in it gets words, not a card', async () => {
    const texts: string[] = [];
    const lineSpy: any = { ...line, replyTextMessage: async () => false, pushTextMessage: async (_to: string, text: string) => { texts.push(text); return true; }, pushFlexMessage: async () => { texts.push('CARD'); return true; } };
    const worker = new ExtractionWorker(prisma, new AiService({ get: () => undefined } as any), encryption, lineSpy, config, new DraftService(prisma), new SupplyReminderService(prisma), arrangements);
    const say = async (text: string) => {
      const [r] = await webhook.handleWebhook({ destination: channel, events: [{ ...event('message', caregiver, { message: { id: `m${run}-${++n}`, type: 'text', text } }), source: { type: 'user', userId: caregiver.line_sub } }] } as any, channel);
      return worker.processExtractJob(r.jobId!, 'mock');
    };
    await say('延托 30 分鐘');
    expect(texts.pop()).toContain('要幫哪個寶寶安排延托');
    await say('湯圓 延托到 18:30');
    expect(texts.pop()).toMatch(/^已幫湯圓提出\d+\/\d+ 延托，18:30 接\n等家長回覆/);
    const made = await prisma.careArrangement.findMany({ where: { requested_by: caregiver.id, kind: 'OVERTIME', end_time: '18:30' } });
    expect(made).toHaveLength(1);
    expect(await prisma.job.count({ where: { kind: 'ARRANGEMENT_NOTICE', dedupe_key: `arrangement:${made[0].id}:REQUESTED` } })).toBe(1);
    await prisma.job.deleteMany({ where: { dedupe_key: `arrangement:${made[0].id}:REQUESTED` } });
    await prisma.careArrangement.deleteMany({ where: { id: made[0].id } });

    // Without a contract end time it cannot be worked out: asked, with where to set it.
    await say('湯圓延托 30分鐘');
    expect(texts.pop()).toMatch(/^湯圓的收費方式還沒填寫日托時間/);
    // With the contract's 18:00, 30 minutes more is 18:30: nothing to ask.
    await prisma.childRatePlan.create({ data: { child_id: big.id, template: 'NEW_BABY', plan: RATE_PLAN_TEMPLATES.NEW_BABY as any, updated_by: caregiver.id } });
    await say('湯圓延托 30分鐘');
    expect(texts.pop()).toMatch(/^已幫湯圓提出\d+\/\d+ 延托，18:30 接/);
    const fromPlan = await prisma.careArrangement.findMany({ where: { requested_by: caregiver.id, kind: 'OVERTIME', end_time: '18:30' } });
    await prisma.job.deleteMany({ where: { kind: 'ARRANGEMENT_NOTICE', dedupe_key: { in: fromPlan.map((a: any) => `arrangement:${a.id}:REQUESTED`) } } });
    await prisma.careArrangement.deleteMany({ where: { id: { in: fromPlan.map((a: any) => a.id) } } });
    await prisma.childRatePlan.delete({ where: { child_id: big.id } });

    await say('哈囉');
    expect(texts).toEqual([NOTHING_FOUND_TEXT]);
  });

  it('in a private chat, 跟昨天一樣 makes a card from yesterday; with nothing yesterday it says so', async () => {
    const texts: string[] = [];
    const cards: any[] = [];
    const lineSpy: any = { ...line, replyTextMessage: async () => false, pushTextMessage: async (_to: string, text: string) => { texts.push(text); return true; }, pushFlexMessage: async (_to: string, alt: string) => { cards.push(alt); return true; } };
    const worker = new ExtractionWorker(prisma, new AiService({ get: () => undefined } as any), encryption, lineSpy, config, new DraftService(prisma), new SupplyReminderService(prisma), arrangements);
    const say = async (text: string) => {
      const [r] = await webhook.handleWebhook({ destination: channel, events: [{ ...event('message', caregiver, { message: { id: `m${run}-${++n}`, type: 'text', text } }), source: { type: 'user', userId: caregiver.line_sub } }] } as any, channel);
      return worker.processExtractJob(r.jobId!, 'mock');
    };
    await say('湯包 跟昨天一樣');
    expect(texts.pop()).toBe('湯包昨天到這個時間沒有喝奶、副食品的紀錄，沒辦法照抄');

    const at = new Date(Date.now() - 25 * 3600_000);
    await new ManualEventService(prisma).createManualEvent(small.id, caregiver.id, { event_type: 'FEED', occurred_at: at.toISOString(), payload: { amount: 130, unit: 'ml', milk_type: 'FORMULA' } } as any);
    const res = await say('湯包 跟昨天一樣');
    expect(cards).toEqual(['湯包照昨天的紀錄，請確認']);
    const draft = await prisma.draftBatch.findUniqueOrThrow({ where: { id: (await prisma.draftBatch.findFirstOrThrow({ where: { child_id: small.id, model_id: 'same-as-yesterday' }, orderBy: { created_at: 'desc' } })).id } });
    expect(draft.status).toBe('PENDING_CONFIRMATION');
    expect((draft.items as any[]).map((i) => [i.event_type, i.payload.amount])).toEqual([['FEED', 130]]);
    expect(res.status).toBe('SUCCEEDED');
  });

  it('a card goes out even when the caregiver has several babies and the message names none', async () => {
    pushes.length = 0;
    const [r] = await webhook.handleWebhook({ destination: channel, events: [{ ...event('message', caregiver, { message: { id: `m${run}-${++n}`, type: 'text', text: '11:40 喝奶 150ml' } }), source: { type: 'user', userId: caregiver.line_sub } }] } as any, channel);
    const res = await extraction.processExtractJob(r.jobId!, 'mock');
    expect(res.status).toBe('SUCCEEDED');
    expect((await prisma.draftBatch.findUniqueOrThrow({ where: { id: res.draftBatchId! } }))).toMatchObject({ child_id: null, status: 'NEEDS_INPUT' });
    expect(pushes).toEqual([caregiver.line_sub]);

    // replying with just the name fills it in: a new card for 湯圓, and the old one is gone
    const [r2] = await webhook.handleWebhook({ destination: channel, events: [{ ...event('message', caregiver, { message: { id: `m${run}-${++n}`, type: 'text', text: '湯圓' } }), source: { type: 'user', userId: caregiver.line_sub } }] } as any, channel);
    const res2 = await extraction.processExtractJob(r2.jobId!, 'mock');
    const filled = await prisma.draftBatch.findUniqueOrThrow({ where: { id: res2.draftBatchId! } });
    expect(filled).toMatchObject({ child_id: big.id, status: 'PENDING_CONFIRMATION' });
    expect((filled.items as any[]).map((i) => [i.event_type, i.payload.amount_ml])).toEqual([['FEED', 150]]);
    expect((await prisma.draftBatch.findUniqueOrThrow({ where: { id: res.draftBatchId! } })).status).toBe('CANCELLED');
    expect(pushes).toEqual([caregiver.line_sub, caregiver.line_sub]);
  });

  it('answers a 托育安排 from the 可以 / 這次沒辦法 buttons, in the group or in private', async () => {
    const tap = (from: any, data: string, source: 'group' | 'user' = 'group') => answering.handleWebhook({ destination: channel, events: [{
      ...event('postback', from, { postback: { data } }),
      ...(source === 'user' ? { source: { type: 'user', userId: from.line_sub } } : {}),
    }] } as any, channel);
    const a = await arrangements.create(caregiver.id, big.id, { care_date: taipeiToday(), kind: 'OVERTIME', end_time: '19:00' });
    const b = await arrangements.create(caregiver.id, big.id, { care_date: taipeiToday(), kind: 'OVERTIME', end_time: '20:00' });
    try {
      // the one who asked cannot answer
      expect((await tap(caregiver, `action=arrangement_reply&id=${a.id}&decision=ACCEPT&v=1`))[0].status).toBe('postback_failed');
      expect(replies).toEqual(['這是你提出的安排，要等對方回覆喔']);
      // in the group: answered quietly, the answer card that follows says it
      replies.length = 0;
      expect((await tap(mom, `action=arrangement_reply&id=${a.id}&decision=ACCEPT&v=1`))[0].status).toBe('confirmed');
      expect(replies).toEqual([]);
      expect((await prisma.careArrangement.findUnique({ where: { id: a.id } }))!.status).toBe('ACCEPTED');
      // tapping again on the old card
      expect((await tap(mom, `action=arrangement_reply&id=${a.id}&decision=DECLINE&v=1`))[0].status).toBe('postback_failed');
      expect(replies[0]).toContain('已經回覆過');
      // in a private chat a short line comes back
      replies.length = 0;
      expect((await tap(mom, `action=arrangement_reply&id=${b.id}&decision=DECLINE&v=1`, 'user'))[0].status).toBe('confirmed');
      expect(replies).toEqual(['已回覆這次沒辦法：' + b.summary]);
    } finally {
      await prisma.job.deleteMany({ where: { dedupe_key: { in: [a.id, b.id].flatMap((id) => ['REQUESTED', 'ACCEPTED', 'DECLINED'].map((e) => `arrangement:${id}:${e}`)) } } });
      await prisma.careArrangement.deleteMany({ where: { id: { in: [a.id, b.id] } } });
    }
  });
});
