/**
 * Behaviour the product must keep through any redesign: honest error states,
 * no fabricated claims, per-child scoping, and comments that survive failures.
 * Ported from the original hardening suite; every assertion is preserved.
 */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { json, mockFetch, navigateTo, renderPage } from './utils';
import { TimelinePage } from '../src/pages/TimelinePage';
import { BillingPage } from '../src/pages/BillingPage';
import { ContractPage } from '../src/pages/ContractPage';
import { HandoffPage } from '../src/pages/HandoffPage';
import { CalendarPage } from '../src/pages/CalendarPage';
import { ChildrenPage } from '../src/pages/ChildrenPage';
import { ReportsPage } from '../src/pages/ReportsPage';
import { NewEntryPage } from '../src/pages/NewEntryPage';

const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));
const settleAll = async () => { for (let i = 0; i < 6; i++) await settle(); };
const text = () => document.body.textContent || '';

describe('A/D: no fabricated claims', () => {
  it('preview timeline disables comment saving and makes no judgments', async () => {
    mockFetch(() => json({}));
    renderPage(<TimelinePage />, { path: '/timeline?preview=true' });
    await settleAll();
    expect(text()).toMatch(/合成預覽不提供留言保存/);
    expect(text()).not.toMatch(/合格|平穩|完食|作息規律|已送出/);
    expect(screen.getByRole('button', { name: /預覽不可保存/ })).toBeDisabled();
  });

  it.each([
    ['Billing', <BillingPage />, { total_amount: 0, base_amount: 0, overtime_amount: 0, lines: [], evidence_summary: {}, status: 'BLOCKED', period: '2026-10', blocking_reasons: [] }],
    ['Contract', <ContractPage />, { content_hash: 'synthetic-hash', version_no: 1, base_monthly_amount: 18000, overtime_unit_price: 98, overtime_unit_minutes: 30, effective_from: '2026-10-01T00:00:00+08:00', effective_to: '2027-10-01T00:00:00+08:00' }],
  ])('%s shows no signature or acknowledgement controls', async (_name, ui, body) => {
    mockFetch(() => json(body));
    renderPage(ui as React.ReactElement, { path: '/x', user: { id: 'u', grants: [{ childId: 'B' }] } });
    await settleAll();
    expect(text()).not.toMatch(/已簽署|電子簽章|確認本月費用版本紀錄|確認契約版本紀錄/);
    expect(screen.queryByRole('button', { name: /簽章|確認.*版本/ })).toBeNull();
  });
});

describe('E: preview numbers come from the displayed events', () => {
  it('derives 150ml / 85m / 36.5°C', async () => {
    mockFetch(() => json({}));
    renderPage(<TimelinePage />, { path: '/timeline?preview=true' });
    await settleAll();
    expect(text()).toMatch(/150\s*ml/);
    expect(text()).toMatch(/85\s*m|1h25m|1 小時 25 分|1:25/);
    expect(text()).toMatch(/36.5\s*°C/);
  });
});

describe('F: failures are shown as failures', () => {
  const user = { id: 'synthetic', grants: [{ childId: 'B', childAlias: '合成 B', role: 'CAREGIVER', scopes: ['CARE_READ'] }] };
  const forbidden = /備品充足|沒有待辦|一切正常|尚無費用結算|尚無契約|精神極佳/;

  it.each([500, 401])('Handoff %i', async (status) => {
    mockFetch(() => json({}, status));
    renderPage(<HandoffPage />, { path: '/handoff?child_id=B', user });
    await settleAll();
    expect(text()).toMatch(status === 401 ? /請重新登入/ : /載入失敗|無法/);
    expect(text()).not.toMatch(/備品充足|沒有待辦|已完成|精神極佳/);
  });

  const pages: Array<[string, React.ReactElement]> = [
    ['Timeline', <TimelinePage />], ['Calendar', <CalendarPage />], ['Children', <ChildrenPage />], ['Reports', <ReportsPage />],
    ['NewEntry', <NewEntryPage />], ['Billing', <BillingPage />], ['Contract', <ContractPage />],
  ];
  for (const [name, ui] of pages) {
    it.each([500, 401])(`${name} %i`, async (status) => {
      mockFetch(() => json({}, status));
      renderPage(ui, { path: `/${name.toLowerCase()}?child_id=B`, user });
      await settleAll();
      expect(text()).toMatch(status === 401 ? /請重新登入/ : /失敗|無法/);
      expect(text()).not.toMatch(forbidden);
    });
  }
});

