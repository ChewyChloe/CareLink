import { FlexDraftBatchData, FlexDraftItem, FlexFormat } from './flex-format';
import { C, assetBase, cardHeader, linkButton, pill, stickerTile, sunButton, text } from './card-style';

/**
 * Flex cards for AI care-event drafts: the confirmation card and the confirmed receipt.
 * Same look as the app and the evening summary: cream paper, cocoa ink, soft tinted tiles,
 * the app's stickers (served from FRONTEND_ORIGIN/line) and a sun-yellow main button.
 */
/** Sticker and tile colour per record type. */
const LOOK: Record<string, { sticker: string; tint: string }> = {
  FEED: { sticker: 'milk', tint: C.sky }, SLEEP_START: { sticker: 'sleep', tint: '#ECE4F6' }, SLEEP_END: { sticker: 'sleep', tint: '#ECE4F6' },
  NIGHT_STAY: { sticker: 'sleep', tint: '#ECE4F6' }, MEAL: { sticker: 'baby-food', tint: C.peach }, DIAPER: { sticker: 'diaper', tint: C.sky }, BOWEL_MOVEMENT: { sticker: 'diaper', tint: C.sky },
  CHECK_IN: { sticker: 'pickup', tint: C.okSoft }, CHECK_OUT: { sticker: 'pickup', tint: C.okSoft }, PLANNED_PICKUP: { sticker: 'pickup', tint: C.okSoft },
  TEMPERATURE: { sticker: 'temperature', tint: C.peach }, MEDICATION: { sticker: 'medicine', tint: C.peach },
  ACTIVITY: { sticker: 'activity', tint: C.okSoft }, GROWTH_MEASUREMENT: { sticker: 'journal', tint: C.okSoft }, HYGIENE: { sticker: 'diaper', tint: C.sky }, HEALTH: { sticker: 'medicine', tint: C.peach }, NOTE: { sticker: 'message', tint: C.sunSoft },
};
/** The sections of a card with several kinds of records, in the order they are shown. */
export const SECTIONS: Array<{ title: string; types: string[] }> = [
  { title: '飲食', types: ['FEED', 'MEAL'] },
  { title: '睡眠', types: ['SLEEP_START', 'SLEEP_END', 'NIGHT_STAY'] },
  { title: '尿布・清潔', types: ['DIAPER', 'BOWEL_MOVEMENT', 'HYGIENE'] },
  { title: '健康', types: ['TEMPERATURE', 'MEDICATION', 'HEALTH', 'GROWTH_MEASUREMENT'] },
  { title: '接送', types: ['CHECK_IN', 'CHECK_OUT', 'PLANNED_PICKUP'] },
  { title: '活動・叮嚀', types: ['ACTIVITY', 'NOTE'] },
];
const look = (type: string) => LOOK[type] || { sticker: 'journal', tint: C.well };

/** What a missing field means, in words a caregiver uses. */
const MISSING: Record<string, string> = {
  amount_ml: '喝了多少', amount: '喝了多少', condition: '尿濕還是便便', value_celsius: '幾度', medication_name: '什麼藥', dosage_text: '用了多少', measurement: '量到多少', title: '做了什麼', content: '要留什麼話', occurred_at: '幾點', child: '是哪個寶寶',
};

export class DraftFlexBuilder extends FlexFormat {
  /** The card that asks the caregiver to check what the AI read from their message. */
  public static buildDraftConfirmationFlex(draft: FlexDraftBatchData, miniAppChannelId: string): Record<string, any> {
    const base = assetBase();
    const childName = draft.child_alias || '寶寶';
    const needsInput = draft.items.some((it) => it.missing_fields && it.missing_fields.length > 0);
    const childQuery = draft.child_id ? `?child_id=${encodeURIComponent(draft.child_id)}` : '';
    const liffUrl = `https://liff.line.me/${miniAppChannelId}/${needsInput ? 'entry' : 'timeline'}${childQuery}`;

    const header = cardHeader(base, {
      sticker: 'mascot', tint: C.sunSoft,
      kicker: `${this.formatFriendlyDate(draft.created_at)} · ${draft.items.length} 筆待確認`,
      title: `${childName}的今日照護`,
      tag: needsInput ? { text: '需補填', bg: C.peach, color: C.alert } : { text: '待確認', bg: C.sunSoft },
    });

    const rows = this.sectionedRows(base, draft.items);

    const numbers = draft.check_numbers ? [text('語音裡的數字聽得不太確定，請確認時間和數量', { size: 'sm', weight: 'bold', color: C.alert, margin: 'md' })] : [];
    const note = needsInput ? [] : [text('還沒儲存成紀錄，確認沒問題再按確認', { size: 'xs', color: C.ink2, margin: 'md' })];

    const footer: any[] = [];
    if (!needsInput) {
      footer.push(sunButton(`確認 ${draft.items.length} 筆記錄`, {
        type: 'postback', label: `確認 ${draft.items.length} 筆記錄`,
        data: `action=confirm_draft&draft_id=${draft.id}&expected_version=${draft.lock_version}`, displayText: '確認照護紀錄',
      }));
    } else {
      footer.push(sunButton('到 App 補填', { type: 'uri', label: '到 App 補填', uri: liffUrl }));
    }
    if (!needsInput) {
      footer.push({
        type: 'box', layout: 'horizontal', spacing: 'sm', margin: 'sm',
        contents: [
          linkButton('查看 / 修改', C.ink2, { type: 'uri', uri: liffUrl }),
          linkButton('捨棄', C.alert, { type: 'postback', data: `action=cancel_draft&draft_id=${draft.id}`, displayText: '捨棄這張草稿' }),
        ],
      });
    }

    return {
      type: 'bubble', size: 'mega',
      body: { type: 'box', layout: 'vertical', spacing: 'md', paddingAll: 'lg', backgroundColor: C.paper, contents: [header, ...rows, ...numbers, ...note] },
      footer: { type: 'box', layout: 'vertical', paddingAll: 'lg', paddingTop: 'none', backgroundColor: C.paper, contents: footer },
      styles: { body: { backgroundColor: C.paper }, footer: { backgroundColor: C.paper } },
    };
  }

