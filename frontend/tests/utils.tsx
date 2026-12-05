import React, { useEffect } from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { vi } from 'vitest';

export const auth: { current: any } = { current: { user: null, login: () => {} } };

vi.mock('../src/auth/AuthContext', () => ({
  useAuth: () => auth.current,
  AuthProvider: ({ children }: any) => children,
}));

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

/** Replaces global fetch; the handler receives (url, init) and returns a Response. */
export function mockFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = typeof input === 'string' ? input : input.toString();
    calls.push({ url, init });
    return handler(url, init);
  });
  vi.stubGlobal('fetch', fn);
  return calls;
}

let navigateRef: ((to: string) => void) | null = null;
const NavigatorProbe = () => {
  const navigate = useNavigate();
  useEffect(() => { navigateRef = (to) => navigate(to); }, [navigate]);
  return null;
};
export const navigateTo = (to: string) => navigateRef?.(to);

export function renderPage(ui: React.ReactElement, { path = '/', user = null as any } = {}) {
  auth.current = { user, login: () => {}, loading: false, liffStatus: { isReady: true } };
  return render(
    <MemoryRouter initialEntries={[path]}>
      <NavigatorProbe />
      {ui}
    </MemoryRouter>,
  );
}
