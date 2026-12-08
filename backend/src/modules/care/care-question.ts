import { phraseRegex } from '../ai/care-phrases';
import { recordLabel } from './duplicate-check';

/**
 * Questions about today asked in LINE, answered from the saved records, never by the AI:
 * 「今天最後一次喝奶什麼時候？」「今天吃了幾次？」「還在睡嗎？」「多久沒換尿布了？」
 */
export interface CareQuestion { kind: 'FEED' | 'MEAL' | 'SLEEP' | 'DIAPER' | 'BOWEL_MOVEMENT' | 'MEDICATION' | 'TEMPERATURE' | 'HYGIENE' }

const ASKING = /[?？]\s*$|嗎|什麼時候|甚麼時候|啥時|幾點|幾次|多久|多少|有沒有|了沒|還在睡/;
/** A clock time means the message records something ("11:40 喝奶") rather than asks. */
const HAS_TIME = /\d{1,2}[:：]\d{2}|\d{1,2}\s*點(?!心)|[一二兩三四五六七八九十]+點(?!心)/;

export function parseCareQuestion(text: string): CareQuestion | null {
  const t = text.trim();
  if (!ASKING.test(t) || HAS_TIME.test(t.replace(/幾點/g, ''))) return null;
  // "可以帶尿布嗎" asks for supplies, not about today's records.
  if (/帶|補|買|快沒|沒了|剩|記得/.test(t)) return null;
  if (/藥/.test(t)) return { kind: 'MEDICATION' };
  if (phraseRegex('TEMPERATURE').test(t) || /幾度|發燒/.test(t)) return { kind: 'TEMPERATURE' };
  if (phraseRegex('BOWEL_MOVEMENT').test(t)) return { kind: 'BOWEL_MOVEMENT' };
  if (/尿布|尿尿/.test(t)) return { kind: 'DIAPER' };
  if (phraseRegex('HYGIENE').test(t)) return { kind: 'HYGIENE' };
  if (/睡|醒/.test(t)) return { kind: 'SLEEP' };
  if (phraseRegex('FEED').test(t)) return { kind: 'FEED' };
  if (phraseRegex('MEAL').test(t)) return { kind: 'MEAL' };
  return null;
}

const TZ = 'Asia/Taipei';
const day = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const hm = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
const span = (ms: number) => {
  const m = Math.max(0, Math.round(ms / 60000));
  return m < 60 ? `${m} 分鐘` : m % 60 ? `${Math.floor(m / 60)} 小時 ${m % 60} 分鐘` : `${m / 60} 小時`;
};
const DIAPER: Record<string, string> = { WET: '尿濕', SOILED: '便便', MIXED: '尿＋便', DRY: '乾爽' };
const HYGIENE: Record<string, string> = { BATH: '洗澡', CLOTHING_CHANGE: '換衣服', HAND_WASH: '洗手', ORAL_CARE: '口腔清潔', OTHER: '清潔' };
const amountOf = (p: any) => Number(p?.amount ?? p?.amount_ml) || 0;
const detail = (type: string, p: any) => {
  switch (type) {
    case 'FEED': return amountOf(p) ? `${amountOf(p)} ml` : '';
    case 'MEAL': return String(p?.description || p?.food_type || '').trim();
    case 'DIAPER': return DIAPER[p?.condition] || '';
    case 'BOWEL_MOVEMENT': return [p?.consistency, p?.color].filter(Boolean).join('、');
    case 'MEDICATION': return [p?.medication_name, p?.dosage_text].filter(Boolean).join(' ');
    case 'TEMPERATURE': return p?.value_celsius ? `${p.value_celsius}°C` : '';
    case 'HYGIENE': return HYGIENE[p?.hygiene_type] || '';
    default: return '';
  }
};

interface Rec { type: string; at: Date; payload: any }

/** Today's saved records of the kinds asked about, oldest first. */
async function todays(db: any, childId: string, types: string[], now: Date): Promise<Rec[]> {
  const from = new Date(now.getTime() - 36 * 3600_000);
  const revs: any[] = await db.careEventRevision.findMany({
    where: { occurred_at: { gte: from, lte: now }, care_event: { child_id: childId, event_type: { in: types } } },
    select: { id: true, occurred_at: true, payload: true, action: true, care_event: { select: { event_type: true, current_revision_id: true } } },
    orderBy: { occurred_at: 'asc' },
  });
  return revs
    .filter((r) => r.care_event.current_revision_id === r.id && r.action !== 'VOID' && (r.payload as any)?.temporal_status !== 'PLANNED' && day(r.occurred_at) === day(now))
    .map((r) => ({ type: r.care_event.event_type, at: r.occurred_at, payload: r.payload }));
}

/** The answer for one child, in one or two short lines. */
export async function answerCareQuestion(db: any, child: { id: string; displayAlias: string }, q: CareQuestion, now = new Date()): Promise<string> {
  const name = child.displayAlias;
  if (q.kind === 'SLEEP') {
    const recs = await todays(db, child.id, ['SLEEP_START', 'SLEEP_END'], now);
    if (!recs.length) return `${name}今天還沒有睡覺的紀錄`;
    const last = recs[recs.length - 1];
    const naps = recs.filter((r) => r.type === 'SLEEP_START').length;
    if (last.type === 'SLEEP_START') return `${name} ${hm(last.at)} 睡著，還在睡，已經睡 ${span(now.getTime() - last.at.getTime())}`;
    const start = [...recs].reverse().find((r) => r.type === 'SLEEP_START' && r.at < last.at);
    return `${name}今天睡了 ${naps} 次\n最後一次 ${hm(last.at)} 醒來${start ? `，睡了 ${span(last.at.getTime() - start.at.getTime())}` : ''}，醒來 ${span(now.getTime() - last.at.getTime())}`;
  }
  const recs = await todays(db, child.id, [q.kind], now);
  const label = recordLabel(q.kind);
  if (!recs.length) return `${name}今天還沒有${label}的紀錄`;
  const last = recs[recs.length - 1];
  const total = q.kind === 'FEED' ? recs.reduce((s, r) => s + amountOf(r.payload), 0) : 0;
  const lastDetail = detail(q.kind, last.payload);
  return `${name}今天${label} ${recs.length} 次${total ? `，共 ${total} ml` : ''}\n最後一次 ${hm(last.at)}${lastDetail ? `，${lastDetail}` : ''}，${span(now.getTime() - last.at.getTime())}前`;
}

/** Which children the question is about: the one named, else all the asker can see. */
export const childrenAsked = <C extends { displayAlias: string }>(text: string, children: C[]) => {
  const named = children.filter((c) => c.displayAlias && text.includes(c.displayAlias));
  return named.length ? named : children;
};
