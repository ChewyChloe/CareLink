import { phraseRegex } from '../ai/care-phrases';
import { recordLabel } from './duplicate-check';

/**
 * 「跟昨天一樣」: yesterday's milk and meals (or only the kind named: 「喝奶跟昨天一樣」),
 * at the same times today, up to now. Made into a card to confirm, never saved on its own.
 */
const SAME = /(跟|和|同|與|照)\s*昨天\s*(一樣|相同|差不多)?|同昨天|照抄昨天/;
const COPYABLE = ['FEED', 'MEAL', 'SLEEP_START', 'SLEEP_END', 'DIAPER', 'BOWEL_MOVEMENT', 'HYGIENE', 'ACTIVITY'] as const;

export function parseSameAsYesterday(text: string): string[] | null {
  const t = text.trim();
  if (!SAME.test(t) || /[?？]|嗎/.test(t)) return null;
  const named: string[] = [];
  if (phraseRegex('FEED').test(t)) named.push('FEED');
  if (/副食品|吃飯|吃東西|餐|點心/.test(t)) named.push('MEAL');
  if (/睡/.test(t)) named.push('SLEEP_START', 'SLEEP_END');
  if (/尿布/.test(t)) named.push('DIAPER');
  if (/洗澡/.test(t)) named.push('HYGIENE');
  return named.length ? named : ['FEED', 'MEAL'];
}

const TZ = 'Asia/Taipei';
const day = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const hm = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
const KEEP_OUT = new Set(['temporal_status', 'source', 'client_ref']);

export interface CopiedItem { item_index: number; event_type: string; temporal_status: 'ACTUAL'; occurred_at: string; payload: Record<string, any>; missing_fields: string[]; source_span: string }

/** Yesterday's records of these kinds, moved to today at the same clock time, those not later than now. */
export async function yesterdaysRecords(db: any, childId: string, types: string[], now = new Date()): Promise<CopiedItem[]> {
  const today = day(now);
  const yesterday = day(new Date(now.getTime() - 24 * 3600_000));
  const revs: any[] = await db.careEventRevision.findMany({
    where: { occurred_at: { gte: new Date(now.getTime() - 50 * 3600_000), lte: now }, care_event: { child_id: childId, event_type: { in: types.filter((t) => (COPYABLE as readonly string[]).includes(t)) } } },
    select: { id: true, occurred_at: true, payload: true, action: true, care_event: { select: { event_type: true, current_revision_id: true } } },
    orderBy: { occurred_at: 'asc' },
  });
  return revs
    .filter((r) => r.care_event.current_revision_id === r.id && r.action !== 'VOID' && (r.payload as any)?.temporal_status !== 'PLANNED' && day(r.occurred_at) === yesterday)
    .map((r) => ({ at: new Date(`${today}T${hm(r.occurred_at)}:00+08:00`), r }))
    .filter(({ at }) => at <= now)
    .map(({ at, r }, i) => ({
      item_index: i,
      event_type: r.care_event.event_type,
      temporal_status: 'ACTUAL' as const,
      occurred_at: at.toISOString(),
      payload: Object.fromEntries(Object.entries((r.payload as any) || {}).filter(([k]) => !KEEP_OUT.has(k))),
      missing_fields: [],
      source_span: `跟昨天一樣（昨天 ${hm(r.occurred_at)} ${recordLabel(r.care_event.event_type)}）`,
    }));
}

export const kindsText = (types: string[]) => [...new Set(types.map((t) => (t.startsWith('SLEEP') ? '睡覺' : recordLabel(t))))].join('、');
