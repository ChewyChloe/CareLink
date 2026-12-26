/**
 * LINE Flex bubble for 托育安排 notices, in the app's cream / cocoa / sun palette.
 * No prices: the reminder only says what was asked and by whom.
 */
import { C, assetBase, bubble, cardHeader, linkButton, softButton, sunButton, text } from './card-style';

const TITLE: Record<string, (who: string, kind: string) => string> = {
  REQUESTED: (who, kind) => `${who}想安排${kind}`,
  ACCEPTED: (who, kind) => `${who}答應了${kind}`,
  DECLINED: (who, kind) => `${who}這次沒辦法${kind}`,
  CANCELLED: (who, kind) => `${who}取消了${kind}`,
  CHANGED: (who, kind) => `${who}想修改${kind}的時間`,
};

export function buildArrangementFlex(p: {
  event: 'REQUESTED' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED' | 'CHANGED';
  childAlias: string;
  kindLabel: string;
  whoLabel: string;
  summary: string;
  note?: string | null;
  responseNote?: string | null;
  appUrl?: string | null;
  /** On a request: buttons to answer right in LINE. */
  reply?: { id: string; version: number } | null;
}): Record<string, any> {
  const tag = p.event === 'REQUESTED' || p.event === 'CHANGED' ? '待回覆' : p.event === 'ACCEPTED' ? '已收到' : p.event === 'DECLINED' ? '沒辦法' : '已取消';
  const tagBg = p.event === 'ACCEPTED' ? C.okSoft : p.event === 'REQUESTED' || p.event === 'CHANGED' ? C.sunSoft : C.peach;
  const body: any[] = [
    cardHeader(assetBase(), { sticker: 'calendar', tint: C.sunSoft, kicker: `${p.childAlias} · 托育安排`, title: TITLE[p.event](p.whoLabel, p.kindLabel), tag: { text: tag, bg: tagBg } }),
    {
      type: 'box', layout: 'vertical', spacing: 'sm', backgroundColor: C.raised, cornerRadius: 'lg', paddingAll: 'md',
      contents: [
        text(p.summary, { size: 'md', weight: 'bold' }),
        ...(p.note ? [text(`備註：${p.note}`, { size: 'sm', color: C.ink2 })] : []),
        ...(p.responseNote ? [text(`回覆：${p.responseNote}`, { size: 'sm', color: C.ink2 })] : []),
      ],
    },
  ];
  const footer: any[] = [];
  if (p.reply) {
    const data = (decision: string) => `action=arrangement_reply&id=${p.reply!.id}&decision=${decision}&v=${p.reply!.version}`;
    footer.push({
      type: 'box', layout: 'horizontal', spacing: 'sm', contents: [
        { ...sunButton('可以', { type: 'postback', data: data('ACCEPT'), displayText: '可以' }), flex: 1 },
        { ...softButton('這次沒辦法', { type: 'postback', data: data('DECLINE'), displayText: '這次沒辦法' }), flex: 1 },
      ],
    });
  }
  if (p.appUrl) {
    footer.push(p.reply
      ? linkButton('查看詳細或回覆', C.ink2, { type: 'uri', uri: p.appUrl })
      : sunButton('打開 CareLink', { type: 'uri', label: '打開 CareLink', uri: p.appUrl }));
  }
  return bubble(body, footer);
}