describe('C: handoff actions stay on the selected child', () => {
  it('list, confirm and receive use child B resources', async () => {
    const user = { id: 'C', grants: [{ id: 'a', childId: 'A', childAlias: '合成 A', role: 'CAREGIVER' }, { id: 'b', childId: 'B', childAlias: '合成 B', role: 'CAREGIVER' }] };
    const calls = mockFetch((url) => json(
      url.includes('/drafts?') ? [{ id: 'draft-B', child_id: 'B', item_name: '尿布', status: 'PENDING_CONFIRMATION' }]
        : url.includes('?child_id=') ? [{ id: 'task-B', child_id: 'B', item_name: '尿布', status: 'PACKED' }] : {},
    ));
    renderPage(<HandoffPage />, { path: '/handoff?child_id=B', user });
    await settleAll();
    expect(calls.every((c) => !c.url.includes('child_id=') || c.url.endsWith('child_id=B'))).toBe(true);
    expect(text()).toMatch(/合成 B/);
    fireEvent.click(screen.getByRole('button', { name: /確認建立/ }));
    await settleAll();
    fireEvent.click(screen.getByRole('button', { name: /收到/ }));
    await settleAll();
    expect(calls.some((c) => c.url.includes('draft-B/confirm'))).toBe(true);
    expect(calls.some((c) => c.url.includes('task-B/receive'))).toBe(true);
    expect(calls.some((c) => c.url.includes('task-A') || c.url.includes('draft-A'))).toBe(false);
  });

  it.each(['CAREGIVER', 'GUARDIAN'])('create and pack use B for %s', async (role) => {
    const user = { id: 'synthetic', grants: [{ id: 'A', childId: 'A', childAlias: 'A', role }, { id: 'B', childId: 'B', childAlias: 'B', role }] };
    const calls = mockFetch((url) => json(url.includes('/drafts?') ? [] : url.includes('?child_id=') ? [{ id: 'B-task', item_name: '尿布', status: 'PENDING' }] : {}));
    const { container } = renderPage(<HandoffPage />, { path: '/handoff?child_id=B', user });
    await settleAll();
    if (role === 'CAREGIVER') {
      fireEvent.click(screen.getByRole('button', { name: /新增/ }));
      await settleAll();
      const form = container.querySelector('form')!;
      const name = form.querySelector('input');
      if (name && !name.value) fireEvent.change(name, { target: { value: '尿布' } });
      fireEvent.submit(form);
      await settleAll();
      const create = calls.find((c) => c.url === '/api/supply-reminders' && (c.init.method || '').toUpperCase() === 'POST');
      expect(create).toBeTruthy();
      expect(JSON.parse(String(create!.init.body)).child_id).toBe('B');
    } else {
      fireEvent.click(screen.getByRole('button', { name: /準備/ }));
      await settleAll();
      expect(calls.some((c) => c.url === '/api/supply-reminders/B-task/pack')).toBe(true);
    }
    expect(calls.some((c) => c.url.includes('child_id=A'))).toBe(false);
  });

  it('a slow response for A cannot overwrite B after switching', async () => {
    let finishA: (v: Response) => void = () => {};
    const delayedA = new Promise<Response>((r) => { finishA = r; });
    const user = { grants: [{ id: 'A', childId: 'A', childAlias: '合成 A', role: 'CAREGIVER' }, { id: 'B', childId: 'B', childAlias: '合成 B', role: 'CAREGIVER' }] };
    mockFetch((url) => (url.includes('child_id=A') && !url.includes('/drafts?') ? delayedA : json(url.includes('/drafts?') ? [] : [{ id: 'B-only', item_name: 'B用品', status: 'PACKED' }])));
    renderPage(<HandoffPage />, { path: '/handoff?child_id=A', user });
    await settleAll();
    act(() => navigateTo('/handoff?child_id=B'));
    await settleAll();
    expect(text()).toMatch(/B用品/);
    finishA(json([{ id: 'A-only', item_name: 'A用品', status: 'PACKED' }]));
    await settleAll();
    expect(text()).toMatch(/B用品/);
    expect(text()).not.toMatch(/A用品/);
  });
});

describe('A: comments clear only after the server saved them', () => {
  function setup(role: 'GUARDIAN' | 'CAREGIVER', table: any[], fail = false) {
    const actor = role === 'GUARDIAN' ? 'G' : 'C';
    const grants = [{ childId: 'B', childAlias: '合成 B', role, scopes: ['CARE_READ'] }];
    mockFetch((url, init) => {
      if (url === '/api/me') return json({ grants });
      if (url.includes('/timeline?')) return json({ items: [] });
      if (url.includes('/summary?')) return json({});
      if (url.endsWith('/daily-log-views')) return json({ viewed: true });
      if (url.endsWith('/instructions')) {
        if ((init.method || '').toUpperCase() === 'POST') {
          if (fail) return json({}, 500);
          const body = JSON.parse(String(init.body));
          const saved = { id: 'synthetic-comment', child_id: 'B', author_user_id: 'G', created_at: '2026-10-08T10:00:00Z', instruction_type: body.instruction_type, content: body.content };
          table.push(saved);
          return json(saved);
        }
        return json(table.slice());
      }
      throw new Error('Unexpected request ' + url);
    });
    return renderPage(<TimelinePage />, { path: '/timeline?child_id=B', user: { id: actor, grants } });
  }

  it('failure keeps the text; success clears it; caregiver reads it', async () => {
    const table: any[] = [];
    setup('GUARDIAN', table, true);
    await settleAll();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '合成留言原文' } });
    fireEvent.click(screen.getByRole('button', { name: /保存留言/ }));
    await settleAll();
    expect(screen.getByRole('textbox')).toHaveValue('合成留言原文');
    expect(text()).toMatch(/原文已保留/);
    expect(text()).not.toMatch(/已保存留言/);
    document.body.innerHTML = '';

    setup('GUARDIAN', table);
    await settleAll();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '合成留言原文' } });
    fireEvent.click(screen.getByRole('button', { name: /保存留言/ }));
    await settleAll();
    expect(screen.getByRole('textbox')).toHaveValue('');
    expect(text()).toMatch(/已保存留言/);
    expect(table).toHaveLength(1);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '下一則尚未保存的文字' } });
    await settleAll();
    expect(text()).not.toMatch(/已保存留言/);
    document.body.innerHTML = '';

    setup('CAREGIVER', table);
    await waitFor(() => expect(text()).toMatch(/合成留言原文/));
    expect(screen.getByRole('button', { name: /保存留言/ })).toBeDisabled();
  });
});
