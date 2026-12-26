/**
 * Every manual-entry category is described here once: its fields, defaults and how
 * the values become the API payload. The form renders from these definitions, so
 * AI pre-fill only has to produce field values.
 */
export type Values = Record<string, string>;

export type FieldDef =
  | { kind: 'choice'; key: string; label: string; options: Array<{ value: string; label: string; icon?: string }>; columns?: 2 | 3 | 4 }
  | { kind: 'number'; key: string; label: string; unit?: string; step?: number; min?: number; max?: number; decimals?: number; optional?: boolean }
  | { kind: 'text'; key: string; label: string; placeholder?: string; required?: boolean }
  | { kind: 'textarea'; key: string; label: string; placeholder?: string; required?: boolean };

export interface DailySummary {
  total_records: number;
  feed_count: number;
  total_feed_amount_ml: number;
  sleep_segments: number;
  sleep_duration_text: string;
  total_sleep_minutes?: number;
  diaper_count: number;
  bowel_movement_count: number;
  latest_temperature?: number | null;
  meal_count: number;
  activity_count: number;
  medication_count: number;
  hygiene_count: number;
  growth_count: number;
}

export interface EntryCategory {
  key: string;
  label: string;
  /** Short reminder of what the category covers, shown beside the label. */
  hint: string;
  fields: FieldDef[];
  defaults: Values;
  /** Whether the shared free-text note field is shown. */
  note?: boolean;
  eventType: (v: Values) => string;
  payload: (v: Values, time: string) => Record<string, unknown>;
  /** Today's tally for the picker, as plain text, or null when nothing is recorded. */
  summary?: (s: DailySummary) => string | null;
}

const num = (s: string | undefined) => (s === undefined || s.trim() === '' ? undefined : Number(s));
const count = (n?: number, unit = '次') => (n ? `${n} ${unit}` : null);
const sleepText = (s: DailySummary) => {
  if (!s.sleep_segments) return null;
  const m = s.total_sleep_minutes ?? 0;
  if (!m) return `${s.sleep_segments} 段`;
  const h = Math.floor(m / 60);
  return [h && `${h} 小時`, m % 60 && `${m % 60} 分`].filter(Boolean).join(' ');
};

