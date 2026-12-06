import { describe, expect, it } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { json, mockFetch, renderPage } from './utils';
import { LineGroupPage } from '../src/pages/LineGroupPage';

const settleAll = async () => { for (let i = 0; i < 6; i++) await act(() => new Promise((r) => setTimeout(r, 0))); };
const text = () => document.body.textContent || '';

describe('LINE group', () => {
  it('the caregiver picks brothers and sisters and gets one code to post in the group', async () => {
    const calls = mockFetch((url, init) => {
      if (url === '/api/line-groups/link-codes') return json({ code: '482913', text: '綁定 482913', expiresAt: '2026-12-06T10:30:00Z' }, 201);
      if (url === '/api/children/A/line-group') return json({ linked: true, children: [{ id: 'A', name: '湯圓' }, { id: 'C', name: '別人' }] });
      return json({ linked: false, children: [] });
    });
    renderPage(<LineGroupPage />, { path: '/line-group', user: { id: 'u', grants: [{ childId: 'A', childAlias: '湯圓', role: 'CAREGIVER' }, { childId: 'B', childAlias: '湯包', role: 'CAREGIVER' }] } });
    await settleAll();
    expect(text()).toMatch(/已連結群組（和別人同一個）/);
    expect(text()).toMatch(/還沒有群組，提醒發個人訊息/);
    const make = screen.getByRole('button', { name: '產生綁定碼' });
    expect(make).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /湯圓/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /湯包/ }));
    fireEvent.click(make);
    await settleAll();
    const post = calls.find((c) => c.url === '/api/line-groups/link-codes');
    expect(JSON.parse(String(post?.init?.body))).toEqual({ childIds: ['A', 'B'] });
    expect(text()).toMatch(/綁定 482913/);
  });

  it('parents are told the caregiver links the group', async () => {
    const calls = mockFetch(() => json({ linked: false, children: [] }));
    renderPage(<LineGroupPage />, { path: '/line-group', user: { id: 'u', grants: [{ childId: 'A', role: 'GUARDIAN' }] } });
    await settleAll();
    expect(text()).toMatch(/由保母連結群組/);
    expect(calls).toHaveLength(0);
  });
});
