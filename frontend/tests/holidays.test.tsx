import { describe, expect, it } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { json, mockFetch, renderPage } from './utils';
import { HolidaysPage } from '../src/pages/HolidaysPage';

const settleAll = async () => { for (let i = 0; i < 6; i++) await act(() => new Promise((r) => setTimeout(r, 0))); };
const text = () => document.body.textContent || '';

describe('holidays and city', () => {
  it('the caregiver picks a city and sees the holidays coming up, with a way to change any', async () => {
    const calls = mockFetch((url, init) => {
      if (url === '/api/calendar/settings') return json({ city: null, cities: ['臺北市', '新北市'], calendarUntil: '2027-12-31' });
      if (url === '/api/calendar/city') return json({ city: '新北市', cities: ['臺北市', '新北市'], calendarUntil: '2027-12-31' });
      if (url.startsWith('/api/calendar/days')) return json([
        { date: '2026-12-25', holiday: true, source: 'CALENDAR', name: '行憲紀念日' },
        { date: '2026-12-26', holiday: true, source: 'CALENDAR', name: null },
        { date: '2027-01-01', holiday: true, source: 'CALENDAR', name: '開國紀念日' },
        { date: '2027-01-02', holiday: false, source: 'OVERRIDE', name: '照常收托' },
      ]);
      if (url.startsWith('/api/calendar/overrides/')) return json({});
      return json({}, 404);
    });
    renderPage(<HolidaysPage />, { path: '/holidays', user: { id: 'u', grants: [{ childId: 'A', role: 'CAREGIVER' }] } });
    await settleAll();
    expect(text()).toMatch(/還沒選擇縣市/);
    expect(text()).toMatch(/12\/25（五） 放假/);
    expect(text()).toMatch(/行憲紀念日/);
    expect(text()).not.toMatch(/12\/26/); // a plain Saturday is not listed
    expect(text()).toMatch(/你設定照常收托/);
    fireEvent.change(screen.getByRole('combobox', { name: '所在縣市' }), { target: { value: '新北市' } });
    await settleAll();
    expect(JSON.parse(String(calls.find((c) => c.url === '/api/calendar/city')?.init?.body))).toEqual({ city: '新北市' });
    fireEvent.click(screen.getAllByRole('button', { name: '改成收托' })[0]);
    await settleAll();
    const o = calls.find((c) => c.url === '/api/calendar/overrides/2026-12-25');
    expect(JSON.parse(String(o?.init?.body))).toEqual({ isHoliday: false });
  });

  it("parents see the caregiver's days off for their child, and cannot change them", async () => {
    const calls = mockFetch((url) => url.startsWith('/api/calendar/days') ? json([
      { date: '2026-12-25', holiday: true, source: 'CALENDAR', name: '行憲紀念日' },
      { date: '2026-12-30', holiday: true, source: 'OVERRIDE', name: '家裡有事' },
    ]) : json({}, 404));
    renderPage(<HolidaysPage />, { path: '/holidays', user: { id: 'u', grants: [{ childId: 'A', childAlias: '湯圓', role: 'GUARDIAN' }] } });
    await settleAll();
    expect(calls.map((c) => c.url)).toEqual([expect.stringMatching(/^\/api\/calendar\/days\?.*child_id=A$/)]);
    expect(text()).toMatch(/湯圓的保母接下來的假日/);
    expect(text()).toMatch(/12\/30（三） 放假保母設定・家裡有事/);
    expect(screen.queryByRole('button', { name: /改成|恢復/ })).toBeNull();
  });
});
