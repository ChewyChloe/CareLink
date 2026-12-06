import { extractSleepIntervals, splitIntervalIntoDays } from '../care/timeline-helpers';

/**
 * What happened on one day, ready for the evening summary. Pure: built only from
 * confirmed records, never guessed or written by AI. Planned and voided records are left out.
 */
export interface DayDigest {
  date: string; // YYYY-MM-DD, Asia/Taipei
  total: number;
  check_in: string | null; // HH:MM
  check_out: { time: string; person: string | null } | null;
  feeds: Array<{ time: string; ml: number | null; kind: string | null }>;
  feed_total_ml: number;
  sleeps: Array<{ start: string; end: string; minutes: number }>;
  sleep_total_minutes: number;
  meals: Array<{ time: string; text: string; completion: string | null }>;
  diapers: number;
  bowel_movements: number;
  temperatures: Array<{ time: string; celsius: number; site: string | null }>;
  medications: Array<{ time: string; text: string }>;
  activities: Array<{ time: string; text: string }>;
  notes: string[];
}

export interface DigestEvent {
  id: string;
  event_type: string;
  occurred_at: Date;
  payload: Record<string, any> | null;
  action?: string | null;
}

const TZ = 'Asia/Taipei';
export const taipeiDate = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
export const taipeiTime = (d: Date) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);

const MILK: Record<string, string> = { FORMULA: '配方奶', BREAST_MILK: '母乳', OTHER: '其他' };
const COMPLETION: Record<string, string> = { FULL: '吃光光', PARTIAL: '吃了一部分', REFUSED: '不太想吃' };

export function fmtDuration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? (m ? `${h} 小時 ${m} 分` : `${h} 小時`) : `${m} 分`;
}

export function buildDayDigest(events: DigestEvent[], date: string): DayDigest {
  const live = events.filter((e) => {
    const p = e.payload || {};
    return e.action !== 'VOID' && p.temporal_status !== 'PLANNED' && e.event_type !== 'PLANNED_PICKUP';
  });

  // Sleep may cross midnight, so it is cut at the day's edges.
  const sleeps: DayDigest['sleeps'] = [];
  const intervals = extractSleepIntervals(live.map((e) => ({ event: { id: e.id, event_type: e.event_type }, rev: { action: e.action, payload: e.payload }, occurredAt: e.occurred_at })));
  for (const iv of intervals) {
    const inDay = splitIntervalIntoDays(iv.start, iv.end).filter((s) => s.dateKey === date).reduce((n, s) => n + s.minutes, 0);
    if (inDay > 0) sleeps.push({ start: taipeiTime(iv.start), end: taipeiTime(iv.end), minutes: inDay });
  }

  const day = live.filter((e) => taipeiDate(e.occurred_at) === date).sort((a, b) => a.occurred_at.getTime() - b.occurred_at.getTime());
  const d: DayDigest = {
    date, total: day.length, check_in: null, check_out: null,
    feeds: [], feed_total_ml: 0, sleeps, sleep_total_minutes: sleeps.reduce((n, s) => n + s.minutes, 0),
    meals: [], diapers: 0, bowel_movements: 0, temperatures: [], medications: [], activities: [], notes: [],
  };

  for (const e of day) {
    const p = e.payload || {};
    const time = taipeiTime(e.occurred_at);
    switch (e.event_type) {
      case 'CHECK_IN': d.check_in ??= time; break;
      case 'CHECK_OUT': d.check_out = { time, person: p.person || null }; break;
      case 'FEED': {
        const amt = typeof (p.amount ?? p.amount_ml) === 'number' && (p.unit || 'ml') === 'ml' ? (p.amount ?? p.amount_ml) : null;
        d.feeds.push({ time, ml: amt, kind: MILK[p.milk_type] || null });
        d.feed_total_ml += amt || 0;
        break;
      }
      case 'MEAL':
        d.meals.push({ time, text: [p.meal_type, p.description].filter(Boolean).join(' ') || '用餐', completion: COMPLETION[p.completion] || null });
        break;
      case 'DIAPER': d.diapers += 1; break;
      case 'BOWEL_MOVEMENT': d.bowel_movements += 1; break;
      case 'TEMPERATURE':
        if (typeof p.value_celsius === 'number') d.temperatures.push({ time, celsius: p.value_celsius, site: p.measurement_site || null });
        break;
      case 'MEDICATION':
        d.medications.push({ time, text: [p.medication_name || '用藥', p.dosage_text].filter(Boolean).join(' ') });
        break;
      case 'ACTIVITY':
        d.activities.push({ time, text: (p.title || p.activity_type || '活動') + (p.duration_minutes ? `・${p.duration_minutes} 分鐘` : '') });
        break;
      case 'NOTE':
        if (p.content) d.notes.push(String(p.content));
        break;
    }
  }
  return d;
}
