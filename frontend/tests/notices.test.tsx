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
});