export const CATEGORIES: EntryCategory[] = [
  {
    key: 'FEED', label: '喝奶', hint: '配方奶、母乳', note: true,
    fields: [
      { kind: 'choice', key: 'milk_type', label: '奶的種類', options: [{ value: 'FORMULA', label: '配方奶' }, { value: 'BREAST_MILK', label: '母乳' }, { value: 'OTHER', label: '其他' }] },
      { kind: 'number', key: 'amount', label: '奶量', unit: 'ml', step: 10, min: 1, max: 500 },
    ],
    defaults: { milk_type: 'FORMULA', amount: '150' },
    eventType: () => 'FEED',
    payload: (v) => ({ milk_type: v.milk_type, amount: Number(v.amount), unit: 'ml' }),
    summary: (s) => (s.feed_count ? `${s.feed_count} 次，${s.total_feed_amount_ml} ml` : null),
  },
  {
    key: 'SLEEP', label: '睡眠', hint: '入睡、醒來', note: true,
    fields: [{ kind: 'choice', key: 'action', label: '狀態', columns: 2, options: [{ value: 'SLEEP_START', label: '睡著了' }, { value: 'SLEEP_END', label: '醒來了' }] }],
    defaults: { action: 'SLEEP_START' },
    eventType: (v) => v.action,
    payload: () => ({}),
    summary: sleepText,
  },
  {
    key: 'DIAPER', label: '尿布', hint: '尿濕、便便', note: true,
    fields: [{ kind: 'choice', key: 'condition', label: '尿布狀況', columns: 2, options: [{ value: 'WET', label: '尿濕' }, { value: 'SOILED', label: '便便' }, { value: 'MIXED', label: '尿＋便' }, { value: 'DRY', label: '乾爽' }] }],
    defaults: { condition: 'WET' },
    eventType: () => 'DIAPER',
    payload: (v) => ({ condition: v.condition }),
    summary: (s) => count(s.diaper_count),
  },
  {
    key: 'MEAL', label: '副食品', hint: '正餐、點心', note: true,
    fields: [
      { kind: 'choice', key: 'meal_type', label: '餐別', columns: 4, options: ['早餐', '午餐', '點心', '晚餐'].map((x) => ({ value: x, label: x })) },
      { kind: 'text', key: 'description', label: '吃了什麼', placeholder: '例：南瓜粥、蒸蛋', required: true },
      { kind: 'choice', key: 'completion', label: '吃了多少', columns: 4, options: [{ value: 'FULL', label: '吃完' }, { value: 'PARTIAL', label: '吃一些' }, { value: 'REFUSED', label: '不吃' }, { value: 'UNKNOWN', label: '不確定' }] },
    ],
    defaults: { meal_type: '午餐', description: '', completion: 'FULL' },
    eventType: () => 'MEAL',
    payload: (v) => ({ meal_type: v.meal_type, description: v.description.trim(), completion: v.completion }),
    summary: (s) => count(s.meal_count, '餐'),
  },
  {
    key: 'TEMPERATURE', label: '體溫', hint: '耳溫、額溫', note: true,
    fields: [
      { kind: 'number', key: 'value_celsius', label: '溫度', unit: '°C', step: 0.1, min: 25, max: 50, decimals: 1 },
      { kind: 'choice', key: 'site', label: '量測部位', options: ['耳溫', '額溫', '腋溫'].map((x) => ({ value: x, label: x })) },
    ],
    defaults: { value_celsius: '36.5', site: '耳溫' },
    eventType: () => 'TEMPERATURE',
    payload: (v) => ({ value_celsius: Number(v.value_celsius), measurement_site: v.site }),
    summary: (s) => (s.latest_temperature != null ? `最近 ${s.latest_temperature}°C` : null),
  },
  {
    key: 'PICKUP', label: '接送', hint: '到達、離開', note: true,
    fields: [
      { kind: 'choice', key: 'type', label: '類型', options: [{ value: 'CHECK_IN', label: '到達' }, { value: 'CHECK_OUT', label: '離開' }, { value: 'PLANNED_PICKUP', label: '預計接回' }] },
      { kind: 'choice', key: 'person', label: '接送人', columns: 4, options: ['媽媽', '爸爸', '祖父母', '其他'].map((x) => ({ value: x, label: x })) },
    ],
    defaults: { type: 'CHECK_IN', person: '媽媽' },
    eventType: (v) => v.type,
    payload: (v, time) => ({ person: v.person, pickup_time: time }),
  },
  {
    key: 'BOWEL_MOVEMENT', label: '排便', hint: '形狀、顏色', note: true,
    fields: [
      { kind: 'choice', key: 'consistency', label: '形狀', columns: 4, options: ['水便', '軟便', '成形', '偏硬'].map((x) => ({ value: x, label: x })) },
      { kind: 'choice', key: 'color', label: '顏色', columns: 4, options: ['金黃色', '黃綠色', '褐色', '其他'].map((x) => ({ value: x, label: x })) },
    ],
    defaults: { consistency: '軟便', color: '金黃色' },
    eventType: () => 'BOWEL_MOVEMENT',
    payload: (v) => ({ consistency: v.consistency, color: v.color }),
    summary: (s) => count(s.bowel_movement_count),
  },
  {
    key: 'MEDICATION', label: '用藥', hint: '依家長委託', note: true,
    fields: [
      { kind: 'text', key: 'name', label: '藥品名稱', placeholder: '照藥袋上的名稱填寫', required: true },
      { kind: 'text', key: 'dosage', label: '劑量', placeholder: '例：5 ml', required: true },
    ],
    defaults: { name: '', dosage: '' },
    eventType: () => 'MEDICATION',
    payload: (v, time) => ({ medication_name: v.name.trim(), dosage_text: v.dosage.trim(), administered_at: time }),
    summary: (s) => count(s.medication_count),
  },
  {
    key: 'HEALTH', label: '身體狀況', hint: '感冒、生病、受傷',
    fields: [
      { kind: 'choice', key: 'condition', label: '狀況', columns: 4, options: [{ value: 'COLD', label: '感冒' }, { value: 'FEVER', label: '發燒' }, { value: 'SICK', label: '生病' }, { value: 'INJURY', label: '受傷' }] },
      { kind: 'textarea', key: 'description', label: '說明', placeholder: '例：下午跌倒，膝蓋擦傷，已清潔', required: true },
    ],
    defaults: { condition: 'COLD', description: '' },
    eventType: () => 'HEALTH',
    payload: (v) => ({ condition: v.condition, description: v.description.trim() }),
  },
  {
    key: 'HYGIENE', label: '清潔', hint: '洗澡、換衣', note: true,
    fields: [{ kind: 'choice', key: 'type', label: '項目', options: [{ value: 'BATH', label: '洗澡' }, { value: 'CLOTHING_CHANGE', label: '換衣服' }, { value: 'HAND_WASH', label: '洗手' }, { value: 'ORAL_CARE', label: '口腔清潔' }, { value: 'OTHER', label: '其他' }] }],
    defaults: { type: 'CLOTHING_CHANGE' },
    eventType: () => 'HYGIENE',
    payload: (v) => ({ hygiene_type: v.type }),
    summary: (s) => count(s.hygiene_count),
  },
  {
    key: 'ACTIVITY', label: '活動', hint: '共讀、遊戲', note: true,
    fields: [
      { kind: 'choice', key: 'type', label: '類型', columns: 2, options: ['認知共讀', '大肌肉', '感官探索', '戶外散步'].map((x) => ({ value: x, label: x })) },
      { kind: 'text', key: 'title', label: '內容', placeholder: '例：繪本《好餓的毛毛蟲》', required: true },
      { kind: 'number', key: 'duration', label: '時間', unit: '分鐘', step: 5, min: 0, max: 600, optional: true },
    ],
    defaults: { type: '認知共讀', title: '', duration: '20' },
    eventType: () => 'ACTIVITY',
    payload: (v) => ({ activity_type: v.type, title: v.title.trim(), duration_minutes: num(v.duration) || undefined }),
    summary: (s) => count(s.activity_count),
  },
  {
    key: 'GROWTH_MEASUREMENT', label: '生長', hint: '身高、體重', note: true,
    fields: [
      { kind: 'number', key: 'height', label: '身高', unit: 'cm', step: 0.5, min: 0, max: 150, decimals: 1, optional: true },
      { kind: 'number', key: 'weight', label: '體重', unit: 'kg', step: 0.1, min: 0, max: 40, decimals: 1, optional: true },
      { kind: 'number', key: 'head', label: '頭圍', unit: 'cm', step: 0.5, min: 0, max: 70, decimals: 1, optional: true },
    ],
    defaults: { height: '', weight: '', head: '' },
    eventType: () => 'GROWTH_MEASUREMENT',
    payload: (v) => ({ height_cm: num(v.height), weight_kg: num(v.weight), head_circumference_cm: num(v.head) }),
    summary: (s) => count(s.growth_count),
  },
  {
    key: 'NOTE', label: '叮嚀', hint: '給家長的話',
    fields: [
      { kind: 'choice', key: 'note_type', label: '類型', columns: 2, options: [{ value: 'TEACHER_REMARK', label: '保母叮嚀' }, { value: 'PARENT_COMMENT', label: '家長留言' }] },
      { kind: 'textarea', key: 'content', label: '內容', placeholder: '今天想讓家人知道的事', required: true },
    ],
    defaults: { note_type: 'TEACHER_REMARK', content: '' },
    eventType: () => 'NOTE',
    payload: (v) => ({ note_type: v.note_type, content: v.content.trim() }),
  },
];

/** Returns a field error message per key, or an empty object when the values can be saved. */
export function validate(cat: EntryCategory, v: Values): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const f of cat.fields) {
    const raw = (v[f.key] ?? '').trim();
    if ((f.kind === 'text' || f.kind === 'textarea') && f.required && !raw) errors[f.key] = `請填寫${f.label}`;
    if (f.kind === 'number') {
      if (!raw) { if (!f.optional) errors[f.key] = `請填寫${f.label}`; continue; }
      const n = Number(raw);
      if (!Number.isFinite(n)) errors[f.key] = `${f.label}需要是數字`;
      else if (f.min !== undefined && n < f.min) errors[f.key] = `${f.label}不能小於 ${f.min}`;
      else if (f.max !== undefined && n > f.max) errors[f.key] = `${f.label}不能大於 ${f.max}`;
    }
  }
  if (cat.key === 'GROWTH_MEASUREMENT' && !['height', 'weight', 'head'].some((k) => (v[k] ?? '').trim())) errors.height = '至少填寫一項量測值';
  return errors;
}
