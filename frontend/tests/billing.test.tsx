import { describe, expect, it } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { json, mockFetch, renderPage } from './utils';
import { BillingPage } from '../src/pages/BillingPage';
import { RatePlanPage, describePlan } from '../src/pages/RatePlanPage';
import type { MonthResponse, RatePlan } from '../src/features/billing/types';

const settleAll = async () => { for (let i = 0; i < 6; i++) await act(() => new Promise((r) => setTimeout(r, 0))); };
const text = () => document.body.textContent || '';
const caregiver = { id: 'c', grants: [{ childId: 'A', childAlias: '湯圓', role: 'CAREGIVER' }] };
const mom = { id: 'm', grants: [{ childId: 'A', childAlias: '湯圓', role: 'GUARDIAN' }] };

const days = Array.from({ length: 31 }, (_, i) => {
  const date = `2026-12-${String(i + 1).padStart(2, '0')}`;
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return {
    date, holiday: dow === 0 || dow === 6 || date === '2026-12-25', holiday_name: date === '2026-12-25' ? '行憲紀念日' : null,
    stays: date === '2026-12-01' ? [{ start: 480, end: 1111 }] : date === '2026-12-05' ? [{ start: 540, end: 780 }] : [],
    absence: null, arrangements: date === '2026-12-05' ? [{ kind: 'TEMP' as const, start_time: '09:00', end_time: '13:00' }] : [],
  };
});

const month = (over: Partial<MonthResponse> = {}): MonthResponse => ({
  period: '2026-12', child: { id: 'A', name: '湯圓' }, side: 'CAREGIVER', status: 'DRAFT', sent_at: null, confirmed_at: null, paid_at: null, paid_method: null,
  lock_version: 1, plan: { name: '新寶寶', parent_checked_at: '2026-12-01T00:00:00Z' },
  bill: {
    period: '2026-12', plan_name: '新寶寶', subtotal: 20000, cash_paid_total: 0, amount_due: 20000, missing: [],
    lines: [
      { key: 'BASE', type: 'BASE', label: '日托月費', date: null, detail: '08:00 到 18:00', amount: 19000, cash_paid: false },
      { key: 'TEMP:2026-12-05', type: 'TEMP', label: '假日臨托', date: '2026-12-05', detail: '12/5，4 小時，每小時 200', amount: 800, cash_paid: false },
      { key: 'OVERTIME:2026-12-01', type: 'OVERTIME', label: '延托', date: '2026-12-01', detail: '12/1 晚接 31 分', amount: 200, cash_paid: false },
    ],
  },
  warnings: [], absences: [], holidays: [], days, bonuses: [{ label: '春節禮金', amount: null }], changed_since_sent: false, preview: false, ...over,
});

