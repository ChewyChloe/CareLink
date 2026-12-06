import type { RatePlan } from '../src/features/billing/types';

/** The two rate plan templates as the server sends them, for page tests. */
export const RATE_TEMPLATES_FOR_TESTS = {
  NEW_BABY: { version: 1, name: '新寶寶', monthly: { amount: 19000, start: '08:00', end: '18:00', weekdays: [1, 2, 3, 4, 5] }, unit_minutes: 30, overtime_hourly: 196,
    temp: { weekday: { hourly: 196, day_rate: 1300, day_hours: 10, day_threshold_hours: 6 }, holiday: { hourly: 200, day_rate: 2000, day_hours: 10, day_threshold_hours: 6 } },
    night: { start: '19:00', end: '07:00', weekday_rate: 1500, holiday_rate: 1300, morning_extra_until: '08:00' }, meals: { mode: 'PER_DAY', weekday: 200, holiday: 200 },
    sick_leave: { refund_from_day: 4, refund_ratio: 0.5, daily_fee: null }, festival_bonuses: [{ label: '春節禮金', amount: null }] } as RatePlan,
} as any;
RATE_TEMPLATES_FOR_TESTS.OLD_BABY = { ...structuredClone(RATE_TEMPLATES_FOR_TESTS.NEW_BABY), name: '舊寶寶', monthly: { ...RATE_TEMPLATES_FOR_TESTS.NEW_BABY.monthly, amount: null }, overtime_hourly: 130 };
