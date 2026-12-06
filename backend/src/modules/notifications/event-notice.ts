/**
 * Important records reach the parents at once, not only in the evening summary: temperature,
 * medicine, drop-off and pickup. Parents cannot turn these off.
 */
export const EVENT_NOTICE_KIND = 'EVENT_NOTICE';
export const IMPORTANT_EVENT_TYPES = ['TEMPERATURE', 'MEDICATION', 'CHECK_IN', 'CHECK_OUT', 'PLANNED_PICKUP'] as const;

export const isImportant = (type: string) => (IMPORTANT_EVENT_TYPES as readonly string[]).includes(type);

/**
 * Queues one notice per important event; the worker works out who to tell when it sends.
 * `db` may be a transaction. Queuing twice for the same event adds nothing.
 */
export async function queueEventNotices(db: any, events: Array<{ id: string; event_type: string }>) {
  const data = events.filter((e) => isImportant(e.event_type)).map((e) => ({
    kind: EVENT_NOTICE_KIND, dedupe_key: `notice:${e.id}`, status: 'READY', attempts: 0, payload_refs: { eventId: e.id },
  }));
  if (data.length) await db.job.createMany({ data, skipDuplicates: true });
  return data.length;
}
