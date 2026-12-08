/**
 * Instant notices for records the other side should hear about now: a cold, fever, illness or
 * injury (身體狀況), and a temperature at or above FEVER_FROM. Everything else waits for the
 * evening summary.
 */
export const EVENT_NOTICE_KIND = 'EVENT_NOTICE';
/** Sent at once unless the child's own list says otherwise. */
export const NOTICE_EVENT_TYPES = ['HEALTH', 'TEMPERATURE'] as const;
/** A temperature from this value on is sent at once; the card shows the number only. */
export const FEVER_FROM = 37.5;

/** The kinds this child's notices are for: the list set on LINE or in the app, or the default. */
export function noticeTypesOf(child: { notice_types?: unknown } | null | undefined): string[] {
  const v = child?.notice_types;
  return Array.isArray(v) ? v.filter((t): t is string => typeof t === 'string') : [...NOTICE_EVENT_TYPES];
}

export const mayNotify = (type: string, types: readonly string[] = NOTICE_EVENT_TYPES) => types.includes(type);

export function worthNotice(type: string, payload: Record<string, any> | null | undefined, types: readonly string[] = NOTICE_EVENT_TYPES) {
  if (!types.includes(type)) return false;
  // A normal temperature is not news; only a fever goes out at once.
  if (type === 'TEMPERATURE') return Number(payload?.value_celsius) >= FEVER_FROM;
  return true;
}

/** Queues a notice for each record that may need one; the worker checks the saved values. */
export async function queueEventNotices(db: any, events: Array<{ id: string; event_type: string; child_id?: string }>) {
  const childIds = [...new Set(events.map((e) => e.child_id).filter(Boolean))] as string[];
  const lists = new Map<string, string[]>();
  if (childIds.length && db.child?.findMany) {
    const rows = await db.child.findMany({ where: { id: { in: childIds } }, select: { id: true, notice_types: true } }).catch(() => []);
    for (const r of rows || []) lists.set(r.id, noticeTypesOf(r));
  }
  const data = events.filter((e) => mayNotify(e.event_type, (e.child_id && lists.get(e.child_id)) || NOTICE_EVENT_TYPES)).map((e) => ({
    kind: EVENT_NOTICE_KIND, dedupe_key: `notice:${e.id}`, status: 'READY', attempts: 0, payload_refs: { eventId: e.id },
  }));
  if (data.length) await db.job.createMany({ data, skipDuplicates: true });
  return data.length;
}
