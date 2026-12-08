import { FlexDraftBatchData, FlexDraftItem, FlexFormat } from './flex-format';

/**
 * Flex cards for AI care-event drafts: the confirmation card and the confirmed receipt.
 * Same look as the app and the evening summary: cream paper, cocoa ink, soft tinted tiles,
 * the app's stickers (served from FRONTEND_ORIGIN/line) and a sun-yellow main button.
 */
const C = {
  ink: '#633A28', ink2: '#805E4C', rule: '#E8D5BE', raised: '#FEFCF7', paper: '#FDF9EA',
  sun: '#FED139', sunSoft: '#FEF1BE', okSoft: '#E3F2E0', ok: '#3E7A4A', sky: '#E0ECFD',
  peach: '#FEE4CD', well: '#F9EDD9', alert: '#B4533A',
};

/** Sticker and tile colour per record type. */
const LOOK: Record<string, { sticker: string; tint: string }> = {
  FEED: { sticker: 'milk', tint: C.sky }, SLEEP_START: { sticker: 'sleep', tint: '#ECE4F6' }, SLEEP_END: { sticker: 'sleep', tint: '#ECE4F6' },
  NIGHT_STAY: { sticker: 'sleep', tint: '#ECE4F6' }, MEAL: { sticker: 'baby-food', tint: C.peach }, DIAPER: { sticker: 'diaper', tint: C.sky },
  CHECK_IN: { sticker: 'pickup', tint: C.okSoft }, CHECK_OUT: { sticker: 'pickup', tint: C.okSoft }, PLANNED_PICKUP: { sticker: 'pickup', tint: C.okSoft },
  TEMPERATURE: { sticker: 'temperature', tint: C.peach }, MEDICATION: { sticker: 'medicine', tint: C.peach },
  ACTIVITY: { sticker: 'activity', tint: C.okSoft }, NOTE: { sticker: 'message', tint: C.sunSoft },
};
const look = (type: string) => LOOK[type] || { sticker: 'journal', tint: C.well };

/** What a missing field means, in words a caregiver uses. */
const MISSING: Record<string, string> = {
  amount_ml: '喝了多少', amount: '喝了多少', amount_unit: '單位（ml 或 cc）', occurred_at: '幾點', child: '是哪個寶寶',
};

/** The HTTPS origin the stickers are served from (first https entry of FRONTEND_ORIGIN). */
function assetBase(): string | null {
  return (process.env.FRONTEND_ORIGIN || '').split(',').map((s) => s.trim().replace(/\/+$/, '')).find((s) => s.startsWith('https://')) || null;
}

const text = (t: string, o: Record<string, any> = {}) => ({ type: 'text', text: t, color: C.ink, wrap: true, ...o });
const pill = (t: string, bg: string, color = C.ink) => ({
  type: 'box', layout: 'vertical', flex: 0, backgroundColor: bg, cornerRadius: 'xxl',
  paddingStart: 'md', paddingEnd: 'md', paddingTop: 'xs', paddingBottom: 'xs',
  contents: [text(t, { size: 'xs', color, wrap: false })],
});
/** A sticker in a tinted round tile; an empty tile when there is no image host. */
const stickerTile = (base: string | null, name: string, tint: string, size = 44) => ({
  type: 'box', layout: 'vertical', flex: 0, width: `${size}px`, height: `${size}px`, cornerRadius: `${Math.round(size / 2)}px`,
  backgroundColor: tint, justifyContent: 'center', alignItems: 'center',
  contents: base ? [{ type: 'image', url: `${base}/line/${name}.png`, size: `${size - 10}px`, aspectMode: 'fit', aspectRatio: '1:1' }] : [{ type: 'filler' }],
});
/** A big rounded sun-yellow button with cocoa text (LINE's own buttons only come in white text). */
const sunButton = (label: string, action: Record<string, any>) => ({
  type: 'box', layout: 'vertical', backgroundColor: C.sun, cornerRadius: 'xxl', paddingTop: 'md', paddingBottom: 'md',
  action, contents: [text(label, { weight: 'bold', size: 'md', align: 'center', wrap: false })],
});
const linkButton = (label: string, color: string, action: Record<string, any>) => ({
  type: 'button', style: 'link', height: 'sm', color, action: { ...action, label },
});

export class DraftFlexBuilder extends FlexFormat {
  /** The card that asks the caregiver to check what the AI read from their message. */
  public static buildDraftConfirmationFlex(draft: FlexDraftBatchData, miniAppChannelId: string): Record<string, any> {
    const base = assetBase();
    const childName = draft.child_alias || '寶寶';
    const needsInput = draft.items.some((it) => it.missing_fields && it.missing_fields.length > 0);
    const childQuery = draft.child_id ? `?child_id=${encodeURIComponent(draft.child_id)}` : '';
    const liffUrl = `https://liff.line.me/${miniAppChannelId}/${needsInput ? 'entry' : 'timeline'}${childQuery}`;

    const header = {
      type: 'box', layout: 'horizontal', spacing: 'md', alignItems: 'center',
      contents: [
        stickerTile(base, 'mascot', C.sunSoft, 52),
        {
          type: 'box', layout: 'vertical', flex: 1,
          contents: [
            text(`${this.formatFriendlyDate(draft.created_at)} · ${draft.items.length} 筆待確認`, { size: 'xs', color: C.ink2 }),
            text(`${childName}的今日照護`, { size: 'lg', weight: 'bold', margin: 'xs' }),
          ],
        },
        needsInput ? pill('需補填', C.peach, C.alert) : pill('待確認', C.sunSoft),
      ],
    };

    const rows = draft.items.map((item) => this.recordRow(base, item));

    const note = text(
      needsInput ? '有些地方要補，先到 App 裡填好再存。' : '還沒存成紀錄，看過沒問題再按確認。',
      { size: 'xs', color: C.ink2, margin: 'md' },
    );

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
      body: { type: 'box', layout: 'vertical', spacing: 'md', paddingAll: 'lg', backgroundColor: C.paper, contents: [header, ...rows, note] },
      footer: { type: 'box', layout: 'vertical', paddingAll: 'lg', paddingTop: 'none', backgroundColor: C.paper, contents: footer },
      styles: { body: { backgroundColor: C.paper }, footer: { backgroundColor: C.paper } },
    };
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
    if (missing.length) middle.push(text(`還缺：${missing.join('、')}`, { size: 'xs', color: C.alert, margin: 'xs' }));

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
