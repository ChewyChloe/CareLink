import { FlexFormat } from './flex-format';
import { C, assetBase, bubble, cardHeader, factRow, linkButton, sunButton, text } from './card-style';

/** Sticker and tile colour per supply. */
const LOOK: Record<string, { sticker: string; tint: string }> = {
  尿布: { sticker: 'diaper', tint: C.sky }, 濕紙巾: { sticker: 'diaper', tint: C.sky },
  奶粉: { sticker: 'milk', tint: C.sky }, 換洗衣物: { sticker: 'activity', tint: C.okSoft },
};
const look = (item: string) => LOOK[item] || { sticker: 'journal', tint: C.well };
/** "M" → "M 號"; anything already worded stays as it is. */
const sizeText = (size?: string | null) => (!size ? null : /^[A-Za-z0-9]{1,4}$/.test(size) ? `${size} 號` : size);
const handoffUrl = (liffId: string | undefined, query: string) => (liffId ? `https://liff.line.me/${liffId}/handoff?${query}` : null);

/**
 * Flex cards for supply handoff: the caregiver checks what the AI read, the parent is reminded to
 * bring it, and a short receipt after either taps a button. Same look as the record cards.
 */
export class SupplyFlexBuilder extends FlexFormat {
  /** Asks the caregiver to check a supply need the AI read from their message. */
  public static buildSupplyDraftConfirmationFlex(params: {
    draftId: string;
    childAlias?: string;
    itemName: string;
    size?: string | null;
    quantity?: string | null;
    remainingQuantity?: string | null;
    dueAt?: string | Date | null;
    miniAppChannelId?: string;
  }): Record<string, any> {
    const { draftId, childAlias, itemName, size, quantity, remainingQuantity, dueAt, miniAppChannelId } = params;
    const base = assetBase();
    const l = look(itemName);
    // No date said: confirming schedules it for tomorrow, so show that date.
    const due = this.formatFriendlyDate(dueAt || new Date(Date.now() + 24 * 3600_000));
    const facts = [
      sizeText(size) ? factRow('尺寸', sizeText(size)!, true) : null,
      remainingQuantity ? factRow('現在剩', remainingQuantity) : null,
      quantity ? factRow('要帶', quantity, true) : null,
      factRow('什麼時候', due, true),
    ].filter(Boolean);
    const modify = handoffUrl(miniAppChannelId, `draft_id=${draftId}`);
    return bubble([
      cardHeader(base, { sticker: l.sticker, tint: l.tint, kicker: `${childAlias || '寶寶'} · 用品`, title: `請家長帶${itemName}`, tag: { text: '待確認', bg: C.sunSoft } }),
      { type: 'box', layout: 'vertical', spacing: 'sm', backgroundColor: C.raised, cornerRadius: 'lg', paddingAll: 'md', contents: facts },
      text('確認後會提醒家長帶來。', { size: 'xs', color: C.ink2 }),
    ], [
      sunButton('確認，提醒家長', { type: 'postback', data: `action=confirm_supply_draft&id=${draftId}`, displayText: '確認用品提醒' }),
      {
        type: 'box', layout: 'horizontal', contents: [
          ...(modify ? [linkButton('修改', C.ink2, { type: 'uri', uri: modify })] : []),
          linkButton('捨棄', C.alert, { type: 'postback', data: `action=cancel_supply_draft&id=${draftId}`, displayText: '捨棄這個用品提醒' }),
        ],
      },
    ]);
  }

  /** Reminds the parents (or the child's group) to bring a supply. */
  public static buildSupplyReminderFlex(params: {
    childAlias: string;
    itemName: string;
    note: string;
    size?: string | null;
    remainingQuantity?: string | null;
    supplyTaskId: string;
    commerceUrl?: string | null;
    miniAppChannelId?: string;
    /** Set on a follow-up: days since the first reminder with the item still not received. */
    daysWaiting?: number;
  }): Record<string, any> {
    const { childAlias, itemName, note, size, remainingQuantity, supplyTaskId, commerceUrl, miniAppChannelId, daysWaiting } = params;
    const base = assetBase();
    const l = look(itemName);
    const shop = handoffUrl(miniAppChannelId, `task_id=${supplyTaskId}&action=commerce`) || commerceUrl || null;
    const facts = [
      sizeText(size) ? factRow('尺寸', sizeText(size)!, true) : null,
      factRow('要帶', note, true),
      remainingQuantity ? factRow('保母那邊', `剩 ${remainingQuantity.replace(/^剩\s*/, '')}`) : null,
    ].filter(Boolean);
    return bubble([
      cardHeader(base, {
        sticker: l.sticker, tint: l.tint, kicker: `${childAlias} · 用品交班`,
        title: daysWaiting ? `${childAlias}的${itemName}還沒帶來` : `請幫${childAlias}帶${itemName}`,
        tag: daysWaiting ? { text: `第 ${daysWaiting} 天`, bg: C.peach } : { text: '請準備', bg: C.sunSoft },
      }),
      { type: 'box', layout: 'vertical', spacing: 'sm', backgroundColor: C.raised, cornerRadius: 'lg', paddingAll: 'md', contents: facts },
      text(daysWaiting ? `提醒過 ${daysWaiting} 天了，保母那邊還沒收到。` : '準備好後按一下，保母就知道了。', { size: 'xs', color: C.ink2 }),
    ], [
      sunButton('我已準備', { type: 'postback', data: `action=supply_packed&id=${supplyTaskId}`, displayText: `${itemName}準備好了` }),
      ...(shop ? [linkButton('看購買選項', C.ink2, { type: 'uri', uri: shop })] : []),
    ]);
  }

  /** A short receipt after a supply button was tapped. */
  public static buildSupplyDoneFlex(params: { title: string; detail: string; appUrl?: string | null }): Record<string, any> {
    const base = assetBase();
    return bubble([
      cardHeader(base, { sticker: 'confirm', tint: C.okSoft, kicker: '用品交班', title: params.title }),
      text(params.detail, { size: 'sm', color: C.ink2 }),
    ], params.appUrl ? [sunButton('看交班', { type: 'uri', label: '看交班', uri: params.appUrl })] : []);
  }
}
