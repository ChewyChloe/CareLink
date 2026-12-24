import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { auth, json, mockFetch } from './utils';
import { AppRoutes } from '../src/App';

describe('the app in a computer browser, where LIFF is not used', () => {
  const liffStatus = { isReady: false, isLoggedIn: false, isInClient: false };
  it('offers the login button', () => {
    auth.current = { user: null, login: () => {}, loading: false, liffStatus };
    render(<AppRoutes />);
    expect(screen.getByRole('button', { name: '以 LINE 登入' })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/初始化失敗/);
  });
  it('shows the app once signed in', () => {
    mockFetch(() => json({ children: [] }));
    auth.current = { user: { id: 'u', grants: [] }, login: () => {}, loading: false, liffStatus };
    render(<AppRoutes />);
    expect(document.body.textContent).not.toMatch(/初始化失敗|請以 LINE 帳號登入/);
  });
});
