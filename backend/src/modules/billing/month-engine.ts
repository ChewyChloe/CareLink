import { overtimeOn, RatePlan, TempCareRates } from './rate-plan';

/**
 * Deterministic monthly bill. Pure: no clock, no database, no AI.
 * Input is what happened each day; output is every charge with how it was worked out.
 */

export type DayType = 'WORKDAY' | 'HOLIDAY';

export interface Stay {
  /** Minutes from local midnight of the day the stay started. end > 1440 means picked up the next day. */
  start: number;
  end: number;
}

export interface DayInput {
  date: string; // YYYY-MM-DD
  day_type: DayType;
  stays: Stay[];
  /** A scheduled day the child stayed home. Only SICK (with receipt) can be refunded. */
  absence?: 'SICK' | 'PERSONAL' | null;
  /** Meals recorded that day; only used where the plan charges 假日餐食 per meal. */
  meals?: number;
}

export interface MonthInput {
  period: string; // YYYY-MM
  plan: RatePlan;
  /** Every date of the month, in order. Days without stays still matter (sick leave, holidays). */
  days: DayInput[];
  /** Consecutive sick scheduled days carried over from the previous month. */
  sick_streak_before?: number;
  /** The same for days the family kept the child home. */
  personal_streak_before?: number;
  /** One-off items for this month, e.g. a festival bonus the caregiver added. amount null = not agreed yet. */
  extras?: Array<{ key: string; label: string; amount: number | null }>;
  /** Line keys the caregiver marked as paid in cash on the day. */
  cash_paid_keys?: string[];
}

export type LineType = 'BASE' | 'OVERTIME' | 'TEMP' | 'NIGHT' | 'MEAL' | 'SICK_REFUND' | 'LEAVE_REFUND' | 'EXTRA';

export interface BillLine {
  key: string;
  type: LineType;
  label: string;
  date: string | null;
  /** How it was worked out, in plain Chinese, e.g. "8 小時，超過 6 小時算一天". */
  detail: string;
  /** null = cannot be computed until a number in the plan is filled in. */
  amount: number | null;
  /** Charges collected in cash on the day are shown but not due again. */
  cash_paid: boolean;
}

export interface MonthBill {
  period: string;
  plan_name: string;
  lines: BillLine[];
  subtotal: number;
  cash_paid_total: number;
  amount_due: number;
  /** Values the caregiver must fill in before the bill can be published. */
  missing: string[];
}

export const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
const fmtHours = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? (h ? `${h} 小時 ${m} 分` : `${m} 分`) : `${h} 小時`;
};
const isoWeekday = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return w === 0 ? 7 : w;
};
const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

/** Whole billing steps: any started step counts (31 min at 30-min steps = 2 steps). */
export function billedUnits(minutes: number, unitMinutes: number) {
  return minutes <= 0 ? 0 : Math.ceil(minutes / unitMinutes);
}
/** Price of `minutes` at an hourly rate, in steps. Rounded to whole NT$ at the end only. */
export function hourlyCharge(minutes: number, hourly: number, unitMinutes: number) {
  return Math.round((billedUnits(minutes, unitMinutes) * unitMinutes * hourly) / 60);
}

/** 臨托 for one stay: hourly, or the day rate once the stay passes the threshold, plus hourly beyond a full day. */
export function tempCharge(minutes: number, r: TempCareRates, unitMinutes: number): { amount: number; detail: string } {
  const hourly = hourlyCharge(minutes, r.hourly, unitMinutes);
  const span = fmtHours(minutes);
  if (r.day_rate === null) return { amount: hourly, detail: `${span}，每小時 ${r.hourly}` };
  if (minutes > r.day_threshold_hours * 60) {
    const beyond = Math.max(0, minutes - r.day_hours * 60);
    const extra = hourlyCharge(beyond, r.hourly, unitMinutes);
    return {
      amount: r.day_rate + extra,
      detail: `${span}，超過 ${r.day_threshold_hours} 小時算一天 ${r.day_rate}` + (extra ? `，超過 ${r.day_hours} 小時的部分另計 ${extra}` : ''),
    };
  }
  if (hourly >= r.day_rate) return { amount: r.day_rate, detail: `${span}，按時計超過一天的價錢，以一天 ${r.day_rate} 計` };
  return { amount: hourly, detail: `${span}，每小時 ${r.hourly}` };
}

/** How an hourly line was reached, kept beside the bill (not in it) for comparing with sums done by hand. */
export interface LineBasis { minutes: number; hourly: number; unit: number; other_hourly?: number }
export type Trace = Record<string, LineBasis>;

