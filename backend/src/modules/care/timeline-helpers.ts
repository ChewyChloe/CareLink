/**
 * Formats user-facing provenance text based on source type and instruction.
 */
export function formatProvenanceText(
  sourceType?: string | null,
  instruction?: { content?: string } | null,
): string {
  if (sourceType === 'LINE_AI') {
    return '建立方式：LINE 訊息 AI 整理後經人員確認';
  }
  if (sourceType === 'MANUAL') {
    if (instruction?.content) {
      return `建立方式：手動紀錄（家長委託：${instruction.content}）`;
    }
    return '建立方式：手動紀錄';
  }
  if (sourceType === 'SYSTEM') {
    return '建立方式：系統排程或自動紀錄';
  }
  return `建立方式：${sourceType || '手動紀錄'}`;
}

/**
 * Splits a sleep interval across Asia/Taipei midnight boundaries.
 * Taiwan Standard Time is fixed at UTC+8 without daylight saving time.
 */
export function splitIntervalIntoDays(
  startDate: Date,
  endDate: Date,
): Array<{ dateKey: string; minutes: number }> {
  const startMs = startDate.getTime();
  const endMs = endDate.getTime();
  if (startMs >= endMs) return [];

  const results: Array<{ dateKey: string; minutes: number }> = [];
  const OFFSET_MS = 8 * 60 * 60 * 1000; // Asia/Taipei is UTC+8

  let currentMs = startMs;
  while (currentMs < endMs) {
    const taipeiMs = currentMs + OFFSET_MS;
    const d = new Date(taipeiMs);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    const dateKey = `${y}-${m}-${day}`;

    // Calculate midnight of the next day in Asia/Taipei
    const nextMidnightTaipeiUtc = Date.UTC(y, d.getUTCMonth(), d.getUTCDate() + 1);
    const nextMidnightRealMs = nextMidnightTaipeiUtc - OFFSET_MS;

    const segmentEndMs = Math.min(endMs, nextMidnightRealMs);
    const diffMinutes = Math.max(0, Math.round((segmentEndMs - currentMs) / 60000));

    if (diffMinutes > 0) {
      results.push({ dateKey, minutes: diffMinutes });
    }

    currentMs = segmentEndMs;
  }

  return results;
}

/**
 * Extracts valid paired SLEEP_START -> SLEEP_END intervals from confirmed events.
 * Ignores VOID and PLANNED events.
 */
export function extractSleepIntervals(
  eventsWithRev: Array<{ event: any; rev: any; occurredAt: Date }>,
): Array<{ start: Date; end: Date; startEventId: string; endEventId: string }> {
  const valid = eventsWithRev
    .filter((x) => {
      if (x.rev.action === 'VOID') return false;
      const payload = (x.rev.payload || {}) as Record<string, any>;
      if (payload.temporal_status === 'PLANNED' || x.event.event_type === 'PLANNED_PICKUP') return false;
      return x.event.event_type === 'SLEEP_START' || x.event.event_type === 'SLEEP_END';
    })
    .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());

  const intervals: Array<{ start: Date; end: Date; startEventId: string; endEventId: string }> = [];
  let pendingStart: { event: any; rev: any; occurredAt: Date } | null = null;

  for (const item of valid) {
    if (item.event.event_type === 'SLEEP_START') {
      pendingStart = item;
    } else if (item.event.event_type === 'SLEEP_END' && pendingStart) {
      if (item.occurredAt > pendingStart.occurredAt) {
        intervals.push({
          start: pendingStart.occurredAt,
          end: item.occurredAt,
          startEventId: pendingStart.event.id,
          endEventId: item.event.id,
        });
      }
      pendingStart = null;
    }
  }

  return intervals;
}
