import React from 'react';
import { describe, expect, it } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { json, mockFetch, renderPage } from './utils';
import { TimelinePage } from '../src/pages/TimelinePage';

const settle = async () => { for (let i = 0; i < 8; i++) await act(() => new Promise((r) => setTimeout(r, 0))); };
const text = () => document.body.textContent || '';

const items = [
  { event_id: 'e-in', revision_no: 1, event_type: 'CHECK_IN', temporal_status: 'ACTUAL', status: 'RECORDED', occurred_at: '2026-10-08T08:05:00+08:00', payload: { person: '媽媽' } },
  { event_id: 'e-feed', revision_no: 1, event_type: 'FEED', temporal_status: 'ACTUAL', status: 'RECORDED', occurred_at: '2026-10-08T09:30:00+08:00', payload: { amount: 120, unit: 'ml', milk_type: 'FORMULA' } },
];

function setup(role: 'GUARDIAN' | 'CAREGIVER', { viewOk = true, viewed = false } = {}) {
  const grants = [{ childId: 'B', childAlias: '合成 B', role, scopes: role === 'CAREGIVER' ? ['CARE_READ', 'CARE_WRITE'] : ['CARE_READ'] }];
  const posts: Array<{ url: string; body: any }> = [];
  mockFetch((url, init) => {
    const method = (init.method || 'GET').toUpperCase();
    if (method === 'POST') posts.push({ url, body: JSON.parse(String(init.body)) });
    if (url === '/api/me') return json({ grants });
    if (url.includes('/timeline?')) return json({ items, parent_read_status: viewed ? { viewed: true, viewed_at: '2026-10-08T12:00:00Z' } : { viewed: false } });
    if (url.includes('/summary?')) return json({ total_records: 2, feed_count: 1, total_feed_amount_ml: 120, diaper_count: 0, total_sleep_minutes: 0, sleep_segments: 0, latest_temperature: null });
    if (url.endsWith('/daily-log-views')) return viewOk ? json({ viewed: true }) : json({ message: ['bad'] }, 400);
    if (url.endsWith('/instructions')) return json([]);
    if (url.endsWith('/corrections')) return json({ ok: true });
    throw new Error('Unexpected request ' + url);
  });
  renderPage(<TimelinePage />, { path: '/timeline?child_id=B&date=2026-10-08', user: { id: role[0], grants } });
  return posts;
}

describe('timeline', () => {
  it('describes events without health judgments and sums confirmed totals', async () => {
    setup('CAREGIVER');
    await settle();
    expect(text()).toMatch(/送來：媽媽/);
    expect(text()).toMatch(/120\s*ml/);
    expect(text()).not.toMatch(/體溫正常|作息規律|精神/);
  });

  it('parent read receipt is claimed only after the server accepts it', async () => {
    const posts = setup('GUARDIAN');
    await settle();
    expect(posts.find((p) => p.url.endsWith('/daily-log-views'))?.body).toEqual({ care_date: '2026-10-08' });
    expect(text()).toMatch(/保母可以看到你看過這天的日誌/);
    expect(text()).not.toMatch(/送出失敗/);
    document.body.innerHTML = '';

    setup('GUARDIAN', { viewOk: false });
    await settle();
    expect(text()).toMatch(/已讀狀態送出失敗/);
    expect(screen.getByRole('button', { name: /再試一次/ })).toBeInTheDocument();
  });

  it('caregiver sees whether a parent has read the day and never posts a view', async () => {
    const posts = setup('CAREGIVER', { viewed: true });
    await settle();
    expect(text()).toMatch(/家長已讀/);
    expect(posts.some((p) => p.url.endsWith('/daily-log-views'))).toBe(false);
  });

  it('voids an event with the same request body as before', async () => {
    const posts = setup('CAREGIVER');
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /120 ml/ }));
    fireEvent.click(screen.getByRole('button', { name: /作廢/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: '重複記錄' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /確認作廢/ }));
    await settle();
    expect(posts.find((p) => p.url === '/api/care-events/e-feed/corrections')?.body).toEqual({ action: 'VOID', expected_revision_no: 1, reason: '重複記錄' });
  });
});
