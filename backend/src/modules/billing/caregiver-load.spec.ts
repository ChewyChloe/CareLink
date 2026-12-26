import { calculateMonth, DayInput, Trace } from './month-engine';
import { RATE_PLAN_TEMPLATES, RatePlan } from './rate-plan';
import { reconcile, validateHandCheck } from './reconcile';
import { DEFAULT_SUBSIDY, subsidyView, validateSubsidy, weeklyHours } from './subsidy';
import { EMPTY_SCENARIO, estimateDays, validateScenario } from './estimate';
import { ContractReading, draftFromReading, READING_SCHEMA, toReading } from './contract-plan';

const plan = (): RatePlan => structuredClone(RATE_PLAN_TEMPLATES.NEW_BABY);
// December 2026: the 1st is a Tuesday.
const dates = Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
const weekend = new Set(dates.filter((d) => [0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay())));
const month = (stays: Record<string, Array<[number, number]>>, cash: string[] = []) => {
  const days: DayInput[] = dates.map((date) => ({ date, day_type: weekend.has(date) ? 'HOLIDAY' : 'WORKDAY', stays: (stays[date] || []).map(([start, end]) => ({ start, end })), absence: null }));
  const trace: Trace = {};
  return { bill: calculateMonth({ period: '2026-12', plan: plan(), days, cash_paid_keys: cash }, trace), trace };
};

describe('對帳', () => {
  // 12/8 延托 40 分鐘 = 2 個 30 分鐘 = 196；12/5（六）假日臨托 4 小時 = 800。
  const { bill, trace } = month({ '2026-12-08': [[480, 1120]], '2026-12-05': [[540, 780]] });

  it('一樣就說一樣', () => {
    const r = reconcile(bill, { total: bill.subtotal }, trace);
    expect(r.match).toBe(true);
    expect(r.hints).toEqual([]);
  });

  it('少算的金額剛好是一筆：說可能漏了那一筆', () => {
    const r = reconcile(bill, { total: bill.subtotal - 800 }, trace);
    expect(r.diff).toBe(-800);
    expect(r.hints.map((h) => h.line_key)).toContain('TEMP:2026-12-05');
    expect(r.hints[0].text).toContain('可能遺漏');
  });

  it('沒有進位：指出實際分鐘和契約的單位', () => {
    // 40 minutes at 196 an hour without rounding up is 131; with 30-minute units it is 196.
    const r = reconcile(bill, { total: bill.subtotal - (196 - 131) }, trace);
    const h = r.hints.find((x) => x.line_key === 'OVERTIME:2026-12-08');
    expect(h?.text).toContain('實際 40 分鐘');
    expect(h?.text).toContain('算 60 分鐘');
  });

  it('只算了整單位（30 分鐘）也認得出來', () => {
    const r = reconcile(bill, { total: bill.subtotal - 98 }, trace);
    expect(r.hints.some((x) => x.line_key === 'OVERTIME:2026-12-08' && x.text.includes('遺漏了不滿 30 分鐘'))).toBe(true);
  });

  it('假日用了平日的時薪', () => {
    // 4 小時：假日 200 是 800，平日 196 是 784。
    const r = reconcile(bill, { total: bill.subtotal - 16 }, trace);
    expect(r.hints.some((x) => x.line_key === 'TEMP:2026-12-05' && x.text.includes('時薪 196'))).toBe(true);
  });

  it('分項有填寫時，只在有差的那一項找', () => {
    const r = reconcile(bill, { total: bill.subtotal - 800, by_type: { OVERTIME: 196, TEMP: 0 } }, trace);
    expect(r.groups.find((g) => g.group === 'TEMP')?.diff).toBe(-800);
    expect(r.groups.find((g) => g.group === 'OVERTIME')?.diff).toBe(0);
    expect(r.hints.every((h) => h.line_key !== 'OVERTIME:2026-12-08')).toBe(true);
  });

  it('差額是已收現金', () => {
    const paid = month({ '2026-12-08': [[480, 1120]], '2026-12-05': [[540, 780]] }, ['OVERTIME:2026-12-08']);
    const r = reconcile(paid.bill, { total: paid.bill.subtotal - 196 }, paid.trace);
    expect(r.hints.some((h) => h.text.includes('已收的現金'))).toBe(true);
  });

  it('找不到原因就不亂猜', () => {
    expect(reconcile(bill, { total: bill.subtotal + 7 }, trace).hints).toEqual([]);
  });

  it('擋掉不是整數的輸入', () => {
    expect(validateHandCheck({ total: 1.5 })).not.toEqual([]);
    expect(validateHandCheck({ total: 100, by_type: { NOPE: 1 } })).not.toEqual([]);
    expect(validateHandCheck({ total: 100, by_type: { TEMP: 100 } })).toEqual([]);
  });
});