describe('帳單', () => {
  it('the caregiver marks cash paid on the day, sees what is missing from the records, and sends the bill', async () => {
    let state = month({ warnings: ['12/3 有到園，但沒有記離園時間，這次沒算進帳單'] });
    const calls = mockFetch((url, init) => {
      if (url === '/api/children/A/bills/2026-12') return json(state);
      if (url.endsWith('/cash')) {
        const b = JSON.parse(String(init.body));
        state = { ...state, bill: { ...state.bill!, cash_paid_total: 800, amount_due: 19200, lines: state.bill!.lines.map((l) => (l.key === b.key ? { ...l, cash_paid: b.paid } : l)) } };
        return json(state);
      }
      if (url.endsWith('/send')) { state = { ...state, status: 'SENT', sent_at: '2026-12-31T10:00:00Z' }; return json(state); }
      return json({}, 404);
    });
    renderPage(<BillingPage />, { path: '/billing?period=2026-12', user: caregiver });
    await settleAll();
    expect(text()).toMatch(/還沒送出/);
    expect(text()).toMatch(/NT\$20,000/);
    expect(text()).toMatch(/12\/3 有到園，但沒有記離園時間/);
    fireEvent.click(screen.getAllByRole('button', { name: '當天收了現金' })[0]);
    await settleAll();
    expect(JSON.parse(String(calls.find((c) => c.url.endsWith('/cash'))!.init.body))).toEqual({ key: 'TEMP:2026-12-05', paid: true });
    expect(text()).toMatch(/已付現/);
    expect(text()).toMatch(/已收現金 NT\$800/);
    fireEvent.click(screen.getByRole('button', { name: '送出給家長' }));
    await settleAll();
    expect(text()).toMatch(/待家長確認/);
    expect(screen.getByRole('button', { name: '記錄收款' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /下載 PDF/ })).toHaveAttribute('href', '/api/children/A/bills/2026-12/pdf');
  });

  it('a missing 禮金 amount blocks sending until it is filled', async () => {
    const state = month({ bill: { ...month().bill!, missing: ['春節禮金'], lines: [...month().bill!.lines, { key: 'EXTRA:x1', type: 'EXTRA', label: '春節禮金', date: null, detail: '', amount: null, cash_paid: false }] } });
    mockFetch(() => json(state));
    renderPage(<BillingPage />, { path: '/billing?period=2026-12', user: caregiver });
    await settleAll();
    expect(text()).toMatch(/還有金額沒填/);
    expect(text()).toMatch(/待設定/);
    expect(screen.queryByRole('button', { name: '送出給家長' })).toBeNull();
  });

  it('shows the month as a calendar; tapping a day shows its charges and records sick leave', async () => {
    const calls = mockFetch((url) => (url.includes('/absences/') ? json({ ok: true }) : json(month())));
    renderPage(<BillingPage />, { path: '/billing?period=2026-12', user: caregiver });
    await settleAll();
    expect(screen.getByRole('button', { name: /^12月25日，行憲紀念日/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^12月5日，.*有來 09:00–13:00.*臨托/ }));
    expect(text()).toMatch(/12\/5（六）/);
    expect(text()).toMatch(/12\/5，4 小時，每小時 200/);
    expect(text()).toMatch(/約好的臨托 09:00–13:00/);
    fireEvent.click(screen.getByRole('button', { name: /^12月1日，有來 08:00–18:31，延托/ }));
    fireEvent.click(screen.getByRole('button', { name: /^12月14日/ }));
    expect(text()).toMatch(/沒有紀錄/);
    fireEvent.click(screen.getByRole('button', { name: '病假・有收據' }));
    await settleAll();
    const put = calls.find((c) => c.url === '/api/children/A/absences/2026-12-14')!;
    expect(JSON.parse(String(put.init.body))).toEqual({ kind: 'SICK', receipt: true });
  });

  it('a day already on leave can be changed back', async () => {
    const d = days.map((c) => (c.date === '2026-12-14' ? { ...c, absence: { kind: 'SICK' as const, receipt: false } } : c));
    const calls = mockFetch((url) => (url.includes('/absences/') ? json({ ok: true }) : json(month({ days: d }))));
    renderPage(<BillingPage />, { path: '/billing?period=2026-12', user: caregiver });
    await settleAll();
    fireEvent.click(screen.getByRole('button', { name: /^12月14日，病假/ }));
    expect(text()).toMatch(/病假（沒有收據）/);
    expect(screen.getByRole('button', { name: '病假・沒收據' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '取消請假' }));
    await settleAll();
    expect(calls.find((c) => c.url === '/api/children/A/absences/2026-12-14')!.init.method).toBe('DELETE');
  });

  it('a parent confirms what was sent, and cannot change it', async () => {
    let state = month({ side: 'PARENT', status: 'SENT', sent_at: '2026-12-31T10:00:00Z' });
    mockFetch((url) => {
      if (url.endsWith('/confirm')) { state = { ...state, status: 'CONFIRMED', confirmed_at: '2027-01-01T01:00:00Z' }; return json(state); }
      return json(state);
    });
    renderPage(<BillingPage />, { path: '/billing?period=2026-12', user: mom });
    await settleAll();
    expect(screen.queryByRole('button', { name: '當天收了現金' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^12月5日/ }));
    expect(text()).toMatch(/假日臨托/);
    expect(screen.queryByRole('button', { name: '病假・有收據' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /關閉|close/i }));
    fireEvent.click(screen.getByRole('button', { name: '確認帳單' }));
    await settleAll();
    expect(text()).toMatch(/家長已確認/);
    expect(text()).toMatch(/你已確認這個月的帳單/);
  });

  it('asks the caregiver for the rate plan first', async () => {
    mockFetch(() => json({ ...month(), bill: null, plan: null }));
    renderPage(<BillingPage />, { path: '/billing?period=2026-12', user: caregiver });
    await settleAll();
    expect(text()).toMatch(/先設定收費方式/);
  });
});

