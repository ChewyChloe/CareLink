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
  /** Prices the contract ties to a year, in ROC years. */
  overtime_by_year: Array<{ roc_year: number; hourly: number }> | null;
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
  /** YYYY-MM-DD; only when the contract says 副食 is charged once it begins. */
  meal_starts_later: boolean | null;
  meal_start_date: string | null;
  holiday_per_meal: number | null;
  meal_weekday: number | null;
  meal_holiday: number | null;
  sick_refund_from_day: number | null;
  sick_refund_percent: number | null;
  sick_daily_fee: number | null;
  leave_refund_from_day: number | null;
  leave_refund_percent: number | null;
  bonuses: Array<{ label: string; amount: number | null; months_of_fee: number | null }> | null;
  /** Terms on the paper that have no place in the plan, in the contract's own words. */
  notes: string[] | null;
}

const NUMBERS = [
  'monthly_amount', 'unit_minutes', 'overtime_hourly', 'temp_weekday_hourly', 'temp_weekday_day_rate', 'temp_holiday_hourly', 'temp_holiday_day_rate',
  'day_threshold_hours', 'day_hours', 'night_weekday_rate', 'night_holiday_rate', 'meal_monthly', 'meal_weekday', 'meal_holiday', 'holiday_per_meal',
  'sick_refund_from_day', 'sick_refund_percent', 'sick_daily_fee', 'leave_refund_from_day', 'leave_refund_percent',
] as const;
const TIMES = ['day_start', 'day_end', 'night_start', 'night_end', 'night_morning_extra_until'] as const;
const WORDS = ['meal_mode', 'meal_start_date', 'meal_starts_later'] as const;
const list = (properties: Record<string, any>) => ({ type: 'array', items: { type: 'object', additionalProperties: false, required: Object.keys(properties), properties } });

/**
 * What the model answers with: a list of the terms it found, not a form with a blank for each. The
 * API allows at most 16 nullable parameters in a schema, and a contract has more terms than that.
 */
export const READING_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['terms', 'weekdays', 'overtime_by_year', 'bonuses', 'notes'],
  properties: {
    terms: list({ field: { type: 'string', enum: [...NUMBERS, ...TIMES, ...WORDS] }, value: { type: 'string' } }),
    weekdays: { type: 'array', items: { type: 'integer' } },
    overtime_by_year: list({ roc_year: { type: 'integer' }, hourly: { type: 'integer' } }),
    bonuses: list({ label: { type: 'string' }, amount: { type: 'integer' }, months_of_fee: { type: 'number' } }),
    notes: { type: 'array', items: { type: 'string' } },
  },
};

/** The model's list as a reading with a value or null for every term. A term given twice with different values is left out. */
export function toReading(a: any): ContractReading {
  const seen = new Map<string, string | null>();
  for (const t of Array.isArray(a?.terms) ? a.terms : []) {
    if (typeof t?.field !== 'string' || typeof t.value !== 'string' || !t.value.trim()) continue;
    const v = t.value.trim();
    seen.set(t.field, seen.has(t.field) && seen.get(t.field) !== v ? null : v);
  }
  const out: Record<string, any> = {};
  for (const k of NUMBERS) { const v = seen.get(k)?.replace(/[,，元\s]/g, ''); out[k] = v && /^\d+(\.\d+)?$/.test(v) ? Number(v) : null; }
  for (const k of TIMES) { const v = seen.get(k); out[k] = v ? v.padStart(5, '0') : null; }
  const mode = seen.get('meal_mode');
  out.meal_mode = mode === 'NONE' || mode === 'MONTHLY' || mode === 'PER_DAY' ? mode : null;
  out.meal_start_date = seen.get('meal_start_date') || null;
  out.meal_starts_later = seen.get('meal_starts_later') === 'true' || out.meal_start_date !== null || null;
  const arr = (v: unknown) => (Array.isArray(v) && v.length ? v : null);
  out.weekdays = arr(a?.weekdays);
  out.overtime_by_year = arr(a?.overtime_by_year);
  out.notes = arr(a?.notes);
  out.bonuses = arr(a?.bonuses)?.map((b: any) => ({ label: b?.label, amount: b?.amount > 0 ? b.amount : null, months_of_fee: b?.months_of_fee > 0 ? b.months_of_fee : null })) || null;
  return out as ContractReading;
}

