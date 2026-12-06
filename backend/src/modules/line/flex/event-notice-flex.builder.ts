import { typeNumber } from './daily-summary-flex.builder';

/**
 * One small card for an important record: what happened in a line, the number or time large,
 * the details under it, and a button to the day's journal. Facts only: no "normal" or "high".
 */
const C = { ink: '#633A28', ink2: '#805E4C', raised: '#FEFCF7', sun: '#FED139', okSoft: '#E3F2E0', peach: '#FEE4CD', sky: '#E0ECFD' };

export interface EventNoticeInput {
  childAlias: string;
  eventType: string;
  /** Taipei HH:mm the record is for. */
  time: string;
  payload: Record<string, any>;
  /** 保母 or 家長: who recorded it. */
  recordedBy: string;
  appUrl?: string | null;
  assetBase?: string | null;
}

interface Face { title: string; big: string; unit?: string; detail: string[]; sticker: string; tint: string }

export function noticeFace(i: EventNoticeInput): Face {
  const p = i.payload || {};
  const who = (s: unknown) => (typeof s === 'string' && s.trim() ? s.trim() : '');
  switch (i.eventType) {
    case 'TEMPERATURE':
      return { title: `${i.childAlias}量了體溫`, big: String(p.value_celsius ?? ''), unit: '°C', detail: [[who(p.measurement_site), i.time].filter(Boolean).join('・')], sticker: 'temperature', tint: C.peach };
    case 'MEDICATION':
      return { title: `${i.childAlias}吃了藥`, big: i.time, detail: [[who(p.medication_name), who(p.dosage_text)].filter(Boolean).join('・')].filter(Boolean), sticker: 'medicine', tint: C.peach };
    case 'CHECK_IN':
      return { title: `${i.childAlias}到保母家了`, big: i.time, detail: who(p.person) ? [`${who(p.person)}送來`] : [], sticker: 'pickup', tint: C.okSoft };
    case 'CHECK_OUT':
      return { title: `${i.childAlias}接回家了`, big: i.time, detail: who(p.person) ? [`${who(p.person)}接回`] : [], sticker: 'pickup', tint: C.okSoft };
    case 'PLANNED_PICKUP': {
      const at = who(p.pickup_time) || i.time;
      return { title: `今天${at}來接${i.childAlias}`, big: at, detail: who(p.person) ? [`${who(p.person)}來接`] : [], sticker: 'pickup', tint: C.sky };
    }
    default:
      return { title: `${i.childAlias}有新的紀錄`, big: i.time, detail: [], sticker: 'journal', tint: C.okSoft };
  }
}

export function eventNoticeAltText(i: EventNoticeInput) {
  const f = noticeFace(i);
  return [f.title, `${f.big}${f.unit || ''}`, ...f.detail].filter(Boolean).join('，').slice(0, 380);
}

export function buildEventNoticeBubble(i: EventNoticeInput): Record<string, any> {
  const f = noticeFace(i);
  const base = i.assetBase || null;
  const text = (t: string, o: Record<string, any> = {}) => ({ type: 'text', text: t, color: C.ink, wrap: true, ...o });
  const bigRow = {
    type: 'box', layout: 'horizontal', alignItems: 'flex-end', spacing: 'sm',
    contents: [typeNumber(base, f.big, 40, { size: '3xl', weight: 'bold', flex: 0 }), ...(f.unit ? [text(f.unit, { size: 'lg', weight: 'bold', flex: 0 })] : [])],
  };
  const body: Record<string, any> = {
    type: 'box', layout: 'vertical', spacing: 'md', paddingAll: 'lg', backgroundColor: C.raised,
    contents: [
      {
        type: 'box', layout: 'horizontal', spacing: 'md', alignItems: 'center', backgroundColor: f.tint, cornerRadius: 'lg', paddingAll: 'md',
        contents: [
          ...(base ? [{ type: 'image', url: `${base}/line/${f.sticker}.png`, size: '48px', aspectMode: 'fit', aspectRatio: '1:1', flex: 0 }] : []),
          text(f.title, { size: 'lg', weight: 'bold', flex: 1 }),
        ],
      },
      bigRow,
      ...f.detail.map((d) => text(d, { size: 'md', color: C.ink2 })),
      text(`${i.recordedBy}記錄`, { size: 'xs', color: C.ink2 }),
    ],
  };
  return {
    type: 'bubble', size: 'kilo', body,
    ...(i.appUrl ? { footer: { type: 'box', layout: 'vertical', paddingAll: 'md', backgroundColor: C.raised,
      contents: [{ type: 'button', style: 'secondary', color: C.sun, height: 'sm', action: { type: 'uri', label: '看今日日誌', uri: i.appUrl } }] } } : {}),
  };
}