  /**
   * One message with several kinds of records: one section per kind, each under its own heading,
   * in the order below. Records of a single kind need no heading.
   */
  private static sectionedRows(base: string | null, items: FlexDraftItem[]) {
    const groups = SECTIONS.map((sec) => ({ ...sec, items: items.filter((it) => sec.types.includes(it.event_type)) }));
    const other = items.filter((it) => !SECTIONS.some((sec) => sec.types.includes(it.event_type)));
    if (other.length) groups.push({ title: '其他', types: [], items: other });
    const used = groups.filter((g) => g.items.length);
    if (used.length < 2) return items.map((item) => this.recordRow(base, item));
    return used.map((g, i) => ({
      type: 'box', layout: 'vertical', spacing: 'sm', ...(i ? { margin: 'lg' } : {}),
      contents: [
        {
          type: 'box', layout: 'horizontal', spacing: 'sm', alignItems: 'center',
          contents: [
            text(g.title, { size: 'sm', weight: 'bold', color: C.ink2, flex: 0, wrap: false }),
            { type: 'box', layout: 'vertical', flex: 1, contents: [{ type: 'separator', color: C.rule }] },
            text(`${g.items.length} 筆`, { size: 'xs', color: C.ink2, flex: 0, wrap: false }),
          ],
        },
        ...g.items.map((item) => this.recordRow(base, item)),
      ],
    }));
  }

  /** One record: sticker tile, what and how much, and the time on the right. */
  private static recordRow(base: string | null, item: FlexDraftItem) {
    const display = this.getEventTypeDisplay(item.event_type);
    const { sticker, tint } = look(item.event_type);
    const details = this.getItemDisplayDetails(item);
    const time = this.formatTime(item.occurred_at);
    const period = this.getDayPeriod(item.occurred_at);
    // requires_manual_entry is already said by the summary line.
    const missing = (item.missing_fields || []).filter((f) => f !== 'requires_manual_entry').map((f) => MISSING[f] || f);

    const title: any[] = [text(display.label, { weight: 'bold', size: 'md', flex: 0, wrap: false })];
    if (details.tag) title.push(pill(details.tag, C.okSoft, C.ok));
    const middle: any[] = [{ type: 'box', layout: 'horizontal', spacing: 'sm', alignItems: 'center', contents: title }];
    if (details.summary) middle.push(text(details.summary, { size: 'sm', color: C.ink2, margin: 'xs' }));
    if (missing.length) middle.push(text(`還缺：${missing.join('、')}（直接回覆就能補上）`, { size: 'xs', color: C.alert, margin: 'xs' }));

    return {
      type: 'box', layout: 'horizontal', spacing: 'md', alignItems: 'center', paddingAll: 'md',
      backgroundColor: C.raised, borderColor: C.rule, borderWidth: 'light', cornerRadius: 'xl',
      contents: [
        stickerTile(base, sticker, tint),
        { type: 'box', layout: 'vertical', flex: 1, contents: middle },
        {
          type: 'box', layout: 'vertical', flex: 0, alignItems: 'flex-end',
          contents: time
            ? [text(time, { weight: 'bold', size: 'md', align: 'end', wrap: false }), ...(period ? [text(period, { size: 'xs', color: C.ink2, align: 'end' })] : [])]
            : [text('幾點？', { size: 'xs', color: C.alert, align: 'end' })],
        },
      ],
    };
  }

  /** The short receipt after the caregiver confirms. */
  public static buildConfirmedSuccessFlex(childAlias: string, eventCount: number, miniAppChannelId: string): Record<string, any> {
    const base = assetBase();
    const liffUrl = `https://liff.line.me/${miniAppChannelId}/timeline`;
    return {
      type: 'bubble', size: 'kilo',
      body: {
        type: 'box', layout: 'horizontal', spacing: 'md', alignItems: 'center', paddingAll: 'lg', backgroundColor: C.paper,
        contents: [
          stickerTile(base, 'confirm', C.okSoft, 52),
          {
            type: 'box', layout: 'vertical', flex: 1,
            contents: [
              text('✓ 已記錄', { weight: 'bold', size: 'md', color: C.ok }),
              text(`${childAlias}的 ${eventCount} 筆照護紀錄`, { weight: 'bold', size: 'sm', margin: 'xs' }),
              text('已加入今天的時間軸', { size: 'xs', color: C.ink2, margin: 'xs' }),
            ],
          },
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: 'lg', paddingTop: 'none', backgroundColor: C.paper,
        contents: [sunButton('查看今天的紀錄', { type: 'uri', label: '查看今天的紀錄', uri: liffUrl })],
      },
      styles: { body: { backgroundColor: C.paper }, footer: { backgroundColor: C.paper } },
    };
  }
}
