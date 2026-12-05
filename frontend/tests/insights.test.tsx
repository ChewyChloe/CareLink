import React from 'react';
import { describe, expect, it } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { json, mockFetch, renderPage } from './utils';
import { CalendarPage } from '../src/pages/CalendarPage';
import { ReportsPage } from '../src/pages/ReportsPage';

const settle = async () => { for (let i = 0; i < 6; i++) await act(() => new Promise((r) => setTimeout(r, 0))); };
const text = () => document.body.textContent || '';
const user = { id: 'u' };
const overview = { children: [{ id: 'A', nickname: '合成 A', ageText: '1歲' }, { id: 'B', nickname: '合成 B', ageText: '2歲' }] };

const Where = () => <p data-testid="where">{useLocation().pathname + useLocation().search}</p>;

describe('insights: calendar', () => {
  it('reads the day map directly, totals it, and opens the tapped day in the timeline', async () => {
    const calls = mockFetch((url) => json(url.includes('/calendar') ? {
      '2026-10-02': { confirmed_count: 4, has_planned_pickup: true, pending_handoff_count: 0, breakdown: { feed: 2, sleep: 1, other: 1 } },
      '2026-10-03': { confirmed_count: 3, has_planned_pickup: false, pending_handoff_count: 1, breakdown: { feed: 1, sleep: 2, other: 0 } },
    } : overview));
    renderPage(
      <Routes><Route path="/calendar" element={<CalendarPage />} /><Route path="/timeline" element={<Where />} /></Routes>,
      { path: '/calendar?child_id=B&month=2026-10', user },
    );
    await settle();
    expect(calls.some((c) => c.url === '/api/children/B/calendar?month=2026-10')).toBe(true);
    const stats = screen.getByLabelText('本月統計').textContent || '';
    expect(stats).toMatch(/7筆紀錄/);
    expect(stats).toMatch(/3次喝奶/);
    expect(stats).toMatch(/3次睡眠/);
    expect(stats).toMatch(/2天有紀錄的天數/);
    fireEvent.click(screen.getByRole('button', { name: /10 月 2 日/ }));
    await settle();
    expect(screen.getByTestId('where').textContent).toBe('/timeline?date=2026-10-02&child_id=B');
  });

  it('links to the report for the same child and month', async () => {
    mockFetch((url) => json(url.includes('/calendar') ? {} : overview));
    renderPage(<CalendarPage />, { path: '/calendar?child_id=B&month=2026-10', user });
    await settle();
    expect(screen.getByRole('link', { name: /趨勢/ }).getAttribute('href')).toBe('/reports?child_id=B&month=2026-10');
  });
});

describe('insights: reports', () => {
  it('shows a friendly empty month instead of zeros', async () => {
    mockFetch((url) => json(url.includes('/reports') ? {
      month: '2026-10', attendance_days: 0, total_records: 0, milk_total_count: 0, milk_total_volume_ml: 0, nap_average_minutes: 0,
      milk_trend: [], sleep_trend: [], growth_measurements: [],
    } : overview));
    renderPage(<ReportsPage />, { path: '/reports?child_id=A&month=2026-10', user });
    await settle();
    expect(text()).toMatch(/10 月還沒有紀錄/);
    expect(screen.queryByLabelText(/10 月每天喝奶量/)).toBeNull();
  });

  it('charts only the days the API returned', async () => {
    mockFetch((url) => json(url.includes('/reports') ? {
      month: '2026-10', attendance_days: 2, total_records: 6, milk_total_count: 3, milk_total_volume_ml: 450, nap_average_minutes: 50,
      milk_trend: [{ date: '2026-10-02', label: '10-02', total_ml: 300 }, { date: '2026-10-03', label: '10-03', total_ml: 150 }],
      sleep_trend: [], growth_measurements: [],
    } : overview));
    renderPage(<ReportsPage />, { path: '/reports?child_id=A&month=2026-10', user });
    await settle();
    expect(screen.getByRole('button', { name: '10/2 300 ml' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '10/4 沒有紀錄' })).toBeDisabled();
    expect(text()).toMatch(/這個月沒有睡眠紀錄/);
  });
});
