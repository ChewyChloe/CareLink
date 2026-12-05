import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { auth } from './utils';
import { confirmedSummary } from '../src/lib/confirmed-summary';
import { INVITATION_TOKEN_KEY, rememberInvitationToken } from '../src/lib/invitation-token';

const { sdk } = vi.hoisted(() => ({ sdk: {} as any }));
vi.mock('@line/liff', () => ({ default: new Proxy({}, { get: (_t, k) => sdk[k] }) }));

describe('LIFF service', () => {
  async function service(init: () => Promise<void>, extra: Record<string, unknown> = {}) {
    Object.assign(sdk, { init, isLoggedIn: () => true, isInClient: () => true, login: () => {} }, extra);
    vi.stubEnv('VITE_LIFF_ID', '2011632269-xjYdlBwl');
    vi.resetModules();
    return (await import('../src/lib/liff/liff')).liffService;
  }
  beforeEach(() => { for (const k of Object.keys(sdk)) delete sdk[k]; });

  it('concurrent initialization and later consumers call SDK once', async () => {
    let calls = 0; let finish: () => void = () => {};
    const pending = new Promise<void>((r) => { finish = r; });
    const s = await service(() => { calls++; return pending; });
    const first = s.init(); const second = s.init();
    expect(calls).toBe(1);
    finish();
    expect((await first).isReady).toBe(true);
    expect((await second).isReady).toBe(true);
    await s.init();
    expect(calls).toBe(1);
  });

  it('failed SDK initialization does not automatically retry', async () => {
    let calls = 0;
    const s = await service(() => { calls++; return Promise.reject(new Error('init failed')); });
    expect((await s.init()).isReady).toBe(false);
    expect((await s.init()).error).toBe('init failed');
    expect(calls).toBe(1);
  });

  it('login does not redirect inside LINE or when already logged in', async () => {
    let calls = 0;
    const s = await service(async () => {}, { login: () => calls++ });
    await s.init(); s.login();
    expect(calls).toBe(0);
  });

  it('external logged-out browser can explicitly log in', async () => {
    let calls = 0;
    const s = await service(async () => {}, { isLoggedIn: () => false, isInClient: () => false, login: () => calls++ });
    await s.init(); s.login();
    expect(calls).toBe(1);
  });
});

describe('router gating', () => {
  vi.mock('../src/components/Navigation', () => ({ Navigation: () => <nav data-testid="app-nav" /> }));
  it.each([
    ['initializing', { loading: true, liffStatus: null }, false],
    ['failed', { loading: false, liffStatus: { isReady: false, error: 'failed' } }, false],
    ['session pending', { loading: true, liffStatus: { isReady: true } }, false],
    ['ready', { user: { id: 'synthetic', grants: [] }, loading: false, liffStatus: { isReady: true } }, true],
  ])('router mounted while %s → %s', async (_name, state, expected) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
    auth.current = { login: () => {}, ...state };
    const { AppRoutes } = await import('../src/App');
    const { queryByTestId } = render(<AppRoutes />);
    expect(Boolean(queryByTestId('app-nav'))).toBe(expected);
  });
});

describe('pure helpers', () => {
  it('confirmed summaries never invent sleep, meal or health judgments', () => {
    const empty = confirmedSummary([], '2026-10-08');
    expect(empty.total_records).toBe(0);
    expect(empty.total_sleep_minutes).toBe(0);
    expect(empty.latest_temperature).toBeNull();
    const feed = confirmedSummary([{ event_type: 'FEED', status: 'RECORDED', temporal_status: 'ACTUAL', occurred_at: '2026-10-08T10:00:00+08:00', payload: { amount_ml: 150 } }] as any, '2026-10-08');
    expect(feed.total_feed_amount_ml).toBe(150);
    expect(feed.total_sleep_minutes).toBe(0);
    expect(feed.latest_temperature).toBeNull();
    expect(Object.hasOwn(feed, 'health_judgment')).toBe(false);
  });

  it('valid invitation token survives LIFF callback; invalid values are not stored', () => {
    const saved = new Map<string, string>();
    const storage = { setItem: (k: string, v: string) => saved.set(k, v) } as any;
    const token = 'a'.repeat(64);
    rememberInvitationToken('?token=' + token, storage);
    rememberInvitationToken('?code=synthetic-callback', storage);
    expect(saved.get(INVITATION_TOKEN_KEY)).toBe(token);
    rememberInvitationToken('?token=malformed', storage);
    expect(saved.size).toBe(1);
  });
});
