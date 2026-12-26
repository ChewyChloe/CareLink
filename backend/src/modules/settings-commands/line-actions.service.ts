import { forecastOn } from '../handoff/supply-forecast.service';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { TimelineService } from '../care/timeline.service';
import { BillsService } from '../bills/bills.service';
import { ArrangementsService } from '../arrangements/arrangements.service';
import { describeArrangement } from '../arrangements/arrangement-text';
import { InvitationsService } from '../relationships/invitations.service';
import { CalendarService } from '../calendar/calendar.service';
import { LineGroupsService } from '../line-groups/line-groups.service';
import { PhotosService } from '../photos/photos.service';
import { noticeTargets } from '../notifications/notice-delivery';
import { recordLabel } from '../care/duplicate-check';
import { FlexFormat } from '../line/flex/flex-format';
import { C, assetBase, bubble, cardHeader, factRow, softButton, sunButton, text } from '../line/flex/card-style';
import { birthDateProblem } from './settings-command';
import {
  dayOf, parseAbsence, parseActivate, parseArrangementAnswer, parseArrangementCancel, parseBill, parseCash, parseChildEdit,
  parseCity, parseDiaperCount, parseGroupCode, parseInstruction, parsePlanCheck, parseRecordEdit, RecordEdit,
} from './line-actions';

export interface ActionInput {
  text: string;
  userId: string;
  children: Array<{ id: string; displayAlias: string }>;
  inGroup: boolean;
  now: Date;
}

/** What to send: an answer in the chat, and messages to other people (e.g. the caregiver). */
export interface ActionReply {
  text?: string;
  flex?: { alt: string; contents: any };
  push?: Array<{ to: string; text?: string; alt?: string; flex?: any }>;
}

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}（${WEEK[new Date(`${iso}T00:00:00Z`).getUTCDay()]}）`;
const hm = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
const dayKey = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(d);
const money = (n: number) => `${n.toLocaleString('en-US')} 元`;
const PARENT = ['GUARDIAN', 'CO_PARENT', 'PARENT'];
const KIND_LABEL: Record<string, string> = { SICK: '病假', PERSONAL: '事假' };
const no = (label = '先不要') => softButton(label, { type: 'postback', label, data: 'action=la_no', displayText: label });
const yes = (label: string, data: string) => sunButton(label, { type: 'postback', label, data, displayText: label });

/** Fetches what a LINE user sent (a photo). Tests swap in a fake. */
export type ContentFetcher = (messageId: string) => Promise<{ ok: boolean; status: number; body: Buffer }>;
const fetchFromLine: ContentFetcher = async (messageId) => {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token) return { ok: false, status: 0, body: Buffer.alloc(0) };
  const res = await fetch(`https://api-data.line.me/v2/bot/message/${encodeURIComponent(messageId)}/content`, { headers: { Authorization: `Bearer ${token}` } });
  return { ok: res.ok, status: res.status, body: res.ok ? Buffer.from(await res.arrayBuffer()) : Buffer.alloc(0) };
};

export const LINE_PHOTO_KIND = 'LINE_PHOTO';

/**
 * The rest of what can be done from a LINE message. Each goes through the same service as the
 * app, so the same people may do the same things. Anything that cannot be taken back easily
 * (taking back a record, sending a bill, archiving a child) is shown as a card first and done
 * only when 確認 is tapped.
 */
