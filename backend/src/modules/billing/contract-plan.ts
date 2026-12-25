import { RATE_PLAN_TEMPLATES, RatePlan, validateRatePlan } from './rate-plan';

/**
 * 契約照片 → 收費方式草稿: what the AI read off the paper contract, laid over a template. Only what
 * was read and makes sense is taken; the rest stays as the template has it and is listed, so the
 * caregiver knows which numbers she still has to check herself. Pure: the reading is done elsewhere.
 */
export interface ContractReading {
  monthly_amount: number | null;
  day_start: string | null;
  day_end: string | null;
  weekdays: number[] | null;
  unit_minutes: number | null;
  overtime_hourly: number | null;
  temp_weekday_hourly: number | null;
  temp_weekday_day_rate: number | null;
  temp_holiday_hourly: number | null;
  temp_holiday_day_rate: number | null;
  day_threshold_hours: number | null;
  day_hours: number | null;
  night_start: string | null;
  night_end: string | null;
  night_weekday_rate: number | null;
  night_holiday_rate: number | null;
  night_morning_extra_until: string | null;
  meal_mode: 'NONE' | 'MONTHLY' | 'PER_DAY' | null;
  meal_monthly: number | null;
  meal_weekday: number | null;
  meal_holiday: number | null;
  sick_refund_from_day: number | null;
  sick_refund_percent: number | null;
  sick_daily_fee: number | null;
  bonuses: Array<{ label: string; amount: number | null }> | null;
  /** Terms on the paper that have no place in the plan, in the contract's own words. */
  notes: string[] | null;
}

const NUM = { type: ['integer', 'null'] };
const TIME = { type: ['string', 'null'], description: 'HH:MM，24 小時制' };
const FIELDS: Record<keyof Omit<ContractReading, 'weekdays' | 'bonuses' | 'notes' | 'meal_mode'>, any> = {
  monthly_amount: NUM, day_start: TIME, day_end: TIME, unit_minutes: NUM, overtime_hourly: NUM,
  temp_weekday_hourly: NUM, temp_weekday_day_rate: NUM, temp_holiday_hourly: NUM, temp_holiday_day_rate: NUM,
  day_threshold_hours: { type: ['number', 'null'] }, day_hours: { type: ['number', 'null'] },
  night_start: TIME, night_end: TIME, night_weekday_rate: NUM, night_holiday_rate: NUM, night_morning_extra_until: TIME,
  meal_monthly: NUM, meal_weekday: NUM, meal_holiday: NUM,
  sick_refund_from_day: NUM, sick_refund_percent: NUM, sick_daily_fee: NUM,
};
export const READING_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: [...Object.keys(FIELDS), 'weekdays', 'meal_mode', 'bonuses', 'notes'],
  properties: {
    ...FIELDS,
    weekdays: { type: ['array', 'null'], items: { type: 'integer' } },
    meal_mode: { type: ['string', 'null'], enum: ['NONE', 'MONTHLY', 'PER_DAY', null] },
    bonuses: { type: ['array', 'null'], items: { type: 'object', additionalProperties: false, required: ['label', 'amount'], properties: { label: { type: 'string' }, amount: NUM } } },
    notes: { type: ['array', 'null'], items: { type: 'string' } },
  },
};

export const READ_PROMPT = `這些是台灣居家托育（保母）紙本契約的照片，個資已經打上馬賽克。請只讀出契約上「寫明」的收費條件，填進欄位。
規則：
- 契約上沒寫、看不清楚、或被馬賽克蓋住的，一律填 null。不要猜，也不要用常見行情補。
- 金額填新臺幣整數；時間填 24 小時制 HH:MM。
- monthly_amount：平日日托每月的托育費。沒有固定日托就填 null。
- day_start、day_end：日托的時間；weekdays：收托的星期，1 是星期一，7 是星期日。
- unit_minutes：延托、臨托的計費單位（例如「未滿半小時以半小時計」是 30）。
- overtime_hourly：平日延托每小時。
- temp_weekday_hourly、temp_holiday_hourly：平日、假日臨托每小時；temp_*_day_rate：臨托一天的價錢。
- day_threshold_hours：臨托超過幾小時算一天；day_hours：一天包幾小時。
- night_start、night_end：夜托時段；night_weekday_rate、night_holiday_rate：平日、假日每晚的價錢。
- night_morning_extra_until：隔天早上超過夜托結束時間後另計到幾點。
- meal_mode：副食費不另收是 NONE，每月固定是 MONTHLY，有來才按天算是 PER_DAY。
- sick_refund_from_day：病假第幾天起退費；sick_refund_percent：退幾成，填 0 到 100；sick_daily_fee：退費用的一天費用。
- bonuses：佳節禮金或年終，每一項的名稱和金額；金額沒寫填 null。
- notes：契約上和收費有關、但上面欄位放不下的條文，照契約原文各寫一句（例如「寶寶事假不退費」「保母一年 7 天有薪年假」）。最多 8 條。
同一個項目契約上出現互相矛盾的數字時，該欄位填 null，並把兩個數字寫進 notes。`;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const money = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 1_000_000;
const time = (v: unknown): v is string => typeof v === 'string' && HHMM.test(v);

export interface PlanDraft {
  template: 'NEW_BABY' | 'OLD_BABY';
  plan: RatePlan;
  /** What was taken from the paper, in the words the form uses. */
  read: string[];
  /** What the paper did not say: still the template's numbers, for the caregiver to check. */
  unread: string[];
  notes: string[];
}

