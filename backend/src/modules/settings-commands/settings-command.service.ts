import { BadRequestException, ForbiddenException, Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ChildrenService } from '../relationships/children.service';
import { InvitationsService } from '../relationships/invitations.service';
import { CalendarService } from '../calendar/calendar.service';
import { BillsService } from '../bills/bills.service';
import { LineActionsService } from './line-actions.service';
import { RATE_PLAN_TEMPLATES, RatePlan } from '../billing/rate-plan';
import { appOrigin, liffIdFromEnv } from '../../common/liff';
import { parseArrangementAsk } from '../arrangements/arrangement-ask';
import { FEVER_FROM, noticeTypesOf } from '../notifications/event-notice';
import { C, assetBase, bubble, cardHeader, factRow, softButton, sunButton, text } from '../line/flex/card-style';
import {
  NOTICE_KINDS, RATE_FIELDS, RateChanges, applyNoticeChange, applyRateChanges, currentRateValue, decodeRateChanges, encodeRateChanges,
  birthDateProblem, noticeLabels, parseAddChild, parseDaysOff, parseInviteParents, parseNoticeSettings, parseRatePlanChange, rateValueText,
} from './settings-command';

export interface SettingsCommandInput {
  text: string;
  userId: string;
  /** The children this person may see here (in a group: the group's children). May be empty. */
  children: Array<{ id: string; displayAlias: string }>;
  inGroup: boolean;
  now: Date;
}

