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
  it('is shown as not open yet and asks for nothing', async () => {
    mockFetch((url) => json(url.includes('/drafts?') || url.includes('?child_id=') ? [] : {}));
    renderPage(<HandoffPage />, { path: '/handoff?child_id=B', user: user('CAREGIVER') });
    await settleAll();
    expect(document.body.textContent).toMatch(/尿布用完預測.*尚未開放/);
    expect(screen.queryByLabelText(/幾片尿布/)).toBeNull();
  });
});
