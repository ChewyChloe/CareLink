/**
 * A child's rate plan: every price, time window and threshold the monthly bill
 * uses. Nothing in the engine is hard-coded; the caregiver starts from a
 * template and edits any number to match the paper contract.
 *
 * Times are "HH:MM" in Asia/Taipei. Money is whole NT$.
 */
export interface TempCareRates {
  /** Hourly price, billed in `unit_minutes` steps (any extra minute counts as a step). */
  hourly: number;
  /** Flat price for a full day, or null when temp care is purely hourly. */
  day_rate: number | null;
  /** Hours a "day" covers; time beyond it is billed hourly on top of day_rate. */
  day_hours: number;
  /** A stay longer than this many hours is charged day_rate instead of hourly. */
  day_threshold_hours: number;
}

export interface RatePlan {
  version: 1;
  /** Shown to parents, e.g. 新寶寶 / 舊寶寶. */
  name: string;
  /** Regular day care paid monthly. null amount = the child has no monthly day care. */
  monthly: {
    amount: number | null;
    /** Scheduled hours; pickup after `end` is 延托. Early drop-off is never charged. */
    start: string;
    end: string;
    /** ISO weekdays with regular care, 1 = Monday. */
    weekdays: number[];
  };
  /** Billing step for every hourly charge. */
  unit_minutes: number;
  /** 延托: pickup after the scheduled end on a regular day. */
  overtime_hourly: number;
  /** 延托 prices that start on a later date, e.g. when the contract follows each year's 最低工資. */
  overtime_changes?: Array<{ from: string; hourly: number }>;
  /** 臨托: a stay outside regular day care. */
  temp: { weekday: TempCareRates; holiday: TempCareRates };
  /** 夜托: a stay that runs overnight, charged per night. */
  night: {
    start: string;
    end: string;
    weekday_rate: number;
    holiday_rate: number;
    /** Morning time after `end` until this is billed at the weekday temp hourly rate; null = until pickup. */
    morning_extra_until: string | null;
  };
  /** 副食費. */
  meals:
    | { mode: 'NONE' }
    | {
        mode: 'MONTHLY'; amount: number;
        /** The month 副食 begins: charged from that month on. null = not started; absent = always charged. */
        from?: string | null;
        /** 假日餐食 per meal, on top: counted from the 用餐 records of a holiday stay. */
        holiday_per_meal?: number | null;
      }
    | { mode: 'PER_DAY'; weekday: number; holiday: number };
  /** Sick leave with a hospital receipt: refund from day N. */
  sick_leave: {
    refund_from_day: number;
    refund_ratio: number;
    /** The day's fee the ratio applies to. null = not agreed yet; the bill shows 待設定. */
    daily_fee: number | null;
  };
  /** The family keeps the child home (not a refundable illness): refund from day N. Absent or null = no refund. */
  personal_leave?: { refund_from_day: number; refund_ratio: number } | null;
  /** Bonuses agreed on paper (佳節禮金). Amount null = not agreed yet. */
  festival_bonuses: Array<{ label: string; amount: number | null }>;
}

const temp = (hourly: number, day_rate: number | null, day_hours = 10, day_threshold_hours = 6): TempCareRates => ({
  hourly,
  day_rate,
  day_hours,
  day_threshold_hours,
});

/** Starting points. Every value is editable per child. */
export const RATE_PLAN_TEMPLATES: Record<'NEW_BABY' | 'OLD_BABY', RatePlan> = {
  NEW_BABY: {
    version: 1,
    name: '新寶寶',
    monthly: { amount: 19000, start: '08:00', end: '18:00', weekdays: [1, 2, 3, 4, 5] },
    unit_minutes: 30,
    overtime_hourly: 196,
    temp: { weekday: temp(196, 1300), holiday: temp(200, 2000) },
    night: { start: '19:00', end: '07:00', weekday_rate: 1500, holiday_rate: 1300, morning_extra_until: '08:00' },
    meals: { mode: 'PER_DAY', weekday: 200, holiday: 200 },
    sick_leave: { refund_from_day: 4, refund_ratio: 0.5, daily_fee: null },
    festival_bonuses: [
      { label: '春節禮金', amount: null },
      { label: '端午禮金', amount: null },
      { label: '中秋禮金', amount: null },
    ],
  },
  OLD_BABY: {
    version: 1,
    name: '舊寶寶',
    monthly: { amount: null, start: '08:00', end: '18:00', weekdays: [1, 2, 3, 4, 5] },
    unit_minutes: 30,
    overtime_hourly: 130,
    temp: { weekday: temp(130, null), holiday: temp(200, null) },
    night: { start: '21:00', end: '07:00', weekday_rate: 800, holiday_rate: 2000, morning_extra_until: null },
    meals: { mode: 'MONTHLY', amount: 1500 },
    sick_leave: { refund_from_day: 4, refund_ratio: 0.5, daily_fee: null },
    festival_bonuses: [
      { label: '春節禮金', amount: null },
      { label: '端午禮金', amount: null },
      { label: '中秋禮金', amount: null },
    ],
  },
};

