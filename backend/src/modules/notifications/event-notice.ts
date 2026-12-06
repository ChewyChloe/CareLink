/**
 * Instant notices for records the other side should hear about now: a cold, fever, illness or
 * injury (身體狀況), and a temperature at or above FEVER_FROM. Everything else waits for the
 * evening summary.
 */
export const EVENT_NOTICE_KIND = 'EVENT_NOTICE';
export const NOTICE_EVENT_TYPES = ['HEALTH', 'TEMPERATURE'] as const;
/** A temperature from this value on is sent at once; the card shows the number only. */
export const FEVER_FROM = 37.5;

export const mayNotify = (type: string) => (NOTICE_EVENT_TYPES as readonly string[]).includes(type);

export function worthNotice(type: string, payload: Record<string, any> | null | undefined) {
  if (type === 'HEALTH') return true;
  if (type === 'TEMPERATURE') return Number(payload?.value_celsius) >= FEVER_FROM;
  return false;
}

/** Queues a notice for each record that may need one; the worker checks the saved values. */
export async function queueEventNotices(db: any, events: Array<{ id: string; event_type: string }>) {
  const data = events.filter((e) => mayNotify(e.event_type)).map((e) => ({
    kind: EVENT_NOTICE_KIND, dedupe_key: `notice:${e.id}`, status: 'READY', attempts: 0, payload_refs: { eventId: e.id },
  }));
  if (data.length) await db.job.createMany({ data, skipDuplicates: true });
  return data.length;
}
