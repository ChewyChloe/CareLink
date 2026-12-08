import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Outside the LINE app (a computer browser) the mini app SDK reports "not in the client".
vi.mock('../src/lib/liff/liff', () => ({
  liffService: {
    init: vi.fn(async () => ({ isReady: false, isLoggedIn: false, isInClient: false })),
    login: vi.fn(), logout: vi.fn(), getIDToken: vi.fn(() => null),
  },
}));
import { AuthProvider, useAuth } from '../src/auth/AuthContext';
import { liffService } from '../src/lib/liff/liff';

const Probe: React.FC = () => {
  const { login, error, loading } = useAuth();
  if (loading) return <p>loading</p>;
  return <><p role="alert">{error}</p><button onClick={login}>以 LINE 登入</button></>;
};

describe('logging in from a computer browser', () => {
  const assign = vi.fn();
  const realLocation = window.location;
  beforeEach(() => {
    global.fetch = vi.fn(async () => new Response('{}', { status: 401 })) as any;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, href: 'http://localhost/timeline?child_id=c1', pathname: '/timeline', search: '?child_id=c1', assign } });
  });
  afterEach(() => { Object.defineProperty(window, 'location', { configurable: true, value: realLocation }); assign.mockReset(); });

  it('sends the login button to LINE Login and back to the same page', async () => {
    render(<AuthProvider><Probe /></AuthProvider>);
    fireEvent.click(await screen.findByText('以 LINE 登入'));
    expect(assign).toHaveBeenCalledWith('/api/auth/line-web/start?next=%2Ftimeline%3Fchild_id%3Dc1');
    expect(liffService.login).not.toHaveBeenCalled();
  });

  it('says what went wrong when LINE Login came back without signing in', async () => {
    window.location.href = 'http://localhost/?login_error=web_login_off';
    const replace = vi.spyOn(window.history, 'replaceState').mockImplementation(() => undefined);
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('電腦登入還沒設定好'));
    expect(replace).toHaveBeenCalledWith(null, '', '/');
    replace.mockRestore();
  });
});