/** The 延托 price in force on a date. */
export function overtimeOn(p: RatePlan, date: string): number {
  let hourly = p.overtime_hourly;
  let since = '';
  for (const c of p.overtime_changes || []) if (c.from <= date && c.from > since) { hourly = c.hourly; since = c.from; }
  return hourly;
}

const ISO_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const money = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 1_000_000;

/** Returns a list of problems (in Chinese, for the caregiver), empty when the plan can be used. */
export function validateRatePlan(p: RatePlan): string[] {
  const errors: string[] = [];
  const time = (v: string, label: string) => { if (!HHMM.test(v)) errors.push(`${label}的時間格式要是 HH:MM`); };
  const price = (v: unknown, label: string, nullable = false) => {
    if (nullable && v === null) return;
    if (!money(v)) errors.push(`${label}要是 0 到 1,000,000 的整數`);
  };
  if (!p || p.version !== 1) return ['費率方案格式不正確'];
  if (!p.name?.trim()) errors.push('請填寫方案名稱');
  price(p.monthly.amount, '月費', true);
  time(p.monthly.start, '日托開始');
  time(p.monthly.end, '日托結束');
  if (!Array.isArray(p.monthly.weekdays) || p.monthly.weekdays.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) errors.push('日托星期要是 1 到 7');
  if (![15, 30, 60].includes(p.unit_minutes)) errors.push('計費單位只能是 15、30 或 60 分鐘');
  price(p.overtime_hourly, '延托時薪');
  for (const [k, label] of [['weekday', '平日臨托'], ['holiday', '假日臨托']] as const) {
    const t = p.temp[k];
    price(t.hourly, `${label}時薪`);
    price(t.day_rate, `${label}日費`, true);
    if (!(t.day_hours > 0 && t.day_hours <= 24)) errors.push(`${label}一天的時數要在 1 到 24 之間`);
    if (!(t.day_threshold_hours >= 0 && t.day_threshold_hours <= t.day_hours)) errors.push(`${label}算一天的門檻不能超過一天的時數`);
  }
  time(p.night.start, '夜托開始');
  time(p.night.end, '夜托結束');
  if (p.night.morning_extra_until !== null) time(p.night.morning_extra_until, '夜托早上另計');
  price(p.night.weekday_rate, '平日夜托');
  price(p.night.holiday_rate, '假日夜托');
  if (p.overtime_changes !== undefined) {
    if (!Array.isArray(p.overtime_changes) || p.overtime_changes.length > 10) errors.push('延托調整最多 10 次');
    else for (const c of p.overtime_changes) {
      if (!ISO_DATE.test(c?.from)) errors.push('延托調整要填寫開始日期');
      price(c?.hourly, '調整後的延托時薪');
    }
  }
  if (p.personal_leave) {
    if (!(Number.isInteger(p.personal_leave.refund_from_day) && p.personal_leave.refund_from_day >= 1)) errors.push('事假退費起算日要是 1 以上的整數');
    if (!(p.personal_leave.refund_ratio >= 0 && p.personal_leave.refund_ratio <= 1)) errors.push('事假退費比例要在 0 到 1 之間');
  }
  if (p.meals.mode === 'MONTHLY') {
    price(p.meals.amount, '副食月費');
    if (p.meals.from != null && !ISO_DATE.test(p.meals.from)) errors.push('開始餵副食品的日期不正確');
    if (p.meals.holiday_per_meal != null) price(p.meals.holiday_per_meal, '假日餐食');
  }
  else if (p.meals.mode === 'PER_DAY') { price(p.meals.weekday, '平日副食'); price(p.meals.holiday, '假日副食'); }
  else if (p.meals.mode !== 'NONE') errors.push('副食計費方式不正確');
  if (!(Number.isInteger(p.sick_leave.refund_from_day) && p.sick_leave.refund_from_day >= 1)) errors.push('病假退費起算日要是 1 以上的整數');
  if (!(p.sick_leave.refund_ratio >= 0 && p.sick_leave.refund_ratio <= 1)) errors.push('病假退費比例要在 0 到 1 之間');
  price(p.sick_leave.daily_fee, '病假退費的日費', true);
  for (const b of p.festival_bonuses || []) {
    if (!b.label?.trim()) errors.push('禮金要有名稱');
    price(b.amount, b.label || '禮金', true);
  }
  return errors;
}
