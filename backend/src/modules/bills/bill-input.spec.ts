import { RATE_PLAN_TEMPLATES } from '../billing/rate-plan';
import { buildDays, monthDates, pairStays, Point, sickStreakBefore } from './bill-input';

const at = (s: string) => new Date(`${s}+08:00`);
const p = (type: Point['type'], s: string): Point => ({ type, at: at(s) });
const DEC = monthDates('2026-12');
const LATER = at('2027-01-05T12:00:00');

describe('pairStays', () => {
  it('pairs 到達 with the next 離開; a 夜托 ends past midnight on the day it began', () => {
    const { stays, warnings } = pairStays([
      p('CHECK_OUT', '2026-12-01T18:31:00'), p('CHECK_IN', '2026-12-01T08:02:00'),
      p('CHECK_IN', '2026-12-04T19:00:00'), p('CHECK_OUT', '2026-12-05T07:40:00'),
    ], DEC, LATER);
    expect(warnings).toEqual([]);
    expect(stays.get('2026-12-01')).toEqual([{ start: 8 * 60 + 2, end: 18 * 60 + 31 }]);
    expect(stays.get('2026-12-04')).toEqual([{ start: 19 * 60, end: 1440 + 7 * 60 + 40 }]);
  });

  it('says which day is missing a time instead of guessing', () => {
    const { stays, warnings } = pairStays([
      p('CHECK_IN', '2026-12-02T08:00:00'), p('CHECK_IN', '2026-12-03T08:00:00'), p('CHECK_OUT', '2026-12-03T17:00:00'),
      p('CHECK_OUT', '2026-12-07T17:30:00'),
      p('CHECK_IN', '2026-12-09T08:00:00'), p('CHECK_OUT', '2026-12-11T09:00:00'),
    ], DEC, LATER);
    expect(stays.get('2026-12-03')).toHaveLength(1);
    expect(stays.has('2026-12-02')).toBe(false);
    expect(warnings).toEqual([
      '12/2 有到達，但沒有記錄離開時間，這次沒有計入帳單',
      '12/7 17:30 有離開，但前面沒有到達紀錄，這次沒有計入帳單',
      '12/9 到達到離開超過 36 小時，可能少記錄一次離開，這次沒有計入帳單',
    ]);
  });

  it('a child still at the caregiver today is not a problem; an old open stay is', () => {
    expect(pairStays([p('CHECK_IN', '2026-12-31T08:00:00')], DEC, at('2026-12-31T15:00:00')).warnings).toEqual([]);
    expect(pairStays([p('CHECK_IN', '2026-12-30T08:00:00')], DEC, at('2026-12-31T15:00:00')).warnings).toHaveLength(1);
  });

  it('leaves stays that began in another month to that month', () => {
    const { stays } = pairStays([p('CHECK_IN', '2026-11-30T19:00:00'), p('CHECK_OUT', '2026-12-01T07:00:00')], DEC, LATER);
    expect(stays.size).toBe(0);
  });
});

describe('sick leave across months', () => {
  const plan = RATE_PLAN_TEMPLATES.NEW_BABY;
  it('counts refundable sick days on care days just before the month, skipping weekends and holidays', () => {
    const abs = new Map([
      ['2026-11-26', { date: '2026-11-26', kind: 'SICK' as const, receipt: true }],
      ['2026-11-27', { date: '2026-11-27', kind: 'SICK' as const, receipt: true }],
      ['2026-11-30', { date: '2026-11-30', kind: 'SICK' as const, receipt: true }],
    ]);
    expect(sickStreakBefore(plan, '2026-12-01', new Set(), abs)).toBe(3);
    // no receipt: not refundable sick leave, so the streak stops there
    abs.set('2026-11-27', { date: '2026-11-27', kind: 'SICK', receipt: false });
    expect(sickStreakBefore(plan, '2026-12-01', new Set(), abs)).toBe(1);
  });

  it('marks the day types and absences for the engine', () => {
    const days = buildDays(['2026-12-24', '2026-12-25'], new Set(['2026-12-25']), new Map(), new Map([['2026-12-24', { date: '2026-12-24', kind: 'SICK' as const, receipt: false }]]));
    expect(days).toEqual([
      { date: '2026-12-24', day_type: 'WORKDAY', stays: [], absence: 'PERSONAL' },
      { date: '2026-12-25', day_type: 'HOLIDAY', stays: [], absence: null },
    ]);
  });
});