describe('準公共補助', () => {
  const { bill } = month({});
  const on = { ...DEFAULT_SUBSIDY, quasi_public: true };

  it('不是準公共就沒有', () => expect(subsidyView(DEFAULT_SUBSIDY, plan(), bill)).toBeNull());

  it('一般家庭第一名 13,000，不從保母的帳單扣', () => {
    const v = subsidyView(on, plan(), bill)!;
    expect(v.monthly).toBe(13000);
    expect(v.amount).toBe(13000);
    expect(v.family_bears).toBe(bill.subtotal - 13000);
    expect(bill.amount_due).toBe(bill.subtotal);
  });

  it('依身分和胎次', () => {
    expect(subsidyView({ ...on, category: 'MID_LOW', birth_order: 2 }, plan(), bill)!.monthly).toBe(16000);
    expect(subsidyView({ ...on, category: 'LOW', birth_order: 3 }, plan(), bill)!.monthly).toBe(19000);
  });

  it('核定函上的金額優先', () => expect(subsidyView({ ...on, amount: 14500 }, plan(), bill)!.monthly).toBe(14500));

  it('月費比補助低，補助以月費為準', () => {
    const p = plan(); p.monthly.amount = 12000;
    const v = subsidyView(on, p, bill)!;
    expect(v.amount).toBe(12000);
    expect(v.notes.join()).toContain('以實際月費為準');
  });

  it('每週不到 30 小時會提醒', () => {
    const p = plan(); p.monthly.weekdays = [1, 2];
    expect(weeklyHours(p)).toBe(20);
    expect(subsidyView(on, p, bill)!.notes.join()).toContain('每週 20 小時');
  });

  it('超過自己填寫的收費上限會警告保母', () => {
    expect(subsidyView({ ...on, fee_cap: 18000 }, plan(), bill)!.warnings.join()).toContain('超過');
    expect(subsidyView({ ...on, fee_cap: 19000 }, plan(), bill)!.warnings).toEqual([]);
  });

  it('沒有固定日托：不算補助，請問居托中心', () => {
    const p = structuredClone(RATE_PLAN_TEMPLATES.OLD_BABY);
    const v = subsidyView(on, p, bill)!;
    expect(v.amount).toBe(0);
  });

  it('擋掉不合理的設定', () => {
    expect(validateSubsidy({ ...on, birth_order: 4 })).not.toEqual([]);
    expect(validateSubsidy({ ...on, category: 'RICH' })).not.toEqual([]);
    expect(validateSubsidy(on)).toEqual([]);
  });
});

describe('簽約前試算', () => {
  const run = (p: RatePlan, s: Partial<typeof EMPTY_SCENARIO>) => {
    const e = estimateDays(p, dates, weekend, { ...EMPTY_SCENARIO, ...s });
    return { ...e, bill: calculateMonth({ period: '2026-12', plan: p, days: e.days }) };
  };

  it('什麼都不加：月費和有來的每天副食', () => {
    const r = run(plan(), {});
    expect(r.regular_days).toBe(23);
    expect(r.bill.lines.map((l) => l.key)).toEqual(['BASE', 'MEAL:WORKDAY']);
    expect(r.bill.subtotal).toBe(19000 + 23 * 200);
  });

  it('延托 3 次、每次 40 分鐘：三筆，各進位成一小時', () => {
    const r = run(plan(), { overtime_times: 3, overtime_minutes: 40 });
    const over = r.bill.lines.filter((l) => l.type === 'OVERTIME');
    expect(over).toHaveLength(3);
    expect(over.every((l) => l.amount === 196)).toBe(true);
  });

  it('假日臨托 2 次 8 小時：超過 6 小時算一天', () => {
    const r = run(plan(), { temp_holiday_times: 2, temp_holiday_hours: 8 });
    expect(r.bill.lines.filter((l) => l.type === 'TEMP').map((l) => l.amount)).toEqual([2000, 2000]);
  });

  it('夜托只加夜托，不會多出延托', () => {
    const r = run(plan(), { night_weekday: 2, night_holiday: 1 });
    expect(r.bill.lines.filter((l) => l.type === 'NIGHT').map((l) => l.amount).sort()).toEqual([1300, 1500, 1500]);
    expect(r.bill.lines.some((l) => l.type === 'OVERTIME')).toBe(false);
  });

  it('只來臨托的孩子：平日臨托排在平日', () => {
    const r = run(structuredClone(RATE_PLAN_TEMPLATES.OLD_BABY), { temp_weekday_times: 4, temp_weekday_hours: 3 });
    expect(r.bill.lines.filter((l) => l.label === '平日臨托')).toHaveLength(4);
  });

  it('排不下會說', () => {
    expect(run(plan(), { temp_weekday_times: 2 }).left_out[0]).toContain('平日臨托');
  });

  it('擋掉離譜的次數', () => {
    expect(validateScenario({ ...EMPTY_SCENARIO, overtime_times: 99 })).not.toEqual([]);
    expect(validateScenario(EMPTY_SCENARIO)).toEqual([]);
  });
});

