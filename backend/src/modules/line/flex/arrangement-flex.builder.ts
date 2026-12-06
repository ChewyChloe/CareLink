/**
 * LINE Flex bubble for 托育安排 notices, in the app's cream / cocoa / sun palette.
 * No prices: the reminder only says what was asked and by whom.
 */
const INK = '#633A28';
const INK2 = '#805E4C';

const TITLE: Record<string, (who: string, kind: string) => string> = {
  REQUESTED: (who, kind) => `${who}想安排${kind}`,
  ACCEPTED: (who, kind) => `${who}答應了${kind}`,
  DECLINED: (who, kind) => `${who}這次沒辦法${kind}`,
  CANCELLED: (who, kind) => `${who}取消了${kind}`,
};

export function buildArrangementFlex(p: {
  event: 'REQUESTED' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED';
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
  const tag = p.event === 'REQUESTED' ? '待回覆' : p.event === 'ACCEPTED' ? '已收到' : p.event === 'DECLINED' ? '沒辦法' : '已取消';
  const tagBg = p.event === 'ACCEPTED' ? '#CCE7CE' : p.event === 'REQUESTED' ? '#FDE69D' : '#FEE4CD';
  const body: any[] = [
    {
      type: 'box', layout: 'horizontal', contents: [
        { type: 'text', text: `CareLink・${p.childAlias}`, size: 'xs', color: INK2, flex: 4, gravity: 'center' },
        { type: 'box', layout: 'vertical', flex: 0, backgroundColor: tagBg, cornerRadius: 'xxl', paddingStart: 'md', paddingEnd: 'md', paddingTop: 'xs', paddingBottom: 'xs',
          contents: [{ type: 'text', text: tag, size: 'xs', color: INK }] },
      ],
    },
    { type: 'text', text: TITLE[p.event](p.whoLabel, p.kindLabel), weight: 'bold', size: 'lg', color: INK, wrap: true, margin: 'md' },
    { type: 'text', text: p.summary, size: 'md', color: INK, wrap: true, margin: 'sm' },
  ];
  if (p.note) body.push({ type: 'text', text: `備註：${p.note}`, size: 'sm', color: INK2, wrap: true, margin: 'sm' });
  if (p.responseNote) body.push({ type: 'text', text: `回覆：${p.responseNote}`, size: 'sm', color: INK2, wrap: true, margin: 'sm' });
  const bubble: Record<string, any> = {
    type: 'bubble',
    size: 'kilo',
    styles: { body: { backgroundColor: '#FDF9EA' }, footer: { backgroundColor: '#FDF9EA' } },
    body: { type: 'box', layout: 'vertical', paddingAll: 'lg', contents: body },
  };
  const footer: any[] = [];
  if (p.reply) {
    const data = (decision: string) => `action=arrangement_reply&id=${p.reply!.id}&decision=${decision}&v=${p.reply!.version}`;
    footer.push({
      type: 'box', layout: 'horizontal', spacing: 'sm', contents: [
        { type: 'button', style: 'primary', color: '#FED139', height: 'sm', action: { type: 'postback', label: '可以', data: data('ACCEPT') } },
        { type: 'button', style: 'secondary', color: '#F9EDD9', height: 'sm', action: { type: 'postback', label: '這次沒辦法', data: data('DECLINE') } },
      ],
    });
  }
  if (p.appUrl) {
    footer.push({ type: 'button', style: p.reply ? 'link' : 'primary', color: p.reply ? INK : '#FED139', height: 'sm',
      action: { type: 'uri', label: p.reply ? '看詳細或寫回覆' : '打開 CareLink', uri: p.appUrl } });
  }
  if (footer.length) bubble.footer = { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: 'md', contents: footer };
  return bubble;
}
