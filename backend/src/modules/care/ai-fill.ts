import { activityTypeOf, hygieneTypeOf } from '../ai/care-phrases';
import { ExtractedCareEvent } from '../ai/schemas/care-extraction.schema';

/** One record the AI filled in from what was said or typed, in the shape the manual entry form saves. */
export interface FilledEntry {
  event_type: string;
  /** ISO time, or null when nothing in the words said when. */
  occurred_at: string | null;
  temporal_status: 'ACTUAL' | 'PLANNED';
  payload: Record<string, any>;
  /** What the person still has to fill in before saving: time, amount, description. */
  needs: string[];
  /** The words this record came from. */
  heard: string;
}

const TZ_OFFSET = '+08:00';
const taipeiDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(d);
const taipeiHour = (d: Date) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', hour12: false }).format(d));
const taipeiHm = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);

/** "11:40" on the day it was said, or a full ISO time; null when absent or unreadable. */
export function resolveTime(raw: string | null | undefined, now: Date): Date | null {
  if (!raw) return null;
  const hm = raw.trim().match(/^(\d{1,2}):(\d{2})$/);
  const d = hm ? new Date(`${taipeiDay(now)}T${hm[1].padStart(2, '0')}:${hm[2]}:00${TZ_OFFSET}`) : new Date(raw);
  return isNaN(d.getTime()) ? null : d;
}

export function mealTypeAt(d: Date) {
  const h = taipeiHour(d);
  return h < 10 ? '早餐' : h < 14 ? '午餐' : h < 17 ? '點心' : '晚餐';
}

function completionFrom(amount: unknown): 'FULL' | 'PARTIAL' | 'REFUSED' | 'UNKNOWN' {
  const s = String(amount ?? '');
  if (/不吃|沒吃|不肯|拒/.test(s)) return 'REFUSED';
  if (/一半|幾口|部分|一點|剩/.test(s)) return 'PARTIAL';
  if (/吃完|全部|光|整碗/.test(s)) return 'FULL';
  return 'UNKNOWN';
}

/**
 * Turns the extraction's candidates into form-ready records. Things said not to have happened
 * are dropped; anything unclear is kept with what still needs filling in, never guessed.
 */
/** Records that are about the moment they are written down, so no clock time is asked for. */
const TIMELESS = new Set(['NOTE', 'HEALTH', 'GROWTH_MEASUREMENT']);

