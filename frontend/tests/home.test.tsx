import { describe, expect, it } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { json, mockFetch, renderPage } from './utils';
import { ChildrenPage } from '../src/pages/ChildrenPage';
import { InvitationsPage } from '../src/pages/InvitationsPage';

const settleAll = async () => { for (let i = 0; i < 6; i++) await act(() => new Promise((r) => setTimeout(r, 0))); };
const text = () => document.body.textContent || '';
const child = { id: 'B', nickname: '合成 B', ageText: '1歲', role: 'CAREGIVER', scopes: ['CARE_READ', 'CARE_WRITE'], todayCareStatus: '今日照護中', latestEventText: '10:00 喝奶', todayRecordCount: 3, pendingHandoffCount: 0 };

describe('home', () => {
  it("shows the child's day from real counts, with nothing to do when nothing is pending", async () => {
    const calls = mockFetch((url) => url.endsWith('/summary')
      ? json({ total_records: 3, feed_count: 1, total_feed_amount_ml: 120, diaper_count: 2, sleep_segments: 0, total_sleep_minutes: 0 })
      : json({ children: [child], reminders: { supplyTasks: [], plannedPickups: [] } }));
    renderPage(<ChildrenPage />, { path: '/children', user: { id: 'u', grants: [{ childId: 'B', role: 'CAREGIVER' }] } });
    await settleAll();
    expect(calls.map((c) => c.url)).toContain('/api/children/B/summary');
    expect(screen.getByRole('heading', { name: '合成 B的今天' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /查看今日誌/ })).toBeInTheDocument();
    expect(text()).toMatch(/今天已記錄3 筆/);
    expect(text()).toMatch(/120 ml/);
    expect(text()).toMatch(/2次/);
    expect(text()).toMatch(/沒有待辦/);
    expect(text()).not.toMatch(/來接/);
    expect(text()).toMatch(/照護邀請/); // the caregiver invites the parents
    expect(text()).toMatch(/新增寶寶/);
  });

  it('the caregiver changes the name and clears the birthday', async () => {
    const calls = mockFetch((url, init) => url === '/api/children/B' ? json(init.method === 'PATCH' ? {} : { id: 'B', displayAlias: '合成 B', birthDate: '2025-03-01T00:00:00.000Z' })
      : url.endsWith('/summary') ? json({ total_records: 0 }) : json({ children: [child], reminders: { supplyTasks: [], plannedPickups: [] } }));
    renderPage(<ChildrenPage />, { path: '/children', user: { id: 'u', grants: [{ childId: 'B', role: 'CAREGIVER' }] } });
    await settleAll();
    fireEvent.click(screen.getByRole('button', { name: /寶寶資料/ }));
    await settleAll();
    const dialog = screen.getByRole('dialog');
    expect((within(dialog).getByLabelText(/生日/) as HTMLInputElement).value).toBe('2025-03-01');
    fireEvent.change(within(dialog).getByLabelText(/稱呼/), { target: { value: '小湯圓' } });
    fireEvent.change(within(dialog).getByLabelText(/生日/), { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '儲存' }));
    await settleAll();
    const patch = calls.find((c) => c.init.method === 'PATCH');
    expect(JSON.parse(String(patch?.init.body))).toEqual({ displayAlias: '小湯圓', birthDate: null });
  });

  it('parents see supply reminders, but neither invitations nor adding a child', async () => {
    mockFetch(() => json({ children: [{ ...child, role: 'GUARDIAN', scopes: ['CARE_READ'] }], reminders: { supplyTasks: [{ id: 't', childId: 'B', childName: '合成 B', itemName: '尿布', status: 'PENDING' }], plannedPickups: [] } }));
    renderPage(<ChildrenPage />, { path: '/children', user: { id: 'u', grants: [{ childId: 'B', role: 'GUARDIAN' }] } });
    await settleAll();
    expect(text()).toMatch(/請準備尿布/);
    expect(text()).not.toMatch(/照護邀請/);
    expect(text()).not.toMatch(/新增寶寶/);
  });

  it('someone with no child yet can add one as a caregiver', async () => {
    mockFetch(() => json({ children: [], reminders: { supplyTasks: [], plannedPickups: [] } }));
    renderPage(<ChildrenPage />, { path: '/children', user: { id: 'u', grants: [] } });
    await settleAll();
    expect(text()).toMatch(/保母新增寶寶後，會傳邀請連結給你/);
    expect(screen.getByRole('button', { name: '我是保母，新增寶寶' })).toBeInTheDocument();
  });
});

describe('invitations', () => {
  it('parents cannot create invitations', async () => {
    const calls = mockFetch(() => json([]));
    renderPage(<InvitationsPage />, { path: '/invitations', user: { id: 'u', grants: [{ childId: 'B', role: 'GUARDIAN' }] } });
    await settleAll();
    expect(text()).toMatch(/由保母邀請家長/);
    expect(screen.queryByRole('button', { name: /建立家長邀請/ })).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('a failed list load is shown as a failure', async () => {
    mockFetch(() => json({}, 500));
    renderPage(<InvitationsPage />, { path: '/invitations', user: { id: 'u', grants: [{ childId: 'B', childAlias: '合成 B', role: 'CAREGIVER' }] } });
    await settleAll();
    expect(text()).toMatch(/邀請載入失敗/);
    expect(text()).not.toMatch(/還沒有建立過邀請/);
  });

  it('the caregiver can remove a parent and void an unused link, each after a second yes', async () => {
    const calls = mockFetch((url) => url.endsWith('/parents')
      ? json([{ id: 'g1', code: 'abc123', role: 'GUARDIAN', since: '2026-11-01T00:00:00Z' }])
      : url.endsWith('/invitations') ? json([{ id: 'i1', status: 'PENDING', target_role: 'GUARDIAN', accepted_by: null, expires_at: '2999-01-01T00:00:00Z' }]) : json({}));
    renderPage(<InvitationsPage />, { path: '/invitations', user: { id: 'u', grants: [{ childId: 'B', childAlias: '合成 B', role: 'CAREGIVER' }] } });
    await settleAll();
    expect(text()).toMatch(/看得到合成 B的家長/);
    fireEvent.click(screen.getByRole('button', { name: '移除' }));
    expect(calls.some((c) => c.url.includes('/remove'))).toBe(false);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '移除' }));
    await settleAll();
    expect(calls.some((c) => c.url === '/api/children/B/parents/g1/remove')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '作廢這個連結' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '作廢' }));
    await settleAll();
    expect(calls.some((c) => c.url === '/api/invitations/i1/cancel')).toBe(true);
  });

  it('the caregiver sees an accepted parent invitation with the activation action', async () => {
    mockFetch(() => json([{ id: 'i1', status: 'ACCEPTED', target_role: 'GUARDIAN', accepted_by: 'user-abc123', expires_at: '2999-01-01T00:00:00Z' }]));
    renderPage(<InvitationsPage />, { path: '/invitations', user: { id: 'u', grants: [{ childId: 'B', childAlias: '合成 B', role: 'CAREGIVER' }] } });
    await settleAll();
    expect(text()).toMatch(/家長邀請/);
    expect(text()).toMatch(/待你啟用/);
    expect(text()).toMatch(/abc123/);
    expect(screen.getByRole('button', { name: /核對後啟用/ })).toBeInTheDocument();
  });
});