export function calculateMonth(input: MonthInput, trace?: Trace): MonthBill {
  const { plan } = input;
  const unit = plan.unit_minutes;
  const lines: BillLine[] = [];
  const missing = new Set<string>();
  const nightStart = toMinutes(plan.night.start);
  const nightEnd = toMinutes(plan.night.end) + 1440; // next morning
  const morningUntil = plan.night.morning_extra_until ? toMinutes(plan.night.morning_extra_until) + 1440 : null;
  const schedEnd = toMinutes(plan.monthly.end);
  const enrolled = plan.monthly.amount !== null;

  if (enrolled) {
    lines.push({ key: 'BASE', type: 'BASE', label: '日托月費', date: null, detail: `${plan.monthly.start} 到 ${plan.monthly.end}`, amount: plan.monthly.amount, cash_paid: false });
  }

  let mealDays = { WORKDAY: 0, HOLIDAY: 0 };
  let sickStreak = input.sick_streak_before || 0;
  let sickRefundDays = 0;
  let sickFirstRefund: string | null = null;
  const leave = plan.personal_leave || null;
  let leaveStreak = input.personal_streak_before || 0;
  let leaveRefundDays = 0;
  let leaveFirstRefund: string | null = null;
  let holidayMeals = 0;

  for (const day of input.days) {
    const holiday = day.day_type === 'HOLIDAY';
    const regular = enrolled && !holiday && plan.monthly.weekdays.includes(isoWeekday(day.date));

    if (regular) {
      if (day.absence === 'SICK') {
        sickStreak += 1;
        if (sickStreak >= plan.sick_leave.refund_from_day) { sickRefundDays += 1; sickFirstRefund ??= day.date; }
      } else {
        sickStreak = 0;
      }
      if (day.absence === 'PERSONAL') {
        leaveStreak += 1;
        if (leave && leaveStreak >= leave.refund_from_day) { leaveRefundDays += 1; leaveFirstRefund ??= day.date; }
      } else {
        leaveStreak = 0;
      }
    }

    let attendedDaytime = false;
    day.stays.forEach((stay, i) => {
      const suffix = day.stays.length > 1 ? `-${i + 1}` : '';
      const overnight = stay.end > 1440;
      // Daytime part: until the night starts if the child stays overnight.
      const dayEnd = overnight ? Math.min(stay.end, nightStart) : stay.end;
      const dayMinutes = Math.max(0, dayEnd - stay.start);
      if (dayMinutes > 0) attendedDaytime = true;

      if (regular) {
        const over = Math.max(0, dayEnd - Math.max(schedEnd, stay.start));
        if (over > 0) {
          const hourly = overtimeOn(plan, day.date);
          const amount = hourlyCharge(over, hourly, unit);
          lines.push({
            key: `OVERTIME:${day.date}${suffix}`, type: 'OVERTIME', label: '延托', date: day.date,
            detail: `${md(day.date)} 晚接 ${fmtHours(over)}，算 ${billedUnits(over, unit)} 個 ${unit} 分鐘，每小時 ${hourly}`,
            amount, cash_paid: false,
          });
          if (trace) trace[`OVERTIME:${day.date}${suffix}`] = { minutes: over, hourly, unit };
        }
      } else if (dayMinutes > 0) {
        const t = tempCharge(dayMinutes, holiday ? plan.temp.holiday : plan.temp.weekday, unit);
        lines.push({
          key: `TEMP:${day.date}${suffix}`, type: 'TEMP', label: holiday ? '假日臨托' : '平日臨托', date: day.date,
          detail: `${md(day.date)}，${t.detail}`, amount: t.amount, cash_paid: false,
        });
        const r = holiday ? plan.temp.holiday : plan.temp.weekday;
        // Only a stay charged by the hour can differ by rounding or by the other day's rate.
        if (trace && t.amount === hourlyCharge(dayMinutes, r.hourly, unit)) trace[`TEMP:${day.date}${suffix}`] = { minutes: dayMinutes, hourly: r.hourly, unit, other_hourly: (holiday ? plan.temp.weekday : plan.temp.holiday).hourly };
      }

      if (overnight) {
        const rate = holiday ? plan.night.holiday_rate : plan.night.weekday_rate;
        lines.push({
          key: `NIGHT:${day.date}${suffix}`, type: 'NIGHT', label: holiday ? '假日夜托' : '平日夜托', date: day.date,
          detail: `${md(day.date)} ${plan.night.start} 到隔天 ${plan.night.end}`, amount: rate, cash_paid: false,
        });
        const morning = Math.max(0, (morningUntil === null ? stay.end : Math.min(stay.end, morningUntil)) - nightEnd);
        if (morning > 0) {
          const amount = hourlyCharge(morning, plan.temp.weekday.hourly, unit);
          lines.push({
            key: `MORNING:${day.date}${suffix}`, type: 'TEMP', label: '夜托後早上', date: day.date,
            detail: `隔天 ${plan.night.end} 後 ${fmtHours(morning)}，每小時 ${plan.temp.weekday.hourly}`, amount, cash_paid: false,
          });
          if (trace) trace[`MORNING:${day.date}${suffix}`] = { minutes: morning, hourly: plan.temp.weekday.hourly, unit };
        }
      }
    });
    if (attendedDaytime) mealDays[day.day_type] += 1;
    if (holiday && day.stays.length) holidayMeals += day.meals || 0;
  }

  if (plan.meals.mode === 'MONTHLY') {
    const { from, amount, holiday_per_meal: perMeal } = plan.meals;
    // Charged whole from the month it begins, whatever day that is.
    if (from === undefined || (from !== null && from.slice(0, 7) <= input.period)) {
      lines.push({ key: 'MEAL', type: 'MEAL', label: '副食費', date: null, detail: from?.slice(0, 7) === input.period ? `${md(from)} 開始餵副食品，當月起收費` : '每月固定', amount, cash_paid: false });
    }
    if (perMeal && holidayMeals) lines.push({ key: 'MEAL:HOLIDAY', type: 'MEAL', label: '假日餐食', date: null, detail: `假日 ${holidayMeals} 餐，每餐 ${perMeal}`, amount: holidayMeals * perMeal, cash_paid: false });
  } else if (plan.meals.mode === 'PER_DAY') {
    const { weekday, holiday } = plan.meals;
    if (mealDays.WORKDAY) lines.push({ key: 'MEAL:WORKDAY', type: 'MEAL', label: '副食費', date: null, detail: `平日 ${mealDays.WORKDAY} 天，每天 ${weekday}`, amount: mealDays.WORKDAY * weekday, cash_paid: false });
    if (mealDays.HOLIDAY) lines.push({ key: 'MEAL:HOLIDAY', type: 'MEAL', label: '伙食費', date: null, detail: `假日 ${mealDays.HOLIDAY} 天，每天 ${holiday}`, amount: mealDays.HOLIDAY * holiday, cash_paid: false });
  }

  if (sickRefundDays > 0) {
    const fee = plan.sick_leave.daily_fee;
    const pct = Math.round(plan.sick_leave.refund_ratio * 100);
    if (fee === null) missing.add('病假退費的日費');
    lines.push({
      key: 'SICK_REFUND', type: 'SICK_REFUND', label: '病假退費', date: sickFirstRefund,
      detail: `連續病假第 ${plan.sick_leave.refund_from_day} 天起 ${sickRefundDays} 天，退日費的 ${pct}%`,
      amount: fee === null ? null : -Math.round(sickRefundDays * fee * plan.sick_leave.refund_ratio),
      cash_paid: false,
    });
  }

  if (leave && leaveRefundDays > 0) {
    const fee = plan.sick_leave.daily_fee;
    if (fee === null) missing.add('請假退費的日費');
    lines.push({
      key: 'LEAVE_REFUND', type: 'LEAVE_REFUND', label: '請假退費', date: leaveFirstRefund,
      detail: `連續請假第 ${leave.refund_from_day} 天起 ${leaveRefundDays} 天，退日費的 ${Math.round(leave.refund_ratio * 100)}%`,
      amount: fee === null ? null : -Math.round(leaveRefundDays * fee * leave.refund_ratio),
      cash_paid: false,
    });
  }

  for (const x of input.extras || []) {
    if (x.amount === null) missing.add(x.label);
    lines.push({ key: `EXTRA:${x.key}`, type: 'EXTRA', label: x.label, date: null, detail: '', amount: x.amount, cash_paid: false });
  }

  const cash = new Set(input.cash_paid_keys || []);
  for (const l of lines) l.cash_paid = cash.has(l.key) && (l.amount ?? 0) > 0;

  const subtotal = lines.reduce((s, l) => s + (l.amount ?? 0), 0);
  const cashPaid = lines.reduce((s, l) => s + (l.cash_paid ? l.amount ?? 0 : 0), 0);
  return {
    period: input.period,
    plan_name: plan.name,
    lines,
    subtotal,
    cash_paid_total: cashPaid,
    amount_due: subtotal - cashPaid,
    missing: [...missing],
  };
}
