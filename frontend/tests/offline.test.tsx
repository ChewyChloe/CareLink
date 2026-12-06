import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../src/lib/api';
import { flushPending, pendingRecords, saveRecord } from '../src/lib/outbox';
import { useApi } from '../src/lib/useApi';

const ok = (body: unknown = {}) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const rec = { userId: 'u1', childId: 'c1', childName: '小安', label: '喝奶', body: { event_type: 'FEED' } };

afterEach(() => vi.unstubAllGlobals());

describe('saving without a connection', () => {
  it('keeps the record on the phone and sends it later with the same client_ref', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetch);
    expect(await saveRecord(rec)).toBe('queued');
    expect(pendingRecords()).toHaveLength(1);
    const firstRef = JSON.parse(fetch.mock.calls[0][1].body).client_ref;

    fetch.mockReset().mockResolvedValue(ok());
    expect(await flushPending('u1')).toEqual({ sent: 1, failed: 0 });
    expect(pendingRecords()).toHaveLength(0);
    expect(JSON.parse(fetch.mock.calls[0][1].body).client_ref).toBe(firstRef);
  });

  it('queues a new record behind older ones so they arrive in order', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await saveRecord(rec);
    const fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetch);
    expect(await saveRecord({ ...rec, label: '換尿布' })).toBe('queued');
    expect(pendingRecords().map((p) => p.label)).toEqual(['喝奶', '換尿布']);
  });

  it('marks a record the server refuses and keeps the rest waiting on a server error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await saveRecord(rec);
    await saveRecord({ ...rec, label: '體溫' });
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: '時間不能在未來' }), { status: 400 }))
      .mockResolvedValueOnce(new Response('{}', { status: 503 })));
    const r = await flushPending('u1');
    expect(r).toEqual({ sent: 0, failed: 1 });
    expect(pendingRecords()[0].error).toBe('時間不能在未來');
    expect(pendingRecords()[1].error).toBeUndefined();
  });

  it('throws when the server refuses a record sent with signal', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: '請填寫奶量' }), { status: 400 })));
    await expect(saveRecord(rec)).rejects.toBeInstanceOf(ApiError);
    expect(pendingRecords()).toHaveLength(0);
  });
});

describe('a hanging connection', () => {
  it('gives up after the timeout and says it is a connection problem', async () => {
    vi.stubGlobal('fetch', vi.fn((_u: string, init: RequestInit) => new Promise((_r, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    })));
    const e = await api('/api/x', { timeoutMs: 20, retries: 0 }).catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e.offline).toBe(true);
  });
});

describe('showing the last data while offline', () => {
  const Show: React.FC = () => {
    const s = useApi<{ name: string }>('/api/children/c1/summary');
    return <p>{s.data?.name || (s.error ? `錯誤：${s.error.message}` : '載入中')}{s.stale ? '（舊資料）' : ''}</p>;
  };

  it('shows the cached answer marked as old when the network is gone', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok({ name: '小安' })));
    const first = render(<Show />);
    await screen.findByText('小安');
    first.unmount();

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    render(<Show />);
    expect(screen.getByText(/小安/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('小安（舊資料）')).toBeInTheDocument(), { timeout: 4000 });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok({ name: '小安' })));
    await act(async () => { window.dispatchEvent(new Event('online')); });
    await waitFor(() => expect(screen.getByText('小安')).toBeInTheDocument());
  });
});