export const READ_PROMPT = `這些是台灣居家托育（保母）紙本契約的照片，個資已經打上馬賽克。請只讀出契約上「寫明」的收費條件。每讀到一項，就在 terms 加一筆 field 和 value（value 一律寫成文字，例如 "196"、"08:00"）。
這種契約大多是社會局的「在宅托育服務契約範例」：左欄是契約內容，右欄是說明。看的時候注意：
- 只讀左欄填寫的內容和手寫字。右欄「說明」是範例附的解釋，不是雙方約定，不要從右欄取數字。
- 選項前面有打勾的才算數；沒打勾的選項當作沒寫。勾可能很淡、很斜，或畫出格子外。
- 手寫字蓋過、貼過或寫在印刷字上時，以手寫的為準。最後一頁「其他約定」附近的手寫條款也要讀，可能寫到格子外面，順序也可能是亂的。
- 疊在後面、只露出一角的其他紙張不要讀。個人資料同意書、兒童資料卡、補助申請表、健康狀況表這類表單不是契約，略過。
- 年份是民國年，民國 116 年是西元 2027 年。
規則：
- 契約上沒寫、看不清楚、被馬賽克或塗改蓋住的，就不要列。不要猜，也不要用常見行情補。weekdays、overtime_by_year、bonuses、notes 沒有就給空陣列。
- 金額填新臺幣整數；時間填 24 小時制 HH:MM。
- monthly_amount：平日日托每月的托育費。沒有固定日托就不列。
- day_start、day_end：日托的時間；weekdays：收托的星期，1 是星期一，7 是星期日。
- unit_minutes：延托、臨托的計費單位（例如「未滿半小時以半小時計」是 30）。
- overtime_hourly：平日延托每小時。契約把金額綁在年度時（例如「民國 115 年每小時最低工資 196 元」），每一年各寫進 overtime_by_year，overtime_hourly 填最早那一年的。
- 「每小時 196 元，半小時 98 元」表示 unit_minutes 是 30。
- temp_weekday_hourly、temp_holiday_hourly：平日、假日臨托每小時；temp_*_day_rate：臨托一天的價錢。
- day_threshold_hours：臨托超過幾小時算一天；day_hours：一天包幾小時。
- night_start、night_end：夜托時段；night_weekday_rate、night_holiday_rate：平日、假日每晚的價錢。
- night_morning_extra_until：隔天早上超過夜托結束時間後另計到幾點。
- meal_mode：副食費不另收是 NONE，每月固定是 MONTHLY，有來才按天算是 PER_DAY。
- meal_starts_later：契約寫「開始餵副食品才收」時列 true；meal_start_date 是開始的日期，寫成西元 YYYY-MM-DD，日期空白就不列。
- holiday_per_meal：假日餐食每餐多少錢（例如「假日餐食 100／餐」）。
- leave_refund_from_day、leave_refund_percent：家長自己要求暫停托育（不是生病）的退費。「達 3 日以上，超過部分須支付半薪」是第 4 天起退 50。
- 「暫停托育服務第 4 日起，退還停托日數 2 分之 1」這種傳染病的退費，是 sick_refund_from_day 4、sick_refund_percent 50。
- sick_refund_from_day：病假第幾天起退費；sick_refund_percent：退幾成，填 0 到 100；sick_daily_fee：退費用的一天費用。
- bonuses：有勾「獎金」的年終、端午、中秋等，每一項的名稱和金額，沒寫的數字填 0；寫「幾個月托育費」的填 months_of_fee，amount 填 0；勾「禮品」的不要列。
- notes：契約上和收費有關、但上面欄位放不下的條文，照契約原文各寫一句（例如「寶寶事假不退費」「保母一年 7 天有薪年假」）。最多 8 條，先寫會影響金額的（例如停托前多久要告知、沒告知要賠多少）。
同一個項目契約上出現互相矛盾的數字時，那一項不要列，並把兩個數字寫進 notes。`;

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
    const byYear = (r.overtime_by_year || []).filter((y) => y && Number.isInteger(y.roc_year) && y.roc_year >= 100 && y.roc_year <= 200 && money(y.hourly)).sort((a, b) => a.roc_year - b.roc_year);
    take('延托時薪', byYear[0]?.hourly ?? r.overtime_hourly, money, (v) => { p.overtime_hourly = v; });
    if (byYear.length > 1) {
      p.overtime_changes = byYear.slice(1).map((y) => ({ from: `${y.roc_year + 1911}-01-01`, hourly: y.hourly }));
      read.push('延托逐年調整');
    }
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
  else if (r.meal_mode === 'MONTHLY' && money(r.meal_monthly)) {
    p.meals = { mode: 'MONTHLY', amount: r.meal_monthly };
    read.push('副食費');
    if (r.meal_starts_later) {
      p.meals.from = typeof r.meal_start_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.meal_start_date) ? r.meal_start_date : null;
      if (p.meals.from) read.push('開始餵副食品的日期'); else unread.push('開始餵副食品的日期（填寫後才會開始收費）');
    }
    if (money(r.holiday_per_meal)) { p.meals.holiday_per_meal = r.holiday_per_meal; read.push('假日餐食'); }
  }
  else if (r.meal_mode === 'PER_DAY' && (money(r.meal_weekday) || money(r.meal_holiday))) {
    const one = (money(r.meal_weekday) ? r.meal_weekday : r.meal_holiday) as number;
    p.meals = { mode: 'PER_DAY', weekday: money(r.meal_weekday) ? r.meal_weekday : one, holiday: money(r.meal_holiday) ? r.meal_holiday : one };
    read.push('副食費');
  } else unread.push('副食費');

  if (p.monthly.amount !== null) {
    take('病假第幾天起退費', r.sick_refund_from_day, (v) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 31, (v) => { p.sick_leave.refund_from_day = v; });
    take('病假退費比例', r.sick_refund_percent, (v) => typeof v === 'number' && v >= 0 && v <= 100, (v) => { p.sick_leave.refund_ratio = v / 100; });
    if (money(r.sick_daily_fee)) { p.sick_leave.daily_fee = r.sick_daily_fee; read.push('病假退費的日費'); }
    if (Number.isInteger(r.leave_refund_from_day) && r.leave_refund_from_day! >= 1 && r.leave_refund_from_day! <= 31 && typeof r.leave_refund_percent === 'number' && r.leave_refund_percent >= 0 && r.leave_refund_percent <= 100) {
      p.personal_leave = { refund_from_day: r.leave_refund_from_day!, refund_ratio: r.leave_refund_percent / 100 };
      read.push('家長請假退費');
    }
    // The contract gives no price for a day: 臺北市 counts a month as 30 days. Said, so she can change it.
    if (p.sick_leave.daily_fee === null && (r.sick_refund_percent !== null || p.personal_leave)) {
      p.sick_leave.daily_fee = Math.round(p.monthly.amount / 30);
      unread.push('退費的日費（先用月費除以 30 天）');
    }
  }
  const bonuses = (r.bonuses || []).filter((b) => b && typeof b.label === 'string' && b.label.trim()).slice(0, 6)
    .map((b) => ({ label: b.label.trim().slice(0, 20), amount: money(b.amount) ? b.amount : typeof b.months_of_fee === 'number' && b.months_of_fee > 0 && b.months_of_fee <= 3 && p.monthly.amount !== null ? Math.round(b.months_of_fee * p.monthly.amount) : null }));
  if (bonuses.length) { p.festival_bonuses = bonuses; read.push('佳節禮金'); } else unread.push('佳節禮金');

  // A reading that does not hold together is not offered at all.
  const problems = validateRatePlan(p);
  if (problems.length) throw new Error(`讀取到的數字不合理：${problems.join('、')}`);
  const notes = (r.notes || []).filter((n) => typeof n === 'string' && n.trim()).map((n) => n.trim().slice(0, 120)).slice(0, 8);
  return { template, plan: p, read, unread, notes };
}
