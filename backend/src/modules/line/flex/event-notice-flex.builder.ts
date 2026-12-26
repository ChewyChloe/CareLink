import { sunButton } from './card-style';
import { typeNumber } from './daily-summary-flex.builder';
import { FlexFormat } from './flex-format';
import { recordLabel } from '../../care/duplicate-check';

/**
 * One small card for something the other side should know now: what happened in a line, a number
 * or time large, the details under it, and a button into the app. Facts only, no judgements.
 */
export const NOTICE_TINT = { okSoft: '#E3F2E0', peach: '#FEE4CD', sky: '#E0ECFD', sun: '#FEF1BE' };
const C = { ink: '#633A28', ink2: '#805E4C', raised: '#FEFCF7', sun: '#FED139' };

export interface NoticeFace {
  title: string;
  big: string;
  unit?: string;
  detail: string[];
  /** Sticker file under /line/, e.g. temperature. */
  sticker: string;
  tint: string;
  /** Small line at the bottom, e.g. 保母記錄. */
  byline?: string;
}

export interface NoticeLinks { appUrl?: string | null; assetBase?: string | null; buttonLabel?: string }

export const noticeAltText = (f: NoticeFace) =>
  [f.title, `${f.big}${f.unit || ''}`, ...f.detail].filter(Boolean).join('，').slice(0, 380);

export function buildNoticeBubble(f: NoticeFace, l: NoticeLinks = {}): Record<string, any> {
  const base = l.assetBase || null;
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
      ...(f.big ? [bigRow] : []),
      ...f.detail.filter(Boolean).map((d) => text(d, { size: 'md', color: C.ink2 })),
      ...(f.byline ? [text(f.byline, { size: 'xs', color: C.ink2 })] : []),
    ],
  };
  return {
    type: 'bubble', size: 'kilo', body,
    ...(l.appUrl ? { footer: { type: 'box', layout: 'vertical', paddingAll: 'md', backgroundColor: C.raised,
      contents: [sunButton(l.buttonLabel || '打開 CareLink', { type: 'uri', label: l.buttonLabel || '打開 CareLink', uri: l.appUrl })] } } : {}),
  };
}

const NOTICE_LOOK: Record<string, { sticker: string; tint: string }> = {
  FEED: { sticker: 'milk', tint: NOTICE_TINT.sky }, MEAL: { sticker: 'baby-food', tint: NOTICE_TINT.peach },
  SLEEP_START: { sticker: 'sleep', tint: NOTICE_TINT.sky }, SLEEP_END: { sticker: 'sleep', tint: NOTICE_TINT.sky },
  DIAPER: { sticker: 'diaper', tint: NOTICE_TINT.sky }, BOWEL_MOVEMENT: { sticker: 'diaper', tint: NOTICE_TINT.sky }, HYGIENE: { sticker: 'diaper', tint: NOTICE_TINT.sky },
  MEDICATION: { sticker: 'medicine', tint: NOTICE_TINT.peach }, ACTIVITY: { sticker: 'activity', tint: NOTICE_TINT.okSoft },
  NOTE: { sticker: 'message', tint: NOTICE_TINT.sun }, CHECK_IN: { sticker: 'pickup', tint: NOTICE_TINT.okSoft }, CHECK_OUT: { sticker: 'pickup', tint: NOTICE_TINT.okSoft },
};

export const HEALTH_LABEL: Record<string, string> = { COLD: '感冒', FEVER: '發燒', SICK: '生病', INJURY: '受傷' };

export interface EventNoticeInput extends NoticeLinks {
  childAlias: string;
  eventType: string;
  /** Taipei HH:mm the record is for. */
  time: string;
  payload: Record<string, any>;
  /** 保母 or 家長: who recorded it. */
  recordedBy: string;
  /** A follow-up to a notice: the record was changed, or deleted. */
  change?: 'CORRECTED' | 'WITHDRAWN';
}

export function noticeFace(i: EventNoticeInput): NoticeFace {
  if (i.change === 'WITHDRAWN') {
    const label = i.eventType === 'HEALTH' ? HEALTH_LABEL[i.payload?.condition] || '身體狀況' : recordLabel(i.eventType);
    return {
      title: `${i.childAlias}這筆${label}紀錄已刪除`, big: i.time, detail: ['之前通知的這筆紀錄不算了'],
      sticker: 'journal', tint: NOTICE_TINT.okSoft, byline: `${i.recordedBy}刪除`,
    };
  }
  if (i.change === 'CORRECTED') {
    const f = noticeFace({ ...i, change: undefined });
    return { ...f, title: `更正：${f.title}`, byline: `${i.recordedBy}更正` };
  }
  const p = i.payload || {};
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : '');
  const byline = `${i.recordedBy}記錄`;
  switch (i.eventType) {
    case 'TEMPERATURE':
      return { title: `${i.childAlias}的體溫`, big: String(p.value_celsius ?? ''), unit: '°C', detail: [[s(p.measurement_site), i.time].filter(Boolean).join('・'), s(p.note)], sticker: 'temperature', tint: NOTICE_TINT.peach, byline };
    case 'HEALTH': {
      const label = HEALTH_LABEL[p.condition];
      return {
        title: label ? `${i.childAlias}${label}了` : `${i.childAlias}的身體狀況`, big: i.time, detail: [s(p.description), s(p.note)],
        sticker: p.condition === 'FEVER' ? 'temperature' : 'medicine', tint: NOTICE_TINT.peach, byline,
      };
    }
    default: {
      // Any other kind the child's notice list asks for: what it is, the time, and its details.
      const label = recordLabel(i.eventType);
      const d = FlexFormat.getItemDisplayDetails({ item_index: 0, event_type: i.eventType, occurred_at: '', payload: p });
      const look = NOTICE_LOOK[i.eventType] || { sticker: 'journal', tint: NOTICE_TINT.okSoft };
      return {
        title: label === '紀錄' ? `${i.childAlias}有新的紀錄` : `${i.childAlias}的${label}`, big: i.time,
        detail: [[d.tag, d.summary].filter(Boolean).join('・'), s(p.note)], sticker: look.sticker, tint: look.tint, byline,
      };
    }
  }
}

export const eventNoticeAltText = (i: EventNoticeInput) => noticeAltText(noticeFace(i));
export const buildEventNoticeBubble = (i: EventNoticeInput) => buildNoticeBubble(noticeFace(i), { ...i, buttonLabel: i.buttonLabel || '查看今日日誌' });
