/**
 * The same record twice: same child, same kind, same minute. A note, a health report or a
 * measurement is about the moment it was written, so for those it is the same words or numbers
 * on the same day.
 */
const TIMELESS = new Set(['NOTE', 'HEALTH', 'GROWTH_MEASUREMENT']);
const LABEL: Record<string, string> = {
  FEED: '喝奶', MEAL: '副食品', SLEEP_START: '開始睡', SLEEP_END: '睡醒', CHECK_IN: '送到', CHECK_OUT: '接走',
  PLANNED_PICKUP: '預計接送', NIGHT_STAY: '留宿', DIAPER: '換尿布', BOWEL_MOVEMENT: '排便', ACTIVITY: '活動', NOTE: '叮嚀',
  TEMPERATURE: '體溫', MEDICATION: '用藥', GROWTH_MEASUREMENT: '身高體重', HEALTH: '身體狀況', HYGIENE: '清潔',
};
export const recordLabel = (type: string) => LABEL[type] || '紀錄';

const day = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(d);
const hm = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
const words = (type: string, p: any) =>
  type === 'NOTE' ? String(p?.content || '').trim()
    : type === 'HEALTH' ? `${p?.condition}|${String(p?.description || '').trim()}`
      : [p?.height_cm, p?.weight_kg, p?.head_circumference_cm].map((v) => (v === undefined || v === null ? '' : Number(v))).join('|');

export interface Candidate { event_type: string; occurred_at: Date; payload?: any }

/** For each candidate, the time of the same record already saved, or null. */
export async function findRecorded(db: any, childId: string, items: Candidate[]): Promise<Array<Date | null>> {
  const valid = items.filter((i) => i.occurred_at && !isNaN(i.occurred_at.getTime()));
  if (!valid.length) return items.map(() => null);
  const times = valid.map((i) => i.occurred_at.getTime());
  const from = new Date(Math.min(...times) - 24 * 3600_000);
  const to = new Date(Math.max(...times) + 24 * 3600_000);
  const saved: Array<{ id: string; occurred_at: Date; payload: any; action: string; care_event: { event_type: string; current_revision_id: string | null } }> =
    await db.careEventRevision.findMany({
      where: { occurred_at: { gte: from, lte: to }, care_event: { child_id: childId, event_type: { in: [...new Set(valid.map((i) => i.event_type))] } } },
      select: { id: true, occurred_at: true, payload: true, action: true, care_event: { select: { event_type: true, current_revision_id: true } } },
    });
  const current = saved.filter((r) => r.care_event.current_revision_id === r.id && r.action !== 'VOID');
  return items.map((item) => {
    if (!item.occurred_at || isNaN(item.occurred_at.getTime())) return null;
    const hit = current.find((r) => r.care_event.event_type === item.event_type && (TIMELESS.has(item.event_type)
      ? day(r.occurred_at) === day(item.occurred_at) && words(item.event_type, r.payload) === words(item.event_type, item.payload)
      : Math.abs(r.occurred_at.getTime() - item.occurred_at.getTime()) < 60_000));
    return hit ? hit.occurred_at : null;
  });
}

/** "11:40 喝奶、13:10 開始睡" */
export const describeRecorded = (items: Array<{ event_type: string; at: Date }>) =>
  items.map((i) => (TIMELESS.has(i.event_type) ? recordLabel(i.event_type) : `${hm(i.at)} ${recordLabel(i.event_type)}`)).join('、');

export const alreadyRecordedText = (items: Array<{ event_type: string; at: Date }>) => `紀錄過了：${describeRecorded(items)}，不會再存一次`;
