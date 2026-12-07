import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { auth, json, mockFetch, renderPage } from './utils';
import { AgreementScreen } from '../src/features/privacy/AgreementScreen';
import { AcceptInvitePage } from '../src/pages/AcceptInvitePage';
import { MyDataPage } from '../src/pages/MyDataPage';
import { LegalPage } from '../src/pages/LegalPage';

const settleAll = async () => { for (let i = 0; i < 6; i++) await act(() => new Promise((r) => setTimeout(r, 0))); };
const text = () => document.body.textContent || '';

describe('Privacy and consent', () => {
  it('asks everyone to agree to the terms and privacy notice before starting', async () => {
    const calls = mockFetch(() => json({ agreed: true }));
    renderPage(<AgreementScreen />, { user: { id: 'u', grants: [], needsAgreement: true } });
    const refreshMe = vi.fn(async () => {}); auth.current.refreshMe = refreshMe;
    const go = screen.getByRole('button', { name: '同意並開始' });
    expect(go).toBeDisabled();
    expect(screen.getByRole('link', { name: '隱私權政策' })).toHaveAttribute('href', '/privacy');
    fireEvent.click(screen.getByRole('checkbox', { name: /我已閱讀並同意/ }));
    fireEvent.click(go);
    await settleAll();
    expect(calls.find((c) => c.url === '/api/privacy/agree')?.init.method).toBe('POST');
    expect(refreshMe).toHaveBeenCalled();
  });

  it('a parent accepts an invitation only with a yes for the child, and the yes is sent', async () => {
    window.history.pushState({}, '', '/accept-invite?token=tok1');
    const calls = mockFetch((url) => (url.endsWith('/accept')
      ? json({ status: 'accepted' })
      : json({ childAlias: '湯圓', inviter: '王保母', targetRole: 'GUARDIAN', status: 'PENDING' })));
    renderPage(<AcceptInvitePage />, { path: '/accept-invite?token=tok1', user: { id: 'parent-123456', grants: [] } });
    auth.current.refreshMe = async () => {};
    await settleAll();
    const accept = screen.getByRole('button', { name: '確認接受' });
    expect(accept).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /我是湯圓的家長，同意/ }));
    fireEvent.click(accept);
    await settleAll();
    const sent = calls.find((c) => c.url.endsWith('/accept'));
    expect(JSON.parse(String(sent?.init.body))).toEqual({ consent: true });
    expect(text()).toMatch(/已接受邀請/);
    window.history.pushState({}, '', '/');
  });

  it('the caregiver deletes a child only after typing its name', async () => {
    const calls = mockFetch((url, init) => {
      if (url === '/api/children/c1' && init.method === 'DELETE') return json({ deleted: true });
      return json({ noticeVersion: 'v', agreedAt: '2026-12-07T02:00:00Z', children: [{ id: 'c1', alias: '湯圓', role: 'CAREGIVER', canDelete: true, consentedAt: null }] });
    });
    renderPage(<MyDataPage />, { path: '/my-data', user: { id: 'u', grants: [] } });
    auth.current.refreshMe = async () => {};
    await settleAll();
    fireEvent.click(screen.getByRole('button', { name: '刪除' }));
    const confirm = screen.getByRole('button', { name: '永久刪除' });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '湯圓' } });
    fireEvent.click(confirm);
    await settleAll();
    expect(calls.some((c) => c.url === '/api/children/c1' && c.init.method === 'DELETE')).toBe(true);
  });

  it('a parent can take back their yes for a child', async () => {
    const calls = mockFetch((url) => (url.endsWith('/consent/withdraw')
      ? json({ withdrawn: true })
      : json({ noticeVersion: 'v', agreedAt: null, children: [{ id: 'c1', alias: '湯圓', role: 'GUARDIAN', canDelete: false, consentedAt: '2026-12-07T02:00:00Z' }] })));
    renderPage(<MyDataPage />, { path: '/my-data', user: { id: 'u', grants: [] } });
    auth.current.refreshMe = async () => {};
    await settleAll();
    expect(screen.queryByRole('button', { name: '刪除' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '撤回同意' }));
    fireEvent.click(screen.getAllByRole('button', { name: '撤回同意' }).at(-1)!);
    await settleAll();
    expect(calls.find((c) => c.url === '/api/children/c1/consent/withdraw')?.init.method).toBe('POST');
  });

  it('the privacy notice names who handles the data and how to delete it', () => {
    renderPage(<LegalPage kind="privacy" />, { path: '/privacy' });
    expect(screen.getByRole('heading', { name: '隱私權政策' })).toBeInTheDocument();
    for (const t of ['Anthropic', 'Groq', 'Supabase', 'Cloudflare R2', '最多 24 小時', '個人資料保護法第 3 條']) expect(text()).toContain(t);
    expect(screen.getByRole('link', { name: '服務條款' })).toHaveAttribute('href', '/terms');
  });
});
