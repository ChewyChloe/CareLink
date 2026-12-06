import type { Tone } from '../../components/ui';
import { displayTime } from '../../lib/care-display';

/**
 * How each event type looks in the daily log. Summaries only restate what was
 * recorded: no health judgments, no invented defaults (e.g. no "體溫正常").
 */
interface Meta { label: string; icon: string; tone: Tone }

const META: Record<string, Meta> = {
  FEED: { label: '喝奶', icon: 'baby_changing_station', tone: 'secondary' },
  MEAL: { label: '副食品', icon: 'restaurant', tone: 'secondary' },
  SLEEP_START: { label: '睡著', icon: 'bedtime', tone: 'tertiary' },
  SLEEP_END: { label: '醒來', icon: 'wb_sunny', tone: 'tertiary' },
  DIAPER: { label: '換尿布', icon: 'water_drop', tone: 'tertiary' },
  BOWEL_MOVEMENT: { label: '排便', icon: 'spa', tone: 'secondary' },
  HYGIENE: { label: '清潔', icon: 'shower', tone: 'tertiary' },
  TEMPERATURE: { label: '體溫', icon: 'device_thermostat', tone: 'primary' },
  MEDICATION: { label: '用藥', icon: 'medication', tone: 'error' },
  HEALTH: { label: '身體狀況', icon: 'healing', tone: 'error' },
  ACTIVITY: { label: '活動', icon: 'toys', tone: 'success' },
  GROWTH_MEASUREMENT: { label: '生長', icon: 'straighten', tone: 'success' },
  NOTE: { label: '叮嚀', icon: 'chat', tone: 'neutral' },
  CHECK_IN: { label: '到園', icon: 'login', tone: 'primary' },
  CHECK_OUT: { label: '離園', icon: 'logout', tone: 'primary' },
  PLANNED_PICKUP: { label: '預計接回', icon: 'schedule', tone: 'primary' },
  NIGHT_STAY: { label: '留宿', icon: 'night_shelter', tone: 'tertiary' },
};

export const eventMeta = (type: string): Meta => META[type] || { label: '紀錄', icon: 'edit_note', tone: 'neutral' };

const str = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim());
const join = (...parts: unknown[]) => parts.map(str).filter(Boolean).join('，');

const MILK: Record<string, string> = { FORMULA: '配方奶', BREAST_MILK: '母乳', OTHER: '其他' };
const DIAPER: Record<string, string> = { WET: '尿濕', SOILED: '便便', MIXED: '尿＋便', DRY: '乾爽' };
const MEAL_DONE: Record<string, string> = { FULL: '吃完', PARTIAL: '吃一些', REFUSED: '沒吃' };
export const HEALTH_LABEL: Record<string, string> = { COLD: '感冒', FEVER: '發燒', SICK: '生病', INJURY: '受傷', OTHER: '其他' };
const HYGIENE: Record<string, string> = { BATH: '洗澡', CLOTHING_CHANGE: '換衣服', HAND_WASH: '洗手', ORAL_CARE: '口腔清潔' };

/** One-line description of what was recorded. Empty string when nothing beyond the type was recorded. */
export function eventSummary(type: string, payload: Record<string, any> = {}, durationText?: string): string {
  const p = payload || {};
  switch (type) {
    case 'FEED': {
      const amt = p.amount ?? p.amount_ml;
      return join(amt !== undefined && amt !== '' ? `${amt} ${p.unit || 'ml'}` : '', MILK[p.milk_type]);
    }
    case 'MEAL':
      return join(p.meal_type, p.description, p.amount ? `${p.amount} ${p.amount_unit || ''}` : '', MEAL_DONE[p.completion]);
    case 'SLEEP_END':
      return str(durationText);
    case 'DIAPER':
      return DIAPER[p.condition] || '';
    case 'BOWEL_MOVEMENT':
      return join(p.consistency, p.color);
    case 'HYGIENE':
      return HYGIENE[p.hygiene_type] || '';
    case 'TEMPERATURE':
      return join(p.value_celsius !== undefined ? `${p.value_celsius}°C` : '', p.measurement_site || p.site);
    case 'MEDICATION':
      return join(p.medication_name, p.dosage_text);
    case 'HEALTH':
      return join(HEALTH_LABEL[p.condition], p.description);
    case 'ACTIVITY':
      return join(p.title || p.activity_type, p.duration_minutes ? `${p.duration_minutes} 分鐘` : '');
    case 'GROWTH_MEASUREMENT':
      return join(
        p.height_cm ? `身高 ${p.height_cm} cm` : '',
        p.weight_kg ? `體重 ${p.weight_kg} kg` : '',
        p.head_circumference_cm ? `頭圍 ${p.head_circumference_cm} cm` : '',
      );
    case 'NOTE':
      return str(p.content);
    case 'CHECK_IN':
    case 'CHECK_OUT':
      return p.person ? `${type === 'CHECK_IN' ? '送來' : '接回'}：${p.person}` : '';
    case 'PLANNED_PICKUP':
      return join(p.pickup_time ? `預計 ${displayTime(String(p.pickup_time))}` : '', p.person);
    default:
      return str(p.notes || p.note);
  }
}

/** Minutes → "1 小時 25 分" / "40 分" (spaces kept so screen readers and tests read it naturally). */
export function sleepParts(minutes: number): Array<[string, string]> {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return [[String(m), '分']];
  return m ? [[String(h), '小時'], [String(m), '分']] : [[String(h), '小時']];
}