describe('收費方式', () => {
  const templates = {
    NEW_BABY: { version: 1, name: '新寶寶', monthly: { amount: 19000, start: '08:00', end: '18:00', weekdays: [1, 2, 3, 4, 5] }, unit_minutes: 30, overtime_hourly: 196,
      temp: { weekday: { hourly: 196, day_rate: 1300, day_hours: 10, day_threshold_hours: 6 }, holiday: { hourly: 200, day_rate: 2000, day_hours: 10, day_threshold_hours: 6 } },
      night: { start: '19:00', end: '07:00', weekday_rate: 1500, holiday_rate: 1300, morning_extra_until: '08:00' }, meals: { mode: 'PER_DAY', weekday: 200, holiday: 200 },
      sick_leave: { refund_from_day: 4, refund_ratio: 0.5, daily_fee: null }, festival_bonuses: [{ label: '春節禮金', amount: null }] } as RatePlan,
  } as any;
  templates.OLD_BABY = { ...structuredClone(templates.NEW_BABY), name: '舊寶寶', monthly: { ...templates.NEW_BABY.monthly, amount: null }, overtime_hourly: 130 };

  it('the caregiver starts from a template, edits a number and saves', async () => {
    const calls = mockFetch((url, init) => (init.method === 'PUT' ? json({ plan: JSON.parse(String(init.body)).plan, template: 'NEW_BABY', parent_checked_at: null, can_edit: true, can_check: false, templates })
      : json({ plan: null, template: null, parent_checked_at: null, updated_at: null, can_edit: true, can_check: false, templates })));
    renderPage(<RatePlanPage />, { path: '/billing/plan', user: caregiver });
    await settleAll();
    fireEvent.change(screen.getByLabelText('一天的費用'), { target: { value: '900' } });
    fireEvent.click(screen.getByRole('button', { name: '儲存收費方式' }));
    await settleAll();
    const sent = JSON.parse(String(calls.find((c) => c.init.method === 'PUT')!.init.body));
    expect(sent.template).toBe('NEW_BABY');
    expect(sent.plan.sick_leave.daily_fee).toBe(900);
    expect(sent.plan.overtime_hourly).toBe(196);
  });

  it('a child who only comes for 臨托, holidays or nights has no monthly fee', async () => {
    const calls = mockFetch((url, init) => (init.method === 'PUT' ? json({ plan: JSON.parse(String(init.body)).plan, template: 'NEW_BABY', parent_checked_at: null, can_edit: true, can_check: false, templates })
      : json({ plan: null, template: null, parent_checked_at: null, updated_at: null, can_edit: true, can_check: false, templates })));
    renderPage(<RatePlanPage />, { path: '/billing/plan', user: caregiver });
    await settleAll();
    expect(screen.getByLabelText('延托每小時')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: '只有臨托・假日・夜托' }));
    expect(screen.queryByLabelText('延托每小時')).toBeNull();
    expect(screen.queryByLabelText('一天的費用')).toBeNull();
    expect(text()).toMatch(/沒有月費，每次來才算/);
    fireEvent.click(screen.getByRole('button', { name: '儲存收費方式' }));
    await settleAll();
    const sent = JSON.parse(String(calls.find((c) => c.init.method === 'PUT')!.init.body));
    expect(sent.plan.monthly.amount).toBeNull();
    expect(describePlan(sent.plan).map(([k]) => k)).not.toContain('延托');
  });

  it('a parent reads it in plain words and checks it against the paper', async () => {
    const plan = templates.NEW_BABY;
    const calls = mockFetch((url) => (url.endsWith('/check') ? json({ plan, template: 'NEW_BABY', parent_checked_at: '2026-12-06T02:00:00Z', can_edit: false, can_check: false, templates })
      : json({ plan, template: 'NEW_BABY', parent_checked_at: null, can_edit: false, can_check: true, templates })));
    renderPage(<RatePlanPage />, { path: '/billing/plan', user: mom });
    await settleAll();
    expect(text()).toMatch(/18:00 後接，每小時 196/);
    expect(text()).toMatch(/超過 6 小時算一天 1300/);
    fireEvent.click(screen.getByRole('button', { name: '和紙本契約一樣' }));
    await settleAll();
    expect(calls.some((c) => c.url.endsWith('/rate-plan/check'))).toBe(true);
    expect(text()).toMatch(/已核對，和紙本一樣/);
    expect(describePlan(plan)[6][1]).toMatch(/日費還沒填/);
  });
});
