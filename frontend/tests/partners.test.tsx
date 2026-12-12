import { describe, expect, it } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { json, mockFetch, renderPage } from './utils';
import { PartnersPage } from '../src/pages/PartnersPage';
import { PartnerInvitePage } from '../src/pages/PartnerInvitePage';

const settleAll = async () => { for (let i = 0; i < 6; i++) await act(() => new Promise((r) => setTimeout(r, 0))); };
const text = () => document.body.textContent || '';
const caregiver = { id: 'u-aaaaaa', grants: [{ childId: 'A', childAlias: '湯圓', role: 'CAREGIVER' }] };

describe('partner caregivers', () => {
  it('the inviter checks the code, then confirms', async () => {
    let active = false;
    const calls = mockFetch((url) => {
      if (url === '/api/partners/p1/confirm') { active = true; return json({ status: 'ACTIVE', shared_children: 3 }); }
      if (url === '/api/partners') return json(active
        ? { me: 'aaaaaa', partner: { id: 'p1', code: 'bbbbbb', since: '2026-12-12T00:00:00Z', shared_children: 3 }, invite: null }
        : { me: 'aaaaaa', partner: null, invite: { id: 'p1', status: 'ACCEPTED', expires_at: '2026-12-14T00:00:00Z', code: 'bbbbbb' } });
      return json({});
    });
    renderPage(<PartnersPage />, { path: '/partners', user: caregiver });
    await settleAll();
    expect(text()).toMatch(/對方已經接受了/);
    expect(text()).toMatch(/bbbbbb/);
    fireEvent.click(screen.getByRole('button', { name: '號碼一樣' }));
    fireEvent.click(screen.getByRole('button', { name: '確定' }));
    await settleAll();
    expect(calls.some((c) => c.url === '/api/partners/p1/confirm')).toBe(true);
    expect(text()).toMatch(/你和夥伴保母一起照顧寶寶/);
    expect(screen.getByRole('button', { name: '結束夥伴關係' })).toBeTruthy();
  });

  it('the invited caregiver accepts and sees their code', async () => {
    const token = 'a'.repeat(64);
    window.history.pushState({}, '', `/partner-invite?token=${token}`);
    const calls = mockFetch((url) => {
      if (url === `/api/partners/invite/${token}`) return json({ status: 'PENDING', inviter: 'aaaaaa', me: 'bbbbbb', children: 2 });
      return json({ status: 'ACCEPTED', code: 'bbbbbb' });
    });
    renderPage(<PartnerInvitePage />, { path: `/partner-invite?token=${token}`, user: { id: 'u-bbbbbb', grants: [] } });
    await settleAll();
    expect(text()).toMatch(/目前 2 個/);
    const accept = screen.getByRole('button', { name: '接受邀請' });
    expect(accept).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(accept);
    await settleAll();
    expect(calls.some((c) => c.url === `/api/partners/invite/${token}/accept`)).toBe(true);
    expect(text()).toMatch(/你的核對碼/);
  });
});
