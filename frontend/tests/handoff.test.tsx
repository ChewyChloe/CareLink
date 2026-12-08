import React from 'react';
import { describe, expect, it } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { json, mockFetch, renderPage } from './utils';
import { HandoffPage } from '../src/pages/HandoffPage';

const settleAll = async () => { for (let i = 0; i < 6; i++) await act(() => new Promise((r) => setTimeout(r, 0))); };
const tasks = [
  { id: 't-pending', item_name: '尿布', status: 'PENDING', due_at: null },
  { id: 't-packed', item_name: '奶粉', status: 'PACKED', due_at: null },
  { id: 't-done', item_name: '濕紙巾', status: 'RECEIVED', due_at: null },
];
const drafts = [{ id: 'd1', item_name: '口水巾', status: 'PENDING_CONFIRMATION' }];
const user = (role: string) => ({ id: 'u', grants: [{ id: 'g', childId: 'B', childAlias: '合成 B', role }] });

describe('handoff: one next action per role', () => {
  it('caregiver can confirm drafts and receive, but not pack', async () => {
    mockFetch((url) => json(url.includes('/drafts?') ? drafts : url.includes('?child_id=') ? tasks : {}));
    renderPage(<HandoffPage />, { path: '/handoff?child_id=B', user: user('CAREGIVER') });
    await settleAll();
    expect(screen.getByRole('button', { name: /確認建立/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /確認收到/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /我已準備/ })).toBeNull();
    // finished tasks stay collapsed until asked for
    expect(document.body.textContent).not.toMatch(/濕紙巾/);
    fireEvent.click(screen.getByRole('button', { name: /交接紀錄/ }));
    expect(document.body.textContent).toMatch(/濕紙巾/);
  });

  it('guardian packs, sees drafts read-only and cannot create', async () => {
    mockFetch((url) => json(url.includes('/drafts?') ? drafts : url.includes('?child_id=') ? tasks : {}));
    renderPage(<HandoffPage />, { path: '/handoff?child_id=B', user: user('GUARDIAN') });
    await settleAll();
    expect(screen.getByRole('button', { name: /我已準備/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /確認建立|確認收到|新增/ })).toBeNull();
    expect(document.body.textContent).toMatch(/口水巾/);
  });

  it('recommendation failure is shown as a failure', async () => {
    mockFetch((url) => (url.includes('/recommendations') ? json({}, 500) : json(url.includes('/drafts?') ? [] : url.includes('?child_id=') ? tasks : {})));
    renderPage(<HandoffPage />, { path: '/handoff?child_id=B', user: user('GUARDIAN') });
    await settleAll();
    fireEvent.click(screen.getByRole('button', { name: /購買選項/ }));
    await settleAll();
    expect(screen.getByRole('dialog').textContent).toMatch(/載入失敗/);
  });
});

describe('handoff: diaper stock', () => {
  const forecast = { left: 8, counted_at: '2031-01-10T00:00:00Z', per_day: 6, days_with_records: 4, runs_out_on: '2031-01-12', runs_out_label: '後天', care_days_left: 2 };

  it('asks for a count first, then shows when they run out', async () => {
    const calls: Array<{ url: string; body?: unknown }> = [];
    mockFetch((url, init) => {
      if (url.includes('/diaper-count')) { calls.push({ url, body: JSON.parse(String(init?.body)) }); return json(forecast); }
      if (url.includes('/diaper-forecast')) return json({ ...forecast, left: null, counted_at: null, runs_out_on: null, runs_out_label: null, care_days_left: null });
      return json(url.includes('/drafts?') ? [] : url.includes('?child_id=') ? [] : {});
    });
    renderPage(<HandoffPage />, { path: '/handoff?child_id=B', user: user('CAREGIVER') });
    await settleAll();
    fireEvent.change(screen.getByLabelText('保母家現在還有幾片尿布？'), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: '記下' }));
    await settleAll();
    expect(calls).toEqual([{ url: expect.stringContaining('/api/children/B/diaper-count'), body: { count: 8 } }]);
    expect(document.body.textContent).toMatch(/最近平均每天換 6 片，後天大概會用完/);
  });

  it('says plainly when there are not enough diaper records yet', async () => {
    mockFetch((url) => json(url.includes('/diaper-forecast') ? { ...forecast, per_day: null, runs_out_label: null } : url.includes('/drafts?') || url.includes('?child_id=') ? [] : {}));
    renderPage(<HandoffPage />, { path: '/handoff?child_id=B', user: user('GUARDIAN') });
    await settleAll();
    expect(document.body.textContent).toMatch(/換尿布紀錄還不到 3 天/);
  });
});