export function toFilledEntries(events: ExtractedCareEvent[], now: Date): FilledEntry[] {
  const out: FilledEntry[] = [];
  for (const ev of events) {
    if (ev.temporal_status === 'NEGATED') continue;
    const planned = ev.event_type === 'PLANNED_PICKUP' || ev.temporal_status === 'PLANNED';
    if (planned && ev.event_type !== 'PLANNED_PICKUP') continue;
    const at = resolveTime(ev.occurred_at, now);
    const p = (ev.payload || {}) as Record<string, any>;
    const needs: string[] = at || TIMELESS.has(ev.event_type) ? [] : ['time'];
    let payload: Record<string, any> = {};
    switch (ev.event_type) {
      case 'FEED': {
        const unit = String(p.amount_unit || 'ml').toLowerCase();
        const amount = typeof p.amount === 'number' && p.amount > 0 && (unit === 'ml' || unit === 'cc') ? p.amount : undefined;
        if (amount === undefined) needs.push('amount');
        const type = p.feed_type === 'BREAST_MILK' ? 'BREAST_MILK' : p.feed_type === 'WATER' || p.feed_type === 'OTHER' ? 'OTHER' : 'FORMULA';
        payload = { milk_type: type, unit: 'ml', ...(amount !== undefined ? { amount } : {}) };
        break;
      }
      case 'MEAL': {
        const food = typeof p.food_type === 'string' && p.food_type.trim() ? p.food_type.trim() : '';
        if (!food) needs.push('description');
        payload = { meal_type: mealTypeAt(at || now), description: food, completion: completionFrom(p.amount) };
        break;
      }
      case 'CHECK_IN':
      case 'CHECK_OUT':
        payload = p.pickup_person ? { person: String(p.pickup_person) } : {};
        break;
      case 'PLANNED_PICKUP':
        payload = { ...(p.pickup_person ? { person: String(p.pickup_person) } : {}), ...(at ? { pickup_time: taipeiHm(at) } : {}) };
        break;
      case 'HYGIENE':
        payload = { hygiene_type: ['BATH', 'CLOTHING_CHANGE', 'HAND_WASH', 'ORAL_CARE', 'OTHER'].includes(p.hygiene_type) ? p.hygiene_type : hygieneTypeOf(ev.source_span || '') };
        break;
      case 'DIAPER':
        if (!['WET', 'SOILED', 'MIXED', 'DRY'].includes(p.condition)) needs.push('condition');
        payload = ['WET', 'SOILED', 'MIXED', 'DRY'].includes(p.condition) ? { condition: p.condition } : {};
        break;
      case 'ACTIVITY': {
        const title = typeof p.title === 'string' ? p.title.trim().slice(0, 100) : '';
        if (!title) needs.push('description');
        payload = { activity_type: p.activity_type ? String(p.activity_type) : activityTypeOf(title), title, ...(Number.isInteger(p.duration_minutes) && p.duration_minutes > 0 ? { duration_minutes: p.duration_minutes } : {}) };
        break;
      }
      case 'NOTE': {
        const content = typeof p.content === 'string' ? p.content.trim().slice(0, 500) : '';
        if (!content) needs.push('description');
        payload = { note_type: 'TEACHER_REMARK', content };
        break;
      }
      case 'TEMPERATURE': {
        const v = Number(p.value_celsius);
        if (!(v >= 30 && v <= 45)) needs.push('value_celsius');
        payload = { ...(v >= 30 && v <= 45 ? { value_celsius: v } : {}), ...(p.measurement_site ? { measurement_site: String(p.measurement_site) } : {}) };
        break;
      }
      case 'MEDICATION': {
        const name = typeof p.medication_name === 'string' ? p.medication_name.trim().slice(0, 60) : '';
        const dose = typeof p.dosage_text === 'string' ? p.dosage_text.trim().slice(0, 40) : '';
        if (!name) needs.push('medication_name');
        if (!dose) needs.push('dosage_text');
        payload = { medication_name: name, dosage_text: dose };
        break;
      }
      case 'GROWTH_MEASUREMENT': {
        const pick = (v: any, max: number) => (typeof v === 'number' && v > 0 && v <= max ? v : undefined);
        payload = Object.fromEntries(Object.entries({ height_cm: pick(p.height_cm, 200), weight_kg: pick(p.weight_kg, 100), head_circumference_cm: pick(p.head_circumference_cm, 80) }).filter(([, v]) => v !== undefined));
        if (!Object.keys(payload).length) needs.push('measurement');
        break;
      }
      case 'HEALTH': {
        const description = typeof p.description === 'string' ? p.description.trim().slice(0, 300) : '';
        if (!description) needs.push('description');
        payload = { condition: ['COLD', 'FEVER', 'SICK', 'INJURY', 'OTHER'].includes(p.condition) ? p.condition : 'OTHER', description };
        break;
      }
      case 'BOWEL_MOVEMENT':
        payload = { ...(p.consistency ? { consistency: String(p.consistency) } : {}), ...(p.color ? { color: String(p.color) } : {}), ...(p.note ? { note: String(p.note).slice(0, 200) } : {}) };
        break;
      default:
        payload = {};
    }
    if (typeof p.notes === 'string' && p.notes.trim()) payload.note = p.notes.trim().slice(0, 200);
    out.push({
      event_type: ev.event_type,
      occurred_at: at ? at.toISOString() : TIMELESS.has(ev.event_type) ? now.toISOString() : null,
      temporal_status: planned ? 'PLANNED' : 'ACTUAL',
      payload,
      needs: ev.temporal_status === 'UNCERTAIN' && !needs.includes('time') ? [...needs, 'confirm'] : needs,
      heard: ev.source_span || '',
    });
  }
  return out.sort((a, b) => (a.occurred_at || '9').localeCompare(b.occurred_at || '9'));
}
