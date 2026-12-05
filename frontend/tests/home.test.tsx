import { describe, expect, it } from 'vitest';
import { act, screen } from '@testing-library/react';
import { json, mockFetch, renderPage } from './utils';
import { ChildrenPage } from '../src/pages/ChildrenPage';
import { InvitationsPage } from '../src/pages/InvitationsPage';

const settleAll = async () => { for (let i = 0; i < 6; i++) await act(() => new Promise((r) => setTimeout(r, 0))); };
const text = () => document.body.textContent || '';
const child = { id: 'B', nickname: '合成 B', ageText: '1歲', role: 'CAREGIVER', scopes: ['CARE_READ', 'CARE_WRITE'], todayCareStatus: '今日照護中', latestEventText: '10:00 喝奶', todayRecordCount: 3, pendingHandoffCount: 0 };

describe('home', () => {
  it('shortcuts carry child_id and empty reminders stay a quiet line', async () => {
    mockFetch(() => json({ children: [child], reminders: { supplyTasks: [], plannedPickups: [] } }));
    renderPage(<ChildrenPage />, { path: '/children', user: { id: 'u', grants: [{ childId: 'B', role: 'CAREGIVER' }] } });
    await settleAll();
    expect(screen.getByRole('button', { name: /看今天的日誌/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /記一筆/ })).toBeInTheDocument();
    expect(text()).toMatch(/今天沒有備品或接送提醒/);
    expect(text()).not.toMatch(/今日提醒/);
    expect(text()).not.toMatch(/照護邀請/); // guardian-only entry
  });

  it('read-only guardians get no 新增紀錄 shortcut but see invitations and reminders', async () => {
    mockFetch(() => json({ children: [{ ...child, role: 'GUARDIAN', scopes: ['CARE_READ'] }], reminders: { supplyTasks: [{ id: 't', childId: 'B', childName: '合成 B', itemName: '尿布', status: 'PENDING' }], plannedPickups: [] } }));
    renderPage(<ChildrenPage />, { path: '/children', user: { id: 'u', grants: [{ childId: 'B', role: 'GUARDIAN' }] } });
    await settleAll();
    expect(screen.queryByRole('button', { name: /記一筆/ })).toBeNull();
    expect(text()).toMatch(/今日提醒/);
    expect(text()).toMatch(/尿布/);
    expect(text()).toMatch(/照護邀請/);
  });
});

describe('invitations', () => {
  it('caregivers cannot create invitations', async () => {
    const calls = mockFetch(() => json([]));
    renderPage(<InvitationsPage />, { path: '/invitations', user: { id: 'u', grants: [{ childId: 'B', role: 'CAREGIVER' }] } });
    await settleAll();
    expect(text()).toMatch(/只有家長可以邀請保母/);
    expect(screen.queryByRole('button', { name: /建立保母邀請/ })).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('a failed list load is shown as a failure', async () => {
    mockFetch(() => json({}, 500));
    renderPage(<InvitationsPage />, { path: '/invitations', user: { id: 'u', grants: [{ childId: 'B', childAlias: '合成 B', role: 'GUARDIAN' }] } });
    await settleAll();
    expect(text()).toMatch(/邀請載入失敗/);
    expect(text()).not.toMatch(/還沒有建立過邀請/);
  });

  it('guardian sees accepted invitation with activation action', async () => {
    mockFetch(() => json([{ id: 'i1', status: 'ACCEPTED', target_role: 'CAREGIVER', accepted_by: 'user-abc123', expires_at: '2999-01-01T00:00:00Z' }]));
    renderPage(<InvitationsPage />, { path: '/invitations', user: { id: 'u', grants: [{ childId: 'B', childAlias: '合成 B', role: 'GUARDIAN' }] } });
    await settleAll();
    expect(text()).toMatch(/待你啟用/);
    expect(text()).toMatch(/abc123/);
    expect(screen.getByRole('button', { name: /核對後啟用/ })).toBeInTheDocument();
  });
});
