import { describe, expect, it } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { json, mockFetch, renderPage } from './utils';
import { NoticesPage } from '../src/pages/NoticesPage';

const settleAll = async () => { for (let i = 0; i < 6; i++) await act(() => new Promise((r) => setTimeout(r, 0))); };

const kinds = (on: string[]) => ({
  kinds: [
    { key: 'FEED', label: '喝奶', on: on.includes('FEED') },
    { key: 'TEMPERATURE', label: '體溫', on: on.includes('TEMPERATURE'), hint: '37.5 度以上才通知' },
    { key: 'HEALTH', label: '生病受傷', on: on.includes('HEALTH') },
  ],
});

describe('notice settings', () => {
  it('shows what is sent at once and turns milk on', async () => {
    const calls = mockFetch((url, init) => {
      if (init?.method === 'PUT') return json(kinds(['FEED', 'TEMPERATURE', 'HEALTH']));
      return json(kinds(['TEMPERATURE', 'HEALTH']));
    });
    renderPage(<NoticesPage />, { path: '/notices', user: { id: 'u', grants: [{ childId: 'A', childAlias: '湯圓', role: 'GUARDIAN' }] } });
    await settleAll();
    const milk = screen.getByRole('switch', { name: /喝奶/ });
    expect(milk).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('switch', { name: /體溫/ })).toHaveAttribute('aria-checked', 'true');
    expect(document.body.textContent).toMatch(/37.5 度以上才通知/);
    fireEvent.click(milk);
    await settleAll();
    const put = calls.find((c) => c.init?.method === 'PUT');
    expect(put?.url).toBe('/api/children/A/notice-settings');
    expect(JSON.parse(String(put?.init?.body))).toEqual({ key: 'FEED', on: true });
    expect(screen.getByRole('switch', { name: /喝奶/ })).toHaveAttribute('aria-checked', 'true');
  });

  it('puts the switch back when the change is not saved', async () => {
    mockFetch((url, init) => (init?.method === 'PUT' ? json({ message: '沒有這個孩子的照護權限' }, 403) : json(kinds(['HEALTH']))));
    renderPage(<NoticesPage />, { path: '/notices', user: { id: 'u', grants: [{ childId: 'A', childAlias: '湯圓', role: 'CAREGIVER' }] } });
    await settleAll();
    fireEvent.click(screen.getByRole('switch', { name: /喝奶/ }));
    await settleAll();
    expect(screen.getByRole('switch', { name: /喝奶/ })).toHaveAttribute('aria-checked', 'false');
    expect(document.body.textContent).toMatch(/沒有改成/);
  });

  it('asks before fever notices are turned off, and keeps them on when asked to', async () => {
    const calls = mockFetch((url, init) => (init?.method === 'PUT' ? json(kinds(['HEALTH'])) : json(kinds(['TEMPERATURE', 'HEALTH']))));
    renderPage(<NoticesPage />, { path: '/notices', user: { id: 'u', grants: [{ childId: 'A', childAlias: '湯圓', role: 'GUARDIAN' }] } });
    await settleAll();
    fireEvent.click(screen.getByRole('switch', { name: /體溫/ }));
    await settleAll();
    expect(document.body.textContent).toMatch(/確定不馬上通知體溫？/);
    fireEvent.click(screen.getByRole('button', { name: '保持馬上通知' }));
    await settleAll();
    expect(calls.some((c) => c.init?.method === 'PUT')).toBe(false);
    expect(screen.getByRole('switch', { name: /體溫/ })).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(screen.getByRole('switch', { name: /體溫/ }));
    await settleAll();
    fireEvent.click(screen.getByRole('button', { name: '確定關掉' }));
    await settleAll();
    expect(JSON.parse(String(calls.find((c) => c.init?.method === 'PUT')?.init?.body))).toEqual({ key: 'TEMPERATURE', on: false });
    expect(screen.getByRole('status')).toHaveTextContent('已改好：體溫改到每日摘要');
  });

  it('turns milk off without asking', async () => {
    const calls = mockFetch((url, init) => (init?.method === 'PUT' ? json(kinds(['HEALTH'])) : json(kinds(['FEED', 'HEALTH']))));
    renderPage(<NoticesPage />, { path: '/notices', user: { id: 'u', grants: [{ childId: 'A', childAlias: '湯圓', role: 'GUARDIAN' }] } });
    await settleAll();
    fireEvent.click(screen.getByRole('switch', { name: /喝奶/ }));
    await settleAll();
    expect(calls.some((c) => c.init?.method === 'PUT')).toBe(true);
    expect(screen.getByRole('status')).toHaveTextContent('已改好：喝奶改到每日摘要');
  });
});
