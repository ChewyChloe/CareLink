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

  it('the caregiver can take a reminder back after saying yes twice; parents cannot', async () => {
    const calls: string[] = [];
    mockFetch((url, init) => { if (init?.method === 'POST') calls.push(url); return json(url.includes('/drafts?') ? [] : url.includes('?child_id=') ? tasks : {}); });
    renderPage(<HandoffPage />, { path: '/handoff?child_id=B', user: user('CAREGIVER') });
    await settleAll();
    fireEvent.click(screen.getAllByRole('button', { name: '取消提醒' })[0]);
    expect(screen.getByRole('group', { name: /確定取消/ })).toBeTruthy();
    expect(calls).toEqual([]);
    fireEvent.click(screen.getByRole('group', { name: /確定取消/ }).querySelector('button')!);
    await settleAll();
    expect(calls.some((u) => /\/api\/supply-reminders\/t-(pending|packed)\/cancel$/.test(u))).toBe(true);
  });

  it('parents see no 取消提醒', async () => {
    mockFetch((url) => json(url.includes('/drafts?') ? [] : url.includes('?child_id=') ? tasks : {}));
    renderPage(<HandoffPage />, { path: '/handoff?child_id=B', user: user('GUARDIAN') });
    await settleAll();
    expect(screen.queryByRole('button', { name: '取消提醒' })).toBeNull();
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

describe('handoff: diaper forecast', () => {
  const forecast = { left: 18, counted_at: '2026-12-24T01:00:00Z', per_day: 5, days_with_records: 6, runs_out_on: '2026-12-28', runs_out_label: '12/28（一）', care_days_left: 3 };
  const serve = (f: object) => (url: string) => json(url.includes('/diaper-') ? f : url.includes('/drafts?') || url.includes('?child_id=') ? [] : {});

  it('says how many are left and when they run out, and the caregiver can count again', async () => {
    const calls = mockFetch(serve(forecast));
    renderPage(<HandoffPage />, { path: '/handoff?child_id=B', user: user('CAREGIVER') });
    await settleAll();
    expect(document.body.textContent).toMatch(/尿布大約剩 18 片.*平均一天用 5 片，大約12\/28（一）用完/);
    fireEvent.click(screen.getByRole('button', { name: '重新點數量' }));
    fireEvent.change(screen.getByLabelText(/剩下的片數/), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: '存起來' }));
    await settleAll();
    const put = calls.find((c) => c.init.method === 'PUT');
    expect(put?.url).toBe('/api/children/B/diaper-count');
    expect(JSON.parse(String(put?.init.body))).toEqual({ count: 40 });
  });

  it('a parent sees the forecast and is not asked to count', async () => {
    mockFetch(serve({ ...forecast, left: null, per_day: null, runs_out_label: null, care_days_left: null, days_with_records: 0 }));
    renderPage(<HandoffPage />, { path: '/handoff?child_id=B', user: user('GUARDIAN') });
    await settleAll();
    expect(document.body.textContent).toMatch(/保母點過數量後/);
    expect(screen.queryByRole('button', { name: /幾片|點數量/ })).toBeNull();
  });
});

describe('handoff: where to buy', () => {
  const links = { itemCategory: '尿布', size: 'M', query: '嬰兒尿布 M', disclaimer: '以店家為準', links: [
    { kind: 'NEARBY', name: '附近的藥局', hint: 'h', url: 'https://maps.example/x' }, { kind: 'COMPARE', name: '飛比價格', hint: 'h', url: 'https://feebee.example/x' },
  ] };

  it('the shop button on a LINE card opens the options for that item, nearby first when it is urgent', async () => {
    const calls = mockFetch((url) => json(url.includes('/recommendations') ? links : url.includes('/drafts?') || url.includes('?child_id=') ? [] : {}));
    renderPage(<HandoffPage />, { path: '/handoff?task_id=t9&action=commerce', user: user('GUARDIAN') });
    await settleAll();
    expect(calls.some((c) => c.url === '/api/supply-reminders/t9/recommendations')).toBe(true);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toMatch(/尿布 M 號.*附近買得到.*附近的藥局.*比價.*飛比價格/);
    fireEvent.click(screen.getAllByRole('button', { name: '關閉' }).pop()!);
    await settleAll();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