@Injectable()
export class LineActionsService {
  private readonly logger = new Logger(LineActionsService.name);
  fetchContent: ContentFetcher = fetchFromLine;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly timeline?: TimelineService,
    @Optional() private readonly bills?: BillsService,
    @Optional() private readonly arrangements?: ArrangementsService,
    @Optional() private readonly invitations?: InvitationsService,
    @Optional() private readonly calendar?: CalendarService,
    @Optional() private readonly groups?: LineGroupsService,
    @Optional() private readonly photos?: PhotosService,
  ) {}

  // ---------------------------------------------------------------- reading a message

  async handle(i: ActionInput): Promise<ActionReply | null> {
    const t = i.text;
    const edit = parseRecordEdit(t);
    if (edit && this.timeline) return this.recordEdit(i, edit);
    const cancel = parseArrangementCancel(t, i.now);
    if (cancel && this.arrangements) return this.cancelArrangement(i, cancel.date, cancel.kind);
    const cash = parseCash(t, i.now);
    if (cash && this.bills) return this.cash(i, cash.date, cash.type);
    const bill = parseBill(t, i.now);
    if (bill && this.bills) return this.bill(i, bill);
    const absence = parseAbsence(t, i.now);
    if (absence && this.bills) return this.absence(i, absence);
    if (parsePlanCheck(t) && this.bills) return this.planCheck(i);
    const activate = parseActivate(t);
    if (activate && this.invitations) return this.activate(i, activate.code);
    const city = parseCity(t);
    if (city && this.calendar) return this.city(i, city);
    const diapers = parseDiaperCount(t);
    if (diapers !== null) return this.diapers(i, diapers);
    const child = parseChildEdit(t);
    if (child) return this.childEdit(i, child);
    const group = parseGroupCode(t);
    if (group && this.groups) return this.groupCode(i, group.named);
    const instruction = parseInstruction(t);
    if (instruction && this.timeline) {
      const r = await this.instruction(i, instruction.content, instruction.type);
      if (r) return r;
    }
    const answer = parseArrangementAnswer(t);
    if (answer && this.arrangements) return this.answerArrangement(i, answer);
    return null;
  }

  private pick(i: ActionInput, name?: string | null) {
    const named = i.children.filter((c) => c.displayAlias && (name ? c.displayAlias === name || name.includes(c.displayAlias) : i.text.includes(c.displayAlias)));
    return named.length ? named : name ? [] : i.children;
  }
  private async roleOf(userId: string, childId: string) {
    const g = await this.prisma.accessGrant.findFirst({ where: { user_id: userId, child_id: childId, revoked_at: null }, select: { role: true } });
    return g?.role || null;
  }
  private async caregiversOf(childId: string) {
    return noticeTargets(this.prisma, childId, { audience: 'CAREGIVERS', preferGroup: false });
  }
  private one(i: ActionInput, what: string, example: string): { child?: { id: string; displayAlias: string }; reply?: ActionReply } {
    const kids = this.pick(i);
    if (kids.length === 1) return { child: kids[0] };
    return { reply: { text: `要${what}哪個寶寶？請在訊息裡寫名字，例如「${kids[0]?.displayAlias || '湯圓'} ${example}」` } };
  }

  // 1 ------------------------------------------------------------ change or take back a record

  private async recordEdit(i: ActionInput, e: RecordEdit): Promise<ActionReply> {
    const { child, reply } = this.one(i, '改', i.text.trim());
    if (!child) return reply!;
    if (PARENT.includes((await this.roleOf(i.userId, child.id)) || '')) return { text: '紀錄由保母修改。可以直接跟保母說哪一筆要修改' };
    const today = dayKey(i.now);
    const events = await this.prisma.careEvent.findMany({
      where: { child_id: child.id, ...(e.types ? { event_type: { in: e.types } } : {}), ...(e.latest && !e.at && !e.types ? { created_by: i.userId } : {}) },
      include: { revisions: true }, orderBy: { created_at: 'desc' }, take: 60,
    });
    const live = events.map((ev) => ({ ev, rev: ev.revisions.find((r) => r.id === ev.current_revision_id) }))
      .filter((x) => x.rev && x.rev.action !== 'VOID' && dayKey(x.rev.occurred_at) === today)
      .filter((x) => !e.at || hm(x.rev!.occurred_at) === e.at);
    if (!live.length) return { text: `今天找不到${e.at ? ` ${e.at} 的` : ''}${e.types ? recordLabel(e.types[0]) : ''}紀錄。可以到 App 的日誌裡修改` };
    if (live.length > 1 && !e.latest && !e.types) return { text: `${e.at} 有 ${live.length} 筆紀錄，請寫是哪一種，例如「${e.at} 喝奶${e.action === 'VOID' ? '刪掉' : '改成 120'}」` };
    const { ev, rev } = live[0];
    const p = (rev!.payload || {}) as Record<string, any>;
    const label = recordLabel(ev.event_type);
    const before = [hm(rev!.occurred_at), label, FlexFormat.getItemDisplayDetails({ item_index: 0, event_type: ev.event_type, occurred_at: '', payload: p }).summary].filter(Boolean).join(' ');
    let after = '';
    let data = `action=la_edit&e=${ev.id}&r=${rev!.revision_no}`;
    if (e.action === 'VOID') data += '&a=V';
    else if (e.newTime) { after = `${e.newTime} ${label}`; data += `&a=T&v=${e.newTime}`; }
    else if (e.newNumber !== undefined) {
      if (ev.event_type === 'TEMPERATURE') {
        if (e.newNumber < 34 || e.newNumber > 43) return { text: `體溫 ${e.newNumber} 度看起來不對，請再確認` };
        after = `${e.newNumber}°C`;
      } else if (ev.event_type === 'FEED' || ev.event_type === 'MEAL') {
        after = `${e.newNumber}${p.amount_unit ? ` ${p.amount_unit}` : ''}`;
      } else return { text: `${label}沒有可以修改的數字，其他內容請到 App 的日誌修改` };
      data += `&a=N&v=${e.newNumber}`;
    }
    const base = assetBase();
    const contents = bubble([
      cardHeader(base, { sticker: 'journal', tint: C.sunSoft, kicker: `${child.displayAlias}的紀錄`, title: e.action === 'VOID' ? '要刪除這筆嗎？' : '要這樣修改嗎？' }),
      { type: 'box', layout: 'vertical', spacing: 'sm', backgroundColor: C.well, cornerRadius: 'lg', paddingAll: 'md', contents: [
        factRow(e.action === 'VOID' ? '這筆' : '原本', before, true),
        ...(after ? [factRow('改成', after, true)] : []),
      ] },
    ], [yes(e.action === 'VOID' ? '確認刪除' : '確認修改', data), no()]);
    return { flex: { alt: e.action === 'VOID' ? `要刪除 ${before} 嗎？` : `${before} 要改成 ${after} 嗎？`, contents } };
  }

  // 3 ------------------------------------------------------------ a parent's instruction

  private async instruction(i: ActionInput, content: string, type: 'MEDICATION' | 'COMMENT' | 'PICKUP_NOTE'): Promise<ActionReply | null> {
    const kids = this.pick(i);
    const roles = await Promise.all(kids.map((k) => this.roleOf(i.userId, k.id)));
    const mine = kids.filter((_, n) => PARENT.includes(roles[n] || ''));
    if (!mine.length) return null; // the caregiver writing 「提醒保母…」 is an ordinary note
    if (mine.length > 1) return { text: `要交代哪個寶寶的事？例如「交代：${mine[0].displayAlias}${content}」` };
    const child = mine[0];
    await this.timeline!.createGuardianInstruction(child.id, i.userId, { content, instruction_type: type });
    const push = i.inGroup ? [] : (await this.caregiversOf(child.id)).map((t) => ({ to: t.to, text: `${child.displayAlias}的家長交代：${content}` }));
    return { text: `已交代保母：${content}`, push };
  }

  // 4 ------------------------------------------------------------ the child stays home

  private async absence(i: ActionInput, a: { date: string; kind: 'SICK' | 'PERSONAL' | null; receipt: boolean; clear: boolean }): Promise<ActionReply> {
    const { child, reply } = this.one(i, '請假的是', i.text.trim());
    if (!child) return reply!;
    const role = await this.roleOf(i.userId, child.id);
    const when = md(a.date);
    if (role === 'CAREGIVER') {
      if (a.clear) {
        await this.bills!.clearAbsence(i.userId, child.id, a.date);
        return { text: `已取消${child.displayAlias} ${when}的請假` };
      }
      if (a.kind) {
        await this.bills!.setAbsence(i.userId, child.id, a.date, { kind: a.kind, receipt: a.receipt });
        return { text: `已記下${child.displayAlias} ${when}${KIND_LABEL[a.kind]}${a.kind === 'SICK' ? (a.receipt ? '（有收據）' : '（沒有收據）') : ''}` };
      }
      return { flex: this.absenceCard(child, a.date, `${child.displayAlias} ${when}請假`, '是病假還是事假？') };
    }
    // A parent tells the caregiver, who records it with one tap.
    const said = a.clear ? `${child.displayAlias}的家長說 ${when}不請假了` : `${child.displayAlias}的家長說 ${when}請假${a.kind ? `（${KIND_LABEL[a.kind]}${a.receipt ? '，有收據' : ''}）` : ''}`;
    const targets = await this.caregiversOf(child.id);
    const card = a.clear
      ? null
      : this.absenceCard(child, a.date, said, a.kind ? '按一下就記錄' : '是病假還是事假？', a.kind, a.receipt);
    const push = targets.map((t) => (card ? { to: t.to, alt: card.alt, flex: card.contents } : { to: t.to, text: `${said}。要取消的話，傳「取消${when.replace(/（.）/, '')}請假」` }));
    return { text: targets.length ? `已告訴保母：${child.displayAlias} ${when}${a.clear ? '不請假了' : '請假'}` : '保母還沒加 CareLink 好友，請直接告訴保母', push };
  }

  private absenceCard(child: { id: string; displayAlias: string }, date: string, title: string, kicker: string, kind?: 'SICK' | 'PERSONAL' | null, receipt?: boolean) {
    const d = (k: string, r = 0) => `action=la_abs&c=${child.id}&d=${date}&k=${k}&r=${r}`;
    const buttons = kind
      ? [yes(`記下${KIND_LABEL[kind]}`, d(kind, receipt ? 1 : 0)), no('先不要')]
      : [yes('病假（有收據）', d('SICK', 1)), softButton('病假（沒有收據）', { type: 'postback', label: '病假（沒有收據）', data: d('SICK', 0), displayText: '病假' }), softButton('事假', { type: 'postback', label: '事假', data: d('PERSONAL'), displayText: '事假' })];
    return { alt: title, contents: bubble([cardHeader(assetBase(), { sticker: 'calendar', tint: C.sky, kicker, title })], buttons) };
  }

  // 5 ------------------------------------------------------------ the bill

  private latestPeriod(now: Date) {
    const d = dayKey(now);
    const [y, m, day] = d.split('-').map(Number);
    // Near the end of a month the bill is this month's; otherwise last month's.
    if (day >= 25) return `${y}-${String(m).padStart(2, '0')}`;
    const p = new Date(Date.UTC(y, m - 2, 1));
    return `${p.getUTCFullYear()}-${String(p.getUTCMonth() + 1).padStart(2, '0')}`;
  }

  private async bill(i: ActionInput, b: { op: string; period?: string; method?: 'CASH' | 'TRANSFER'; label?: string; amount?: number }): Promise<ActionReply> {
    const { child, reply } = this.one(i, '處理帳單的是', i.text.trim());
    if (!child) return reply!;
    const name = child.displayAlias;
    try {
      if (b.op === 'confirm') {
        const row = b.period ? { period: b.period } : await this.prisma.childBill.findFirst({ where: { child_id: child.id, status: 'SENT' }, orderBy: { period: 'desc' }, select: { period: true } });
        if (!row) return { text: '保母還沒送出帳單喔' };
        await this.bills!.confirm(i.userId, child.id, row.period);
        return { text: `已確認${name} ${Number(row.period.slice(5))} 月的帳單` };
      }
      if (b.op === 'paid' && PARENT.includes((await this.roleOf(i.userId, child.id)) || '')) {
        // A parent saying they paid: the caregiver is told and records it.
        const row = b.period ? { period: b.period } : await this.prisma.childBill.findFirst({ where: { child_id: child.id, status: { in: ['SENT', 'CONFIRMED'] }, paid_at: null }, orderBy: { period: 'desc' }, select: { period: true } });
        if (!row) return { text: '目前沒有要付款的帳單' };
        await this.bills!.claimPaid(i.userId, child.id, row.period, b.method || 'TRANSFER');
        return { text: `已告訴保母${name} ${Number(row.period.slice(5))} 月的費用已付款（${b.method === 'CASH' ? '現金' : '轉帳'}），保母確認收到後你會收到通知` };
      }
      if (b.op === 'paid') {
        const row = b.period ? { period: b.period } : await this.prisma.childBill.findFirst({ where: { child_id: child.id, status: { in: ['SENT', 'CONFIRMED'] }, paid_at: null }, orderBy: { period: 'desc' }, select: { period: true } });
        if (!row) return { text: '沒有等著收款的帳單' };
        const m = Number(row.period.slice(5));
        if (!b.method) {
          const d = (k: string) => `action=la_paid&c=${child.id}&p=${row.period}&m=${k}`;
          return { flex: { alt: `${name} ${m} 月帳單收到錢了嗎？`, contents: bubble([cardHeader(assetBase(), { sticker: 'billing', tint: C.okSoft, kicker: `${name}的帳單`, title: `${m} 月收到的是？` })], [yes('現金', d('CASH')), softButton('轉帳', { type: 'postback', label: '轉帳', data: d('TRANSFER'), displayText: '轉帳' }), no()]) } };
        }
        await this.bills!.setPaid(i.userId, child.id, row.period, b.method);
        return { text: `已記下${name} ${m} 月帳單收到${b.method === 'CASH' ? '現金' : '轉帳'}` };
      }
      const period = b.period || this.latestPeriod(i.now);
      const m = Number(period.slice(5));
      if (b.op === 'extra') {
        const row = await this.prisma.childBill.findUnique({ where: { child_id_period: { child_id: child.id, period } }, select: { extras: true } });
        const extras = [...(((row?.extras as any) || []) as any[]).filter((x) => x.label !== b.label), { key: `x${Date.now()}`, label: b.label!, amount: b.amount! }];
        await this.bills!.setExtras(i.userId, child.id, period, extras.map((x) => ({ key: x.key, label: x.label, amount: x.amount })));
        return { text: `已加到${name} ${m} 月帳單：${b.label} ${money(b.amount!)}` };
      }
      // send: shown first, sent on 確認
      const month: any = await this.bills!.month(i.userId, child.id, period);
      const bill = month?.bill;
      if (!bill) return { text: `${name}還沒填寫收費方式，沒辦法計算帳單` };
      if (bill.missing?.length) return { text: `${m} 月帳單還有金額沒填寫：${bill.missing.join('、')}。請到 App 填寫後再寄出` };
      const contents = bubble([
        cardHeader(assetBase(), { sticker: 'billing', tint: C.sunSoft, kicker: `${name}的帳單`, title: `要寄出 ${m} 月帳單嗎？` }),
        { type: 'box', layout: 'vertical', spacing: 'sm', backgroundColor: C.well, cornerRadius: 'lg', paddingAll: 'md', contents: [
          factRow('應收', money(bill.amount_due), true),
          ...(bill.cash_paid_total ? [factRow('已收現金', money(bill.cash_paid_total))] : []),
        ] },
        text('寄出後家長會在 LINE 收到，可以到 App 查看明細', { size: 'xs', color: C.ink2 }),
      ], [yes('確認寄出', `action=la_bill_send&c=${child.id}&p=${period}`), no()]);
      return { flex: { alt: `要寄出${name} ${m} 月帳單嗎？`, contents } };
    } catch (e: any) {
      return { text: this.why(e, '帳單') };
    }
  }

  // 6 ------------------------------------------------------------ cash on the day

  private async cash(i: ActionInput, date: string, type: 'OVERTIME' | 'TEMP' | 'NIGHT'): Promise<ActionReply> {
    const { child, reply } = this.one(i, '收現金的是', i.text.trim());
    if (!child) return reply!;
    const label = type === 'OVERTIME' ? '延托' : type === 'TEMP' ? '臨托' : '夜托';
    try {
      const period = date.slice(0, 7);
      const month: any = await this.bills!.month(i.userId, child.id, period);
      const lines = (month?.bill?.lines || []).filter((l: any) => l.date === date && (l.key as string).startsWith(`${type}:`));
      if (!lines.length) return { text: `${md(date)}沒有${child.displayAlias}的${label}紀錄，記錄接送後再說一次` };
      for (const l of lines) await this.bills!.setCash(i.userId, child.id, period, l.key, true);
      return { text: `已記錄${child.displayAlias} ${md(date)}的${label}現金收款，月底帳單不會重複計算` };
    } catch (e: any) {
      return { text: this.why(e, '現金') };
    }
  }

  // 7 ------------------------------------------------------------ 托育安排 answered or taken back

  private async answerArrangement(i: ActionInput, decision: 'ACCEPT' | 'DECLINE'): Promise<ActionReply | null> {
    if (!i.children.length) return null;
    const grants = await this.prisma.accessGrant.findMany({ where: { user_id: i.userId, child_id: { in: i.children.map((c) => c.id) }, revoked_at: null }, select: { child_id: true, role: true } });
    const today = new Date(`${dayKey(i.now)}T00:00:00Z`);
    const waiting = (await this.prisma.careArrangement.findMany({
      where: { child_id: { in: grants.map((g) => g.child_id) }, status: 'PENDING', care_date: { gte: today }, requested_by: { not: i.userId } },
      orderBy: { created_at: 'desc' },
    })).filter((a) => grants.some((g) => g.child_id === a.child_id && g.role !== a.requested_role && !(PARENT.includes(g.role) && PARENT.includes(a.requested_role))));
    if (!waiting.length) return null; // a plain 「好」 with nothing to answer goes on as usual
    if (waiting.length > 1) return { text: `有 ${waiting.length} 筆托育安排等你回覆，請按每張卡片上的「可以」或「這次沒辦法」` };
    try {
      const a = await this.arrangements!.respond(i.userId, waiting[0].id, decision, undefined);
      return { text: decision === 'ACCEPT' ? `已回覆可以：${a.summary}` : `已回覆這次沒辦法：${a.summary}` };
    } catch (e: any) {
      return { text: this.why(e, '回覆') };
    }
  }

  private async cancelArrangement(i: ActionInput, date: string | null, kind: string | null): Promise<ActionReply> {
    const today = new Date(`${dayKey(i.now)}T00:00:00Z`);
    const mine = await this.prisma.careArrangement.findMany({
      where: {
        // Their own requests, or any agreed one: once agreed, either side may cancel.
        OR: [{ requested_by: i.userId, status: 'PENDING' }, { status: 'ACCEPTED' }], child_id: { in: this.pick(i).map((c) => c.id) },
        ...(date ? { care_date: new Date(`${date}T00:00:00Z`) } : { care_date: { gte: today } }), ...(kind ? { kind } : {}),
      },
      orderBy: { care_date: 'asc' },
    });
    if (!mine.length) return { text: '找不到還沒結束的這筆托育安排。對方提出、還沒回覆的，請按卡片上的「這次沒辦法」' };
    if (mine.length > 1) return { text: `有 ${mine.length} 筆符合，請寫日期，例如「取消 ${md(dayKey(mine[0].care_date)).replace(/（.）/, '')} 的${kind === 'TEMP' ? '臨托' : kind === 'NIGHT' ? '夜托' : '延托'}」` };
    try {
      await this.arrangements!.cancel(i.userId, mine[0].id);
      return { text: `已取消${describeArrangement({ ...mine[0], care_date: mine[0].care_date.toISOString().slice(0, 10) })}，會通知對方` };
    } catch (e: any) {
      return { text: this.why(e, '取消') };
    }
  }

  // 9 ------------------------------------------------------------ a parent checks the prices

  private async planCheck(i: ActionInput): Promise<ActionReply> {
    const { child, reply } = this.one(i, '核對', '收費方式沒問題');
    if (!child) return reply!;
    if (!PARENT.includes((await this.roleOf(i.userId, child.id)) || '')) return { text: '收費方式由家長核對。家長可以傳「收費方式沒問題」' };
    const row = await this.prisma.childRatePlan.findUnique({ where: { child_id: child.id } });
    if (!row) return { text: '保母還沒填寫收費方式' };
    if (row.parent_checked_at) return { text: '收費方式已經核對過了，保母修改後會再請你核對' };
    const p = row.plan as any;
    const rows = [
      p.monthly?.amount != null ? factRow('月費', money(p.monthly.amount)) : null,
      p.monthly?.start ? factRow('日托時間', `${p.monthly.start} 到 ${p.monthly.end}`) : null,
      factRow('延托', `每小時 ${money(p.overtime_hourly)}${(p.overtime_changes || []).map((c: any) => `，${c.from.replace(/-/g, '/')} 起 ${money(c.hourly)}`).join('')}`),
      factRow('平日臨托', `每小時 ${money(p.temp?.weekday?.hourly)}${p.temp?.weekday?.day_rate ? `，一天 ${money(p.temp.weekday.day_rate)}` : ''}`),
      factRow('假日臨托', `每小時 ${money(p.temp?.holiday?.hourly)}${p.temp?.holiday?.day_rate ? `，一天 ${money(p.temp.holiday.day_rate)}` : ''}`),
      factRow('夜托', `平日 ${money(p.night?.weekday_rate)}，假日 ${money(p.night?.holiday_rate)}`),
      p.meals?.mode === 'PER_DAY' ? factRow('副食費', `平日每天 ${money(p.meals.weekday)}，假日每天 ${money(p.meals.holiday)}`) : p.meals?.mode === 'MONTHLY' ? factRow('副食費', `每月 ${money(p.meals.amount)}${p.meals.from === null ? '，開始餵才收費' : p.meals.from ? `，${p.meals.from.replace(/-/g, '/')} 那個月起收費` : ''}${p.meals.holiday_per_meal ? `；假日每餐 ${money(p.meals.holiday_per_meal)}` : ''}`) : null,
      p.personal_leave ? factRow('請假退費', `連續第 ${p.personal_leave.refund_from_day} 天起退費 ${Math.round(p.personal_leave.refund_ratio * 100)}%`) : null,
    ].filter(Boolean);
    const contents = bubble([
      cardHeader(assetBase(), { sticker: 'journal', tint: C.sunSoft, kicker: `${child.displayAlias}的收費方式`, title: '跟紙本契約一樣嗎？' }),
      { type: 'box', layout: 'vertical', spacing: 'sm', backgroundColor: C.well, cornerRadius: 'lg', paddingAll: 'md', contents: rows },
      text('其他項目（病假退費、禮金）可以到 App 查看', { size: 'xs', color: C.ink2 }),
    ], [yes('跟紙本一樣', `action=la_plan_check&c=${child.id}`), no('有不一樣')]);
    return { flex: { alt: `${child.displayAlias}的收費方式跟紙本一樣嗎？`, contents } };
  }

  // 10 ----------------------------------------------------------- the caregiver activates a parent

  private async activate(i: ActionInput, code: string | null): Promise<ActionReply> {
    if (i.inGroup) return { text: '啟用家長請私訊我' };
    const mine = await this.prisma.accessGrant.findMany({ where: { user_id: i.userId, role: 'CAREGIVER', revoked_at: null }, select: { child_id: true } });
    const waiting = await this.prisma.invitation.findMany({
      where: { child_id: { in: mine.map((g) => g.child_id) }, status: 'ACCEPTED', expires_at: { gt: i.now } },
      include: { child: { select: { display_alias: true } } },
    });
    if (!waiting.length) return { text: mine.length ? '沒有等著啟用的家長。家長要先打開邀請連結按接受' : '只有保母可以啟用家長喔' };
    const codeOf = (inv: any) => String(inv.accepted_by || '').slice(-6).toLowerCase();
    if (!code) {
      const list = waiting.map((w: any) => `${w.child.display_alias}的家長：核對碼 ${codeOf(w)}`).join('\n');
      return { text: `${list}\n\n先跟家長確認他畫面上的核對碼一樣，再傳「啟用 ${codeOf(waiting[0])}」。不一樣的話請不要啟用` };
    }
    const hit = waiting.filter((w) => codeOf(w) === code);
    if (!hit.length) return { text: '這個核對碼對不上等著啟用的家長，請再跟家長確認一次' };
    await this.invitations!.activateInvitation(i.userId, hit[0].id);
    return { text: `已啟用${(hit[0] as any).child.display_alias}的家長，家長現在看得到日誌，也會收到每日摘要` };
  }

  // 11 ----------------------------------------------------------- the caregiver's city

  private async city(i: ActionInput, raw: string): Promise<ActionReply> {
    for (const name of [raw, `${raw}市`, `${raw}縣`]) {
      try {
        const s: any = await this.calendar!.setCity(i.userId, name);
        return { text: `已設定縣市：${s.city}。這裡宣布颱風假時，會算成假日` };
      } catch (e: any) {
        if (e?.status === 403) return { text: '縣市由保母設定喔' };
      }
    }
    return { text: `看不懂「${raw}」是哪個縣市，請寫完整，例如「縣市 新北市」` };
  }

  // 12 ----------------------------------------------------------- diapers counted

  private async diapers(i: ActionInput, count: number): Promise<ActionReply> {
    const { child, reply } = this.one(i, '數尿布的是', `尿布還剩 ${count} 片`);
    if (!child) return reply!;
    await this.prisma.supplyStock.create({ data: { child_id: child.id, item_name: '尿布', kind: 'COUNT', count, recorded_at: i.now, recorded_by: i.userId, source: 'LINE' } });
    // Only promise a reminder when the forecast is switched on.
    return { text: `已記下：${child.displayAlias}的尿布還剩 ${count} 片${forecastOn() ? '。快用完時會提醒家長' : ''}` };
  }

  // 13 ----------------------------------------------------------- name, birthday, archive

  private async childEdit(i: ActionInput, c: { op: string; from?: string; to?: string; name?: string; birthDate?: string }): Promise<ActionReply | null> {
    const name = c.op === 'rename' ? c.from! : c.name!;
    const kids = i.children.filter((k) => k.displayAlias === name);
    if (!kids.length) return c.op === 'archive' || c.op === 'rename' ? null : { text: `找不到叫「${name}」的寶寶` };
    const child = kids[0];
    if ((await this.roleOf(i.userId, child.id)) !== 'CAREGIVER') return { text: '寶寶的資料由保母修改喔' };
    if (c.op === 'rename') {
      const to = c.to!.trim();
      if (!to || to.length > 20) return { text: '名字要 1 到 20 個字' };
      await this.prisma.child.update({ where: { id: child.id }, data: { display_alias: to } });
      return { text: `已把「${name}」改名為「${to}」` };
    }
    if (c.op === 'birthday') {
      const wrong = birthDateProblem(c.birthDate!, i.now);
      if (wrong) return { text: `${wrong}，請再確認` };
      await this.prisma.child.update({ where: { id: child.id }, data: { birth_date: new Date(`${c.birthDate}T00:00:00Z`) } });
      return { text: `已把${name}的生日改成 ${c.birthDate!.replace(/-/g, '/')}` };
    }
    if (i.inGroup) return { text: '封存寶寶請私訊我' };
    const contents = bubble([
      cardHeader(assetBase(), { sticker: 'mascot', tint: C.sunSoft, kicker: '封存寶寶', title: `確定封存${name}？` }),
      text(`封存後，${name}不會再出現在 CareLink，也不會再收到提醒。之前的紀錄會留著，要恢復或刪除可以到 App 的「隱私與資料」`, { size: 'sm', color: C.ink2 }),
    ], [yes('確認封存', `action=la_archive&c=${child.id}`), no()]);
    return { flex: { alt: `確定封存${name}？`, contents } };
  }

  // 14 ----------------------------------------------------------- the code to link a LINE group

  private async groupCode(i: ActionInput, named: string | null): Promise<ActionReply> {
    if (i.inGroup) return { text: '綁定碼請私訊我拿，再貼到群組' };
    const kids = this.pick(i, named);
    if (!kids.length) return { text: `找不到叫「${named}」的寶寶` };
    try {
      const code = await this.groups!.createCode(i.userId, kids.map((k) => k.id));
      return { text: `把下方這段文字貼到${kids.map((k) => k.displayAlias).join('、')}的 LINE 群組（${hm(new Date(code.expiresAt))} 前有效）：\n\n${code.text}\n\n群組要先邀請家長和 CareLink 官方帳號` };
    } catch (e: any) {
      return { text: e?.status === 403 ? '只有保母可以綁定群組喔' : this.why(e, '綁定碼') };
    }
  }

  // 2 ------------------------------------------------------------ a photo sent in a private chat

  /** The card after a photo: which of today's records it goes with. */
  async photoCard(userId: string, jobId: string, now = new Date()): Promise<ActionReply | null> {
    const grants = await this.prisma.accessGrant.findMany({ where: { user_id: userId, revoked_at: null, child: { archived_at: null } }, select: { child_id: true, child: { select: { display_alias: true } } } });
    if (!grants.length) return null;
    const since = new Date(`${dayKey(now)}T00:00:00+08:00`);
    const events = await this.prisma.careEvent.findMany({
      where: { child_id: { in: grants.map((g) => g.child_id) }, created_at: { gte: since } },
      include: { revisions: true }, orderBy: { created_at: 'desc' }, take: 12,
    });
    const live = events.map((ev) => ({ ev, rev: ev.revisions.find((r) => r.id === ev.current_revision_id) })).filter((x) => x.rev && x.rev.action !== 'VOID').slice(0, 4);
    if (!live.length) return { text: '照片要放在紀錄裡。今天還沒有紀錄，先記錄一筆（例如「10:30 活動 公園散步」），再傳一次照片' };
    const alias = (childId: string) => grants.find((g) => g.child_id === childId)?.child?.display_alias || '寶寶';
    const many = new Set(live.map((x) => x.ev.child_id)).size > 1;
    const buttons = live.map(({ ev, rev }) => {
      const label = `${hm(rev!.occurred_at)} ${many ? alias(ev.child_id) : ''}${recordLabel(ev.event_type)}`.slice(0, 40);
      return softButton(label, { type: 'postback', label: label.slice(0, 20), data: `action=la_photo&j=${jobId}&e=${ev.id}`, displayText: `照片放在 ${label}` });
    });
    const contents = bubble([cardHeader(assetBase(), { sticker: 'journal', tint: C.sky, kicker: '收到照片', title: '要放在哪一筆紀錄？' })], [...buttons, no('不用儲存')]);
    return { flex: { alt: '照片要放在哪一筆紀錄？', contents } };
  }

  private async attachPhotos(userId: string, jobId: string, eventId: string): Promise<string> {
    if (!this.photos) return '現在沒辦法儲存照片，請到 App 新增';
    const job = await this.prisma.job.findUnique({ where: { id: jobId } });
    const refs = (job?.payload_refs || {}) as any;
    if (!job || job.kind !== LINE_PHOTO_KIND || refs.userId !== userId) return '找不到這張照片了，請再傳一次';
    // Several photos sent at once arrive one by one; they all go with the same record.
    const set = refs.setId
      ? await this.prisma.job.findMany({ where: { kind: LINE_PHOTO_KIND, status: 'HELD', dedupe_key: { startsWith: `photo:${refs.setId}:` } } })
      : job.status === 'HELD' ? [job] : [];
    if (!set.length) return '這些照片已經儲存過了';
    let saved = 0;
    let problem = '';
    for (const j of set) {
      const r = (j.payload_refs || {}) as any;
      if (r.userId !== userId) continue;
      const content = await this.fetchContent(r.lineMessageId).catch(() => ({ ok: false, status: 0, body: Buffer.alloc(0) }));
      if (!content.ok) { problem = 'LINE 已經拿不到這張照片，請再傳一次'; continue; }
      try {
        await this.photos.addToEvent(userId, eventId, { buffer: content.body });
        saved += 1;
        await this.prisma.job.update({ where: { id: j.id }, data: { status: 'SUCCEEDED' } });
      } catch (e: any) {
        problem = e?.message || '沒有儲存成功';
      }
    }
    if (!saved) return `照片沒有儲存成功：${problem}`;
    return `已把 ${saved} 張照片放進紀錄${problem ? `，有的沒有儲存成功：${problem}` : ''}`;
  }

  // ---------------------------------------------------------------- buttons on the cards

  /** A button on one of the cards above was tapped. Returns what to answer. */
  async postback(userId: string, params: URLSearchParams): Promise<string> {
    const action = params.get('action') || '';
    const c = params.get('c') || '';
    try {
      switch (action) {
        case 'la_no':
          return '好，沒有修改';
        case 'la_edit': {
          const a = params.get('a');
          const v = params.get('v') || '';
          const ev = await this.prisma.careEvent.findUnique({ where: { id: params.get('e') || '' }, include: { revisions: true } });
          const rev = ev?.revisions.find((r) => r.id === ev.current_revision_id);
          if (!ev || !rev) return '找不到這筆紀錄了';
          const dto: any = { action: a === 'V' ? 'VOID' : 'CORRECT', reason: a === 'V' ? '在 LINE 刪除' : '在 LINE 修改', expected_revision_no: Number(params.get('r')) };
          if (a === 'T') dto.occurred_at = new Date(`${dayKey(rev.occurred_at)}T${v}:00+08:00`).toISOString();
          if (a === 'N') dto.payload = ev.event_type === 'TEMPERATURE' ? { value_celsius: Number(v) } : { amount: Number(v) };
          await this.timeline!.createCorrection(ev.id, userId, dto);
          return a === 'V' ? `已刪除 ${hm(rev.occurred_at)} ${recordLabel(ev.event_type)}` : `已改好 ${recordLabel(ev.event_type)}`;
        }
        case 'la_abs': {
          const kind = params.get('k') as 'SICK' | 'PERSONAL';
          const date = params.get('d') || '';
          await this.bills!.setAbsence(userId, c, date, { kind, receipt: params.get('r') === '1' });
          return `已記下 ${md(date)}${KIND_LABEL[kind]}${kind === 'SICK' ? (params.get('r') === '1' ? '（有收據）' : '（沒有收據）') : ''}`;
        }
        case 'la_paid': {
          const p = params.get('p') || '';
          const m = params.get('m') === 'TRANSFER' ? 'TRANSFER' : 'CASH';
          await this.bills!.setPaid(userId, c, p, m);
          return `已記下 ${Number(p.slice(5))} 月帳單收到${m === 'CASH' ? '現金' : '轉帳'}`;
        }
        case 'la_bill_send': {
          const p = params.get('p') || '';
          await this.bills!.send(userId, c, p);
          return `已寄出 ${Number(p.slice(5))} 月帳單，家長會在 LINE 收到`;
        }
        case 'la_plan_check':
          await this.bills!.checkPlan(userId, c);
          return '已核對收費方式，跟紙本一樣';
        case 'la_archive': {
          if ((await this.roleOf(userId, c)) !== 'CAREGIVER') return '只有保母可以封存寶寶';
          const child = await this.prisma.child.update({ where: { id: c }, data: { archived_at: new Date() } });
          return `已封存${child.display_alias}。要恢復或刪除，可以到 App 的「隱私與資料」`;
        }
        case 'la_photo':
          return this.attachPhotos(userId, params.get('j') || '', params.get('e') || '');
      }
      return '看不懂這個按鈕，請打開 CareLink 再試一次';
    } catch (e: any) {
      this.logger.warn(`${action} from LINE failed: ${e?.message}`);
      return this.why(e, '這個');
    }
  }

  private why(e: any, what: string) {
    const s = e?.status;
    if (s === 403) return String(e.message || '').match(/[一-鿿]/) ? String(e.message) : '你沒有這個權限喔';
    if (s === 409 || s === 400 || s === 404) return String(e.message || '').match(/[一-鿿]/) ? String(e.message) : `${what}沒有做成，請打開 CareLink 看看`;
    this.logger.warn(`LINE action failed: ${e?.message}`);
    return `${what}沒有做成，請打開 CareLink 再試一次`;
  }
}