export function draftFromReading(r: ContractReading): PlanDraft {
  const template = money(r.monthly_amount) || money(r.temp_weekday_day_rate) ? 'NEW_BABY' : 'OLD_BABY';
  const p: RatePlan = structuredClone(RATE_PLAN_TEMPLATES[template]);
  const read: string[] = [];
  const unread: string[] = [];
  /** Takes a value when it was read and is usable; otherwise notes that the template's stands. */
  const take = <T>(label: string, v: T | null | undefined, ok: (v: unknown) => boolean, set: (v: T) => void) => {
    if (v !== null && v !== undefined && ok(v)) { set(v); read.push(label); } else unread.push(label);
  };
  const hours = (v: unknown) => typeof v === 'number' && v > 0 && v <= 24;

  if (money(r.monthly_amount)) { p.monthly.amount = r.monthly_amount; read.push('月費'); }
  else { p.monthly.amount = null; if (template === 'NEW_BABY') unread.push('月費'); }
  if (p.monthly.amount !== null) {
    take('日托開始時間', r.day_start, time, (v) => { p.monthly.start = v; });
    take('日托結束時間', r.day_end, time, (v) => { p.monthly.end = v; });
    take('收托的星期', r.weekdays, (v) => Array.isArray(v) && v.length > 0 && v.every((d) => Number.isInteger(d) && d >= 1 && d <= 7), (v) => { p.monthly.weekdays = [...new Set(v)].sort(); });
    take('延托時薪', r.overtime_hourly, money, (v) => { p.overtime_hourly = v; });
  }
  take('計費單位', r.unit_minutes, (v) => [15, 30, 60].includes(v as number), (v) => { p.unit_minutes = v; });
  take('平日臨托時薪', r.temp_weekday_hourly, money, (v) => { p.temp.weekday.hourly = v; });
  take('假日臨托時薪', r.temp_holiday_hourly, money, (v) => { p.temp.holiday.hourly = v; });
  for (const [k, label, v] of [['weekday', '平日臨托一天的價錢', r.temp_weekday_day_rate], ['holiday', '假日臨托一天的價錢', r.temp_holiday_day_rate]] as const) {
    if (money(v)) { p.temp[k].day_rate = v; read.push(label); } else p.temp[k].day_rate = null;
  }
  if (p.temp.weekday.day_rate !== null || p.temp.holiday.day_rate !== null) {
    take('滿幾小時算一天', r.day_threshold_hours, hours, (v) => { p.temp.weekday.day_threshold_hours = v; p.temp.holiday.day_threshold_hours = v; });
    take('一天包幾小時', r.day_hours, hours, (v) => { p.temp.weekday.day_hours = v; p.temp.holiday.day_hours = v; });
    for (const k of ['weekday', 'holiday'] as const) p.temp[k].day_threshold_hours = Math.min(p.temp[k].day_threshold_hours, p.temp[k].day_hours);
  }
  take('夜托開始時間', r.night_start, time, (v) => { p.night.start = v; });
  take('夜托結束時間', r.night_end, time, (v) => { p.night.end = v; });
  take('平日夜托', r.night_weekday_rate, money, (v) => { p.night.weekday_rate = v; });
  take('假日夜托', r.night_holiday_rate, money, (v) => { p.night.holiday_rate = v; });
  if (time(r.night_morning_extra_until)) { p.night.morning_extra_until = r.night_morning_extra_until; read.push('夜托隔天早上另計'); } else p.night.morning_extra_until = null;

  if (r.meal_mode === 'NONE') { p.meals = { mode: 'NONE' }; read.push('副食費'); }
  else if (r.meal_mode === 'MONTHLY' && money(r.meal_monthly)) { p.meals = { mode: 'MONTHLY', amount: r.meal_monthly }; read.push('副食費'); }
  else if (r.meal_mode === 'PER_DAY' && (money(r.meal_weekday) || money(r.meal_holiday))) {
    const one = (money(r.meal_weekday) ? r.meal_weekday : r.meal_holiday) as number;
    p.meals = { mode: 'PER_DAY', weekday: money(r.meal_weekday) ? r.meal_weekday : one, holiday: money(r.meal_holiday) ? r.meal_holiday : one };
    read.push('副食費');
  } else unread.push('副食費');

  if (p.monthly.amount !== null) {
    take('病假第幾天起退', r.sick_refund_from_day, (v) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 31, (v) => { p.sick_leave.refund_from_day = v; });
    take('病假退幾成', r.sick_refund_percent, (v) => typeof v === 'number' && v >= 0 && v <= 100, (v) => { p.sick_leave.refund_ratio = v / 100; });
    if (money(r.sick_daily_fee)) { p.sick_leave.daily_fee = r.sick_daily_fee; read.push('病假退費的日費'); }
  }
  const bonuses = (r.bonuses || []).filter((b) => b && typeof b.label === 'string' && b.label.trim()).slice(0, 6)
    .map((b) => ({ label: b.label.trim().slice(0, 20), amount: money(b.amount) ? b.amount : null }));
  if (bonuses.length) { p.festival_bonuses = bonuses; read.push('佳節禮金'); } else unread.push('佳節禮金');

  // A reading that does not hold together is not offered at all.
  const problems = validateRatePlan(p);
  if (problems.length) throw new Error(`讀出來的數字不合理：${problems.join('、')}`);
  const notes = (r.notes || []).filter((n) => typeof n === 'string' && n.trim()).map((n) => n.trim().slice(0, 120)).slice(0, 8);
  return { template, plan: p, read, unread, notes };
}