describe('契約照片讀成收費方式草稿', () => {
  const blank: ContractReading = {
    monthly_amount: null, day_start: null, day_end: null, weekdays: null, unit_minutes: null, overtime_hourly: null,
    temp_weekday_hourly: null, temp_weekday_day_rate: null, temp_holiday_hourly: null, temp_holiday_day_rate: null,
    day_threshold_hours: null, day_hours: null, night_start: null, night_end: null, night_weekday_rate: null, night_holiday_rate: null,
    night_morning_extra_until: null, meal_mode: null, meal_monthly: null, meal_weekday: null, meal_holiday: null,
    sick_refund_from_day: null, sick_refund_percent: null, sick_daily_fee: null, bonuses: null, notes: null,
    overtime_by_year: null, meal_starts_later: null, meal_start_date: null, holiday_per_meal: null, leave_refund_from_day: null, leave_refund_percent: null,
  };

  it('讀到的填寫進去，沒讀到的列出來請保母自己核對', () => {
    const d = draftFromReading({
      ...blank, monthly_amount: 21000, day_start: '07:30', day_end: '17:30', weekdays: [1, 2, 3, 4, 5], unit_minutes: 30, overtime_hourly: 200,
      temp_weekday_hourly: 200, temp_weekday_day_rate: 1400, day_threshold_hours: 6, day_hours: 10,
      night_start: '19:00', night_end: '07:00', night_weekday_rate: 1600, meal_mode: 'PER_DAY', meal_weekday: 150,
      sick_refund_from_day: 4, sick_refund_percent: 50, notes: ['寶寶事假不退費'],
    });
    expect(d.template).toBe('NEW_BABY');
    expect(d.plan.monthly).toEqual({ amount: 21000, start: '07:30', end: '17:30', weekdays: [1, 2, 3, 4, 5] });
    expect(d.plan.overtime_hourly).toBe(200);
    expect(d.plan.temp.weekday.day_rate).toBe(1400);
    expect(d.plan.meals).toEqual({ mode: 'PER_DAY', weekday: 150, holiday: 150 });
    expect(d.read).toEqual(expect.arrayContaining(['月費', '延托時薪', '平日夜托', '副食費']));
    expect(d.unread).toEqual(expect.arrayContaining(['假日臨托時薪', '假日夜托', '佳節禮金']));
    expect(d.notes).toEqual(['寶寶事假不退費']);
  });

  // The shape of a real 臺北市 在宅托育服務契約範例 filled in by hand; the numbers are made up.
  const real = () => draftFromReading({
    ...blank, monthly_amount: 21000, unit_minutes: 30, overtime_hourly: 190, overtime_by_year: [{ roc_year: 116, hourly: 200 }, { roc_year: 115, hourly: 190 }],
    temp_holiday_hourly: 210, night_start: '21:00', night_end: '07:00', night_weekday_rate: 1100, night_holiday_rate: 2100,
    meal_mode: 'MONTHLY', meal_monthly: 1600, meal_starts_later: true, holiday_per_meal: 90,
    sick_refund_from_day: 4, sick_refund_percent: 50, leave_refund_from_day: 4, leave_refund_percent: 50,
    bonuses: [{ label: '年終獎金', amount: null, months_of_fee: 1 }, { label: '端午禮金', amount: 1800, months_of_fee: null }],
  });

  it('社會局範例契約的手寫條款：逐年延托、開始餵才收費副食、假日餐食、請假退費、年終一個月', () => {
    const d = real();
    expect(d.plan.overtime_hourly).toBe(190);
    expect(d.plan.overtime_changes).toEqual([{ from: '2027-01-01', hourly: 200 }]);
    expect(d.plan.meals).toEqual({ mode: 'MONTHLY', amount: 1600, from: null, holiday_per_meal: 90 });
    expect(d.plan.personal_leave).toEqual({ refund_from_day: 4, refund_ratio: 0.5 });
    expect(d.plan.sick_leave.daily_fee).toBe(700);
    expect(d.plan.festival_bonuses).toEqual([{ label: '年終獎金', amount: 21000 }, { label: '端午禮金', amount: 1800 }]);
    expect(d.unread.join()).toContain('開始餵副食品的日期');
    expect(d.unread.join()).toContain('月費除以 30 天');
    expect(d.plan.temp.holiday.day_rate).toBeNull();
  });

  it('給模型的格式沒有可為空的欄位（API 上限 16 個）', () => {
    const schema = JSON.stringify(READING_SCHEMA);
    expect(schema).not.toContain('null');
    expect(schema).not.toContain('anyOf');
  });

  it('模型列出的條款轉成讀取結果；同一項寫了兩個不同數字就不採用', () => {
    const r = toReading({
      terms: [{ field: 'monthly_amount', value: '21,000' }, { field: 'night_end', value: '7:00' }, { field: 'meal_mode', value: 'MONTHLY' }, { field: 'meal_monthly', value: '1600元' },
        { field: 'meal_starts_later', value: 'true' }, { field: 'temp_holiday_hourly', value: '200' }, { field: 'temp_holiday_hourly', value: '210' }, { field: 'unit_minutes', value: '半小時' }],
      weekdays: [], overtime_by_year: [{ roc_year: 116, hourly: 200 }], bonuses: [{ label: '年終獎金', amount: 0, months_of_fee: 1 }], notes: [],
    });
    expect(r).toMatchObject({ monthly_amount: 21000, night_end: '07:00', meal_monthly: 1600, meal_starts_later: true, meal_start_date: null, temp_holiday_hourly: null, unit_minutes: null, weekdays: null, notes: null });
    const d = draftFromReading(r);
    expect(d.plan.overtime_hourly).toBe(200);
    expect(d.plan.festival_bonuses).toEqual([{ label: '年終獎金', amount: 21000 }]);
    expect(draftFromReading(toReading({})).read).toEqual([]);
  });

  it('照這種契約算帳', () => {
    const p = real().plan;
    const calc = (period: string, over: Record<string, Partial<DayInput>>) => {
      const n = new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5)), 0)).getUTCDate();
      const days: DayInput[] = Array.from({ length: n }, (_, i) => {
        const date = `${period}-${String(i + 1).padStart(2, '0')}`;
        return { date, day_type: [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay()) ? 'HOLIDAY' as const : 'WORKDAY' as const, stays: [], absence: null, ...over[date] };
      });
      return Object.fromEntries(calculateMonth({ period, plan: p, days }).lines.map((l) => [l.key, l.amount]));
    };
    const late = { stays: [{ start: 480, end: 1110 }] }; // 延托 30 分
    expect(calc('2026-12', { '2026-12-08': late })).toEqual({ BASE: 21000, 'OVERTIME:2026-12-08': 95 });
    expect(calc('2027-01', { '2027-01-05': late })['OVERTIME:2027-01-05']).toBe(100);
    if (p.meals.mode === 'MONTHLY') p.meals.from = '2027-01-20';
    expect(calc('2026-12', {}).MEAL).toBeUndefined();
    expect(calc('2027-01', {}).MEAL).toBe(1600);
    // Saturday, 4 hours, two meals.
    expect(calc('2027-01', { '2027-01-09': { stays: [{ start: 540, end: 780 }], meals: 2 } })).toMatchObject({ 'TEMP:2027-01-09': 840, 'MEAL:HOLIDAY': 180 });
    // Mon–Fri away: the 4th and 5th day are half refunded; the weekend does not break the run.
    const away = Object.fromEntries(['2027-01-07', '2027-01-08', '2027-01-11', '2027-01-12', '2027-01-13'].map((d) => [d, { absence: 'PERSONAL' as const }]));
    expect(calc('2027-01', away).LEAVE_REFUND).toBe(-700);
    p.personal_leave = null;
    expect(calc('2027-01', away).LEAVE_REFUND).toBeUndefined();
  });

  it('沒有月費就從按時計費的範本開始', () => {
    const d = draftFromReading({ ...blank, temp_weekday_hourly: 150, temp_holiday_hourly: 220 });
    expect(d.template).toBe('OLD_BABY');
    expect(d.plan.monthly.amount).toBeNull();
    expect(d.plan.temp.holiday.hourly).toBe(220);
  });

  it('不合理的值不採用（負數、亂寫的時間、不存在的星期）', () => {
    const d = draftFromReading({ ...blank, monthly_amount: 20000, overtime_hourly: -5, day_end: '25:00', weekdays: [0, 9], unit_minutes: 20 });
    expect(d.plan.overtime_hourly).toBe(RATE_PLAN_TEMPLATES.NEW_BABY.overtime_hourly);
    expect(d.plan.monthly.end).toBe(RATE_PLAN_TEMPLATES.NEW_BABY.monthly.end);
    expect(d.plan.unit_minutes).toBe(30);
    expect(d.unread).toEqual(expect.arrayContaining(['延托時薪', '日托結束時間', '收托的星期', '計費單位']));
  });

  it('什麼都沒讀到：整份範本，全部列為要核對', () => {
    const d = draftFromReading(blank);
    expect(d.read).toEqual([]);
    expect(d.unread.length).toBeGreaterThan(5);
  });
});
