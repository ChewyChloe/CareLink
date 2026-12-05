import { calculateMonth, DayInput, hourlyCharge, tempCharge, toMinutes } from './month-engine';
import { RATE_PLAN_TEMPLATES, RatePlan, validateRatePlan } from './rate-plan';

const NEW = RATE_PLAN_TEMPLATES.NEW_BABY;
const OLD = RATE_PLAN_TEMPLATES.OLD_BABY;
const t = toMinutes;
const plan = (base: RatePlan, patch: Partial<RatePlan> = {}): RatePlan => ({ ...structuredClone(base), ...patch });
const day = (date: string, stays: Array<[string, string]> = [], extra: Partial<DayInput> = {}): DayInput => ({
  date,
  day_type: 'WORKDAY',
  stays: stays.map(([s, e]) => {
    const start = t(s);
    let end = t(e);
    if (end <= start) end += 1440; // picked up next morning
    return { start, end };
  }),
  ...extra,
});
const bill = (p: RatePlan, days: DayInput[], more = {}) => calculateMonth({ period: '2026-12', plan: p, days, ...more });

describe('rate plan templates', () => {
  it('both templates are valid', () => {
    expect(validateRatePlan(NEW)).toEqual([]);
    expect(validateRatePlan(OLD)).toEqual([]);
  });
  it('reports bad numbers in Chinese', () => {
    const p = plan(NEW, { unit_minutes: 7, overtime_hourly: -1 });
    p.night.start = '25:00';
    const errors = validateRatePlan(p);
    expect(errors).toEqual(expect.arrayContaining(['計費單位只能是 15、30 或 60 分鐘', '延托時薪要是 0 到 1,000,000 的整數', '夜托開始的時間格式要是 HH:MM']));
  });
});

describe('hourly steps', () => {
  it('rounds any started 30-minute step up', () => {
    expect(hourlyCharge(1, 196, 30)).toBe(98);
    expect(hourlyCharge(30, 196, 30)).toBe(98);
    expect(hourlyCharge(31, 196, 30)).toBe(196);
    expect(hourlyCharge(0, 196, 30)).toBe(0);
  });
});

describe('延托 (new baby, regular weekday)', () => {
  // 2026-12-01 is a Tuesday
  it('charges only time after 18:00, 196/hr in 30-min steps', () => {
    const b = bill(NEW, [day('2026-12-01', [['08:00', '18:40']])]);
    const ot = b.lines.find((l) => l.type === 'OVERTIME')!;
    expect(ot.amount).toBe(196); // 40 min -> 2 steps
    expect(ot.detail).toContain('40 分');
  });
  it('does not charge early drop-off', () => {
    const b = bill(NEW, [day('2026-12-01', [['06:30', '18:00']])]);
    expect(b.lines.some((l) => l.type === 'OVERTIME' || l.type === 'TEMP')).toBe(false);
  });
  it('includes monthly fee and per-day meals', () => {
    const b = bill(NEW, [day('2026-12-01', [['08:00', '17:00']]), day('2026-12-02', [['08:00', '17:00']]), day('2026-12-03')]);
    expect(b.lines.find((l) => l.key === 'BASE')!.amount).toBe(19000);
    expect(b.lines.find((l) => l.key === 'MEAL:WORKDAY')!.amount).toBe(400);
    expect(b.subtotal).toBe(19400);
  });
});

describe('臨托 with day rate (new baby)', () => {
  const r = NEW.temp.weekday;
  it('under 6 hours is hourly', () => {
    expect(tempCharge(t('13:00') - t('09:00'), r, 30).amount).toBe(784);
  });
  it('hourly is capped at the day price', () => {
    // 6h exactly: 6*196 = 1176 < 1300, so hourly
    expect(tempCharge(360, r, 30).amount).toBe(1176);
    const capped = tempCharge(360, { ...r, hourly: 250 }, 30);
    expect(capped.amount).toBe(1300);
  });
  it('over 6 hours is a full day', () => {
    expect(tempCharge(361, r, 30).amount).toBe(1300);
    expect(tempCharge(600, r, 30).amount).toBe(1300);
  });
  it('beyond 10 hours adds hourly on top', () => {
    expect(tempCharge(630, r, 30).amount).toBe(1300 + 98);
  });
  it('holiday is 2000 per day', () => {
    const b = bill(NEW, [day('2026-12-05', [['08:00', '18:00']], { day_type: 'HOLIDAY' })]);
    expect(b.lines.find((l) => l.type === 'TEMP')!.amount).toBe(2000);
    expect(b.lines.find((l) => l.key === 'MEAL:HOLIDAY')!.amount).toBe(200);
  });
  it('a national holiday on a weekday is temp care, not 延托', () => {
    const b = bill(NEW, [day('2026-12-25', [['08:00', '12:00']], { day_type: 'HOLIDAY' })]);
    expect(b.lines.find((l) => l.type === 'TEMP')!.amount).toBe(800);
    expect(b.lines.some((l) => l.type === 'OVERTIME')).toBe(false);
  });
});

