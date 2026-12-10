/** Mirrors backend/src/modules/billing/rate-plan.ts and month-engine.ts. */
export interface TempCareRates { hourly: number; day_rate: number | null; day_hours: number; day_threshold_hours: number }
export interface RatePlan {
  version: 1;
  name: string;
  monthly: { amount: number | null; start: string; end: string; weekdays: number[] };
  unit_minutes: number;
  overtime_hourly: number;
  temp: { weekday: TempCareRates; holiday: TempCareRates };
  night: { start: string; end: string; weekday_rate: number; holiday_rate: number; morning_extra_until: string | null };
  meals: { mode: 'NONE' } | { mode: 'MONTHLY'; amount: number } | { mode: 'PER_DAY'; weekday: number; holiday: number };
  sick_leave: { refund_from_day: number; refund_ratio: number; daily_fee: number | null };
  festival_bonuses: Array<{ label: string; amount: number | null }>;
}
export type Template = 'NEW_BABY' | 'OLD_BABY';
export interface PlanResponse {
  plan: RatePlan | null;
  template: Template | null;
  parent_checked_at: string | null;
  updated_at: string | null;
  can_edit: boolean;
  can_check: boolean;
  templates: Record<Template, RatePlan>;
}

export interface BillLine {
  key: string;
  type: 'BASE' | 'OVERTIME' | 'TEMP' | 'NIGHT' | 'MEAL' | 'SICK_REFUND' | 'EXTRA';
  label: string;
  date: string | null;
  detail: string;
  amount: number | null;
  cash_paid: boolean;
}
export interface MonthBill { period: string; plan_name: string; lines: BillLine[]; subtotal: number; cash_paid_total: number; amount_due: number; missing: string[] }
export interface Extra { key: string; label: string; amount: number | null }
export interface Absence { date: string; kind: 'SICK' | 'PERSONAL'; receipt: boolean; note: string | null }
export interface DayCell {
  date: string;
  holiday: boolean;
  holiday_name: string | null;
  /** Minutes from that day's midnight; past 1440 = picked up the next day. */
  stays: Array<{ start: number; end: number }>;
  absence: { kind: 'SICK' | 'PERSONAL'; receipt: boolean } | null;
  arrangements: Array<{ kind: 'TEMP' | 'OVERTIME' | 'NIGHT'; start_time: string | null; end_time: string | null }>;
}
export interface MonthResponse {
  period: string;
  child: { id: string; name: string };
  side: 'CAREGIVER' | 'PARENT';
  status: 'DRAFT' | 'SENT' | 'CONFIRMED';
  sent_at: string | null;
  confirmed_at: string | null;
  paid_at: string | null;
  paid_method: 'CASH' | 'TRANSFER' | null;
  /** A parent said they paid; the caregiver has not recorded it yet. */
  paid_claimed_at?: string | null;
  paid_claimed_method?: 'CASH' | 'TRANSFER' | null;
  lock_version: number;
  plan: { name: string; parent_checked_at: string | null } | null;
  bill: MonthBill | null;
  warnings: string[];
  absences: Absence[];
  holidays: string[];
  days: DayCell[];
  bonuses: Array<{ label: string; amount: number | null }>;
  changed_since_sent: boolean;
  preview: boolean;
}

export const money = (n: number) => `${n < 0 ? '−' : ''}NT$${Math.abs(n).toLocaleString('en-US')}`;
export const WEEKDAY_LABEL = ['一', '二', '三', '四', '五', '六', '日'];