/** What to send back: a line of text, a card, or both (the card first). */
export interface SettingsReply { text?: string; flex?: { alt: string; contents: any }; push?: Array<{ to: string; text?: string; alt?: string; flex?: any }> }

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}（${WEEK[new Date(`${iso}T00:00:00Z`).getUTCDay()]}）`;

/**
 * Settings changed by sending a LINE message: 新增寶寶, 邀請家長, 休假日, 通知項目, 收費方式.
 * Each goes through the same service as the app, so the same people may change the same things.
 * A price change is shown as a card first and saved only when the caregiver taps 確認.
 */
/**
 * 「今天延托 30 分鐘」「明天夜托 19:00-07:00」 ask for care on a day; 「延托每小時 196」「夜托平日 1500」
 * set a price. A message that names a day is an ask; one that names a price word is a price.
 */
export function isPriceMessage(text: string, now: Date) {
  if (!parseArrangementAsk(text, now)) return true;
  const day = /今天|明天|後天|今晚|明晚|這週|下週|\d{1,2}\s*[/月]\s*\d{1,2}/.test(text);
  const price = /每小時|一小時|每天|一天|一晚|每晚|月費|月薪|費|元|塊|收費|計費|價|平日|假日/.test(text);
  return price && !day;
}

@Injectable()
export class SettingsCommandService {
  private readonly logger = new Logger(SettingsCommandService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly children?: ChildrenService,
    @Optional() private readonly invitations?: InvitationsService,
    @Optional() private readonly calendar?: CalendarService,
    @Optional() private readonly bills?: BillsService,
    @Optional() private readonly actions?: LineActionsService,
  ) {}

  async handle(i: SettingsCommandInput): Promise<SettingsReply | null> {
    const add = parseAddChild(i.text);
    if (add && this.children) return this.addChild(i, add.alias, add.birthDate);
    if (!i.children.length) return null;

    const invite = parseInviteParents(i.text);
    if (invite && this.invitations) return this.invite(i, invite.named);

    const off = parseDaysOff(i.text, i.now);
    if (off && this.calendar) return this.daysOff(i, off.dates, off.isHoliday);

    const notice = parseNoticeSettings(i.text);
    if (notice) return this.notices(i, notice);

    const rate = isPriceMessage(i.text, i.now) ? parseRatePlanChange(i.text) : null;
    if (rate && this.bills) return this.rateCard(i, rate);
    return this.actions ? this.actions.handle(i) : null;
  }

  private pick(i: SettingsCommandInput, named?: string | null) {
    const byName = i.children.filter((c) => c.displayAlias && (named ? c.displayAlias === named || named.includes(c.displayAlias) : i.text.includes(c.displayAlias)));
    if (named && !byName.length) return { kids: [] as typeof i.children, unknown: true };
    return { kids: byName.length ? byName : i.children, unknown: false };
  }

  private async addChild(i: SettingsCommandInput, alias: string, birthDate?: string): Promise<SettingsReply> {
    if (i.inGroup) return { text: '新增寶寶請私訊我，例如「新增寶寶 湯圓」' };
    const mine = await this.prisma.accessGrant.findMany({
      where: { user_id: i.userId, role: 'CAREGIVER', revoked_at: null, child: { archived_at: null } },
      include: { child: { select: { display_alias: true } } },
    });
    if (mine.some((g: any) => g.child?.display_alias === alias)) {
      return { text: `已經有叫「${alias}」的寶寶了。要邀請家長的話，傳「邀請${alias}的家長」` };
    }
    const wrong = birthDate ? birthDateProblem(birthDate, i.now) : null;
    if (wrong) return { text: `${wrong}，請再確認。例如「新增寶寶 ${alias} 生日 2025/3/2」，不知道生日可以先不寫` };
    await this.children!.createChild(i.userId, alias, birthDate);
    const born = birthDate ? `（生日 ${birthDate.replace(/-/g, '/')}）` : '';
    return { text: `已新增寶寶「${alias}」${born}\n接著傳「邀請${alias}的家長」，就會給你邀請連結，轉給家長就好` };
  }

  private async invite(i: SettingsCommandInput, named: string | null): Promise<SettingsReply> {
    if (i.inGroup) return { text: '邀請連結請私訊我拿，例如「邀請湯圓的家長」' };
    const { kids, unknown } = this.pick(i, named);
    if (unknown) return { text: `找不到叫「${named}」的寶寶。可以先傳「新增寶寶 ${named}」` };
    if (kids.length > 1) return { text: `要邀請哪個寶寶的家長？例如「邀請${kids[0].displayAlias}的家長」` };
    const child = kids[0];
    try {
      const inv = await this.invitations!.createInvitation(i.userId, { childId: child.id, targetRole: 'GUARDIAN', sharedVia: 'COPY_LINK' });
      const liffId = liffIdFromEnv();
      const origin = appOrigin();
      const url = liffId ? `https://liff.line.me/${liffId}${inv.inviteUrl}` : origin ? `${origin}${inv.inviteUrl}` : inv.inviteUrl;
      return {
        text: `${child.displayAlias}的家長邀請連結（48 小時內有效）：\n${url}\n\n轉傳給家長。家長打開後會看到一組核對碼，跟家長對過後，到 CareLink「邀請」頁按啟用就完成了`,
      };
    } catch (e: any) {
      return { text: e?.status === 403 ? '只有保母可以邀請家長喔' : `邀請連結沒有做好：${e?.message || '請打開 CareLink 再試一次'}` };
    }
  }

  private async daysOff(i: SettingsCommandInput, dates: string[], isHoliday: boolean | null): Promise<SettingsReply> {
    try {
      for (const d of dates) await this.calendar!.setOverride(i.userId, d, isHoliday);
    } catch (e: any) {
      return { text: e?.status === 403 ? '只有保母可以設定休假日喔' : `休假日沒有設定好：${e?.message || '請再試一次'}` };
    }
    const when = dates.length > 2 ? `${md(dates[0])}到${md(dates[dates.length - 1])}（${dates.length} 天）` : dates.map(md).join('、');
    if (isHoliday === null) return { text: `已取消${when}的休假設定，改回照行事曆` };
    return { text: isHoliday ? `已設定${when}休假` : `已設定${when}照常托育` };
  }

  private async notices(i: SettingsCommandInput, cmd: { on: string[] | null; off: string[] | null }): Promise<SettingsReply> {
    const { kids } = this.pick(i);
    const rows = await this.prisma.child.findMany({ where: { id: { in: kids.map((k) => k.id) } }, select: { id: true, display_alias: true, notice_types: true } });
    const lines: string[] = [];
    for (const r of rows) {
      let types = noticeTypesOf(r);
      if (cmd.on || cmd.off) {
        types = applyNoticeChange(types, cmd);
        await this.prisma.child.update({ where: { id: r.id }, data: { notice_types: types } });
      }
      const labels = noticeLabels(types);
      lines.push(`${r.display_alias}：${labels.length ? labels.join('、') : '都不馬上通知'}`);
    }
    const head = cmd.on || cmd.off ? '好，之後會馬上通知的是' : '現在會馬上通知的是';
    // Turning off a fever or a fall is said plainly, with how to turn it back on.
    const warn = (cmd.off || []).includes('TEMPERATURE') || (cmd.off || []).includes('HEALTH')
      ? `\n\n提醒：${[(cmd.off || []).includes('TEMPERATURE') ? '發燒' : '', (cmd.off || []).includes('HEALTH') ? '生病受傷' : ''].filter(Boolean).join('、')}之後不會馬上通知，要到晚上的每日摘要才看得到。要改回來，傳「${(cmd.off || []).includes('TEMPERATURE') ? '體溫' : '生病'}要通知」`
      : '';
    return { text: `${head}\n${lines.join('\n')}\n其他的晚上整理在每日摘要${warn}` };
  }

  private async rateCard(i: SettingsCommandInput, changes: RateChanges): Promise<SettingsReply> {
    if (i.inGroup) return { text: '收費方式請私訊我修改，例如「湯圓月費 19000」' };
    const { kids } = this.pick(i);
    if (kids.length > 1) return { text: `要修改哪個寶寶的收費方式？請寫名字，例如「${kids[0].displayAlias} ${i.text.trim()}」` };
    const child = kids[0];
    const caregiver = await this.prisma.accessGrant.count({ where: { user_id: i.userId, child_id: child.id, role: 'CAREGIVER', revoked_at: null } });
    if (!caregiver) return { text: '收費方式由保母設定喔' };
    const row = await this.prisma.childRatePlan.findUnique({ where: { child_id: child.id } });
    const plan = (row?.plan as any) || null;
    const data = `action=rate_plan&c=${child.id}&k=${encodeRateChanges(changes)}`;
    if (data.length > 300) return { text: '一次要修改的太多了，請分成兩則訊息傳' };
    const rows = Object.entries(changes).map(([k, v]) => {
      const before = currentRateValue(plan, k);
      const now = rateValueText(k, v);
      return factRow(RATE_FIELDS[k].label, before && before !== v ? `${rateValueText(k, before)} → ${now}` : now, true);
    });
    const base = assetBase();
    const contents = bubble(
      [
        cardHeader(base, { sticker: 'journal', tint: C.sunSoft, kicker: `${child.displayAlias}的收費方式`, title: '要這樣修改嗎？' }),
        { type: 'box', layout: 'vertical', spacing: 'sm', backgroundColor: C.well, cornerRadius: 'lg', paddingAll: 'md', contents: rows },
        ...(changes.tp ? [text('換範本會把全部價錢換成範本的，之前修改過的會不見', { size: 'xs', color: C.alert })] : []),
        text(plan ? '修改之後，家長會再核對一次' : '還沒有收費方式，會從新寶寶範本開始，其他的可以到 App 調整', { size: 'xs', color: C.ink2 }),
      ],
      [
        sunButton('確認修改', { type: 'postback', label: '確認修改', data, displayText: '確認修改收費方式' }),
        softButton('先不要', { type: 'postback', label: '先不要', data: 'action=rate_plan_cancel', displayText: '先不要' }),
      ],
    );
    return { flex: { alt: `${child.displayAlias}的收費方式要這樣修改嗎？`, contents } };
  }

  /** The child's notice settings for the app: every kind, and whether it is sent at once. */
  async noticeSettings(userId: string, childId: string) {
    await this.assertCanSee(userId, childId);
    const row = await this.prisma.child.findUnique({ where: { id: childId }, select: { notice_types: true } });
    const types = noticeTypesOf(row);
    return {
      kinds: NOTICE_KINDS.map((k) => ({
        key: k.types[0], label: k.label, on: k.types.some((t) => types.includes(t)),
        ...(k.types.includes('TEMPERATURE') ? { hint: `${FEVER_FROM} 度以上才通知` } : {}),
      })),
    };
  }

  /** Turns one kind on or off, by its key (the first type of the kind). Either side may change it. */
  async setNoticeKind(userId: string, childId: string, key: string, on: boolean) {
    await this.assertCanSee(userId, childId);
    const kind = NOTICE_KINDS.find((k) => k.types[0] === key);
    if (!kind) throw new BadRequestException('沒有這個通知項目');
    const row = await this.prisma.child.findUnique({ where: { id: childId }, select: { notice_types: true } });
    const types = applyNoticeChange(noticeTypesOf(row), on ? { on: kind.types, off: [] } : { on: [], off: kind.types });
    await this.prisma.child.update({ where: { id: childId }, data: { notice_types: types } });
    return this.noticeSettings(userId, childId);
  }

  private async assertCanSee(userId: string, childId: string) {
    const now = new Date();
    const n = await this.prisma.accessGrant.count({
      where: { user_id: userId, child_id: childId, revoked_at: null, starts_at: { lte: now }, OR: [{ ends_at: null }, { ends_at: { gt: now } }] },
    });
    if (!n) throw new ForbiddenException('沒有這個孩子的照護權限');
  }

  /** 確認修改 tapped: the changes on the card are saved, from the plan as it is now. */
  async confirmRatePlan(userId: string, childId: string, encoded: string): Promise<string> {
    if (!this.bills) return '現在沒辦法修改，請打開 CareLink 再試一次';
    const changes = decodeRateChanges(encoded);
    if (!Object.keys(changes).length) return '看不懂要修改什麼，請再傳一次';
    try {
      const current = await this.bills.getPlan(userId, childId);
      // 「改用舊寶寶範本」 starts again from that template; the other changes go on top of it.
      const swap = changes.tp === 'NEW_BABY' || changes.tp === 'OLD_BABY' ? changes.tp : null;
      const template = (swap || (current.template as keyof typeof RATE_PLAN_TEMPLATES) || 'NEW_BABY') as keyof typeof RATE_PLAN_TEMPLATES;
      const plan = applyRateChanges((swap ? RATE_PLAN_TEMPLATES[template] : current.plan || RATE_PLAN_TEMPLATES[template]) as RatePlan, changes);
      await this.bills.savePlan(userId, childId, template, plan);
      const said = Object.entries(changes).map(([k, v]) => `${RATE_FIELDS[k].label} ${rateValueText(k, v)}`).join('、');
      return `已改好：${said}\n家長要在 App 裡再核對一次`;
    } catch (e: any) {
      this.logger.warn(`rate plan from LINE not saved: ${e?.message}`);
      return e?.status === 403 ? '收費方式由保母設定喔' : `沒有改成：${e?.message || '請打開 CareLink 再試一次'}`;
    }
  }
}