describe('夜托', () => {
  it('new baby: 1500 per night, 07:00-08:00 billed separately', () => {
    const b = bill(NEW, [day('2026-12-01', [['08:00', '08:00']])]);
    const night = b.lines.find((l) => l.type === 'NIGHT')!;
    expect(night.amount).toBe(1500);
    const morning = b.lines.find((l) => l.key.startsWith('MORNING'))!;
    expect(morning.amount).toBe(196);
    // daytime part 08:00-19:00 on a regular day: 延托 18:00-19:00
    expect(b.lines.find((l) => l.type === 'OVERTIME')!.amount).toBe(196);
  });
  it('new baby: pickup at 07:00 has no morning extra', () => {
    const b = bill(NEW, [day('2026-12-01', [['19:00', '07:00']])]);
    expect(b.lines.filter((l) => l.date === '2026-12-01').map((l) => l.type)).toEqual(['NIGHT']);
  });
  it('old baby: weekday 800, holiday 2000', () => {
    const b = bill(OLD, [day('2026-12-01', [['21:00', '07:00']]), day('2026-12-05', [['21:00', '07:00']], { day_type: 'HOLIDAY' })]);
    expect(b.lines.filter((l) => l.type === 'NIGHT').map((l) => l.amount)).toEqual([800, 2000]);
  });
});

describe('old baby', () => {
  it('no monthly fee, hourly temp care with no day cap, fixed 1500 meals', () => {
    const b = bill(OLD, [day('2026-12-01', [['08:00', '18:00']])]);
    expect(b.lines.some((l) => l.key === 'BASE')).toBe(false);
    expect(b.lines.find((l) => l.type === 'TEMP')!.amount).toBe(1300); // 10h * 130
    expect(b.lines.find((l) => l.key === 'MEAL')!.amount).toBe(1500);
  });
});

describe('病假退費', () => {
  const sickWeek = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map((d) => day(d, [], { absence: 'SICK' }));
  it('refunds from day 4 and blocks while the daily fee is not set', () => {
    const b = bill(NEW, sickWeek);
    const refund = b.lines.find((l) => l.type === 'SICK_REFUND')!;
    expect(refund.amount).toBeNull();
    expect(refund.date).toBe('2026-12-04');
    expect(b.missing).toContain('病假退費的日費');
  });
  it('refunds half the daily fee once set', () => {
    const p = plan(NEW);
    p.sick_leave.daily_fee = 900;
    const b = bill(p, sickWeek);
    expect(b.lines.find((l) => l.type === 'SICK_REFUND')!.amount).toBe(-450);
    expect(b.missing).toEqual([]);
  });
  it('weekends do not break the streak; a school day does', () => {
    const p = plan(NEW);
    p.sick_leave.daily_fee = 900;
    // Thu, Fri sick, weekend, Mon sick -> day 3 only; Tue sick -> day 4
    const days = [
      day('2026-12-03', [], { absence: 'SICK' }), day('2026-12-04', [], { absence: 'SICK' }),
      day('2026-12-05'), day('2026-12-06'),
      day('2026-12-07', [], { absence: 'SICK' }), day('2026-12-08', [], { absence: 'SICK' }),
    ];
    expect(bill(p, days).lines.find((l) => l.type === 'SICK_REFUND')!.amount).toBe(-450);
    const broken = [day('2026-12-01', [], { absence: 'SICK' }), day('2026-12-02', [['08:00', '17:00']]), ...sickWeek.slice(2)];
    expect(bill(p, broken).lines.some((l) => l.type === 'SICK_REFUND')).toBe(false);
  });
  it('personal leave never refunds', () => {
    const b = bill(NEW, sickWeek.map((d) => ({ ...d, absence: 'PERSONAL' as const })));
    expect(b.lines.some((l) => l.type === 'SICK_REFUND')).toBe(false);
  });
});

describe('cash and extras', () => {
  it('cash paid on the day is shown but not due again', () => {
    const b = bill(OLD, [day('2026-12-01', [['09:00', '11:00']])], { cash_paid_keys: ['TEMP:2026-12-01'] });
    expect(b.subtotal).toBe(260 + 1500);
    expect(b.cash_paid_total).toBe(260);
    expect(b.amount_due).toBe(1500);
  });
  it('a festival bonus without an amount blocks publishing', () => {
    const b = bill(OLD, [], { extras: [{ key: 'xmas', label: '春節禮金', amount: null }] });
    expect(b.missing).toEqual(['春節禮金']);
    const ok = bill(OLD, [], { extras: [{ key: 'xmas', label: '春節禮金', amount: 2000 }] });
    expect(ok.amount_due).toBe(3500);
  });
});
