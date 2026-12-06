import React from 'react';
import { describe, expect, it } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { json, mockFetch, renderPage } from './utils';
import { NewEntryPage } from '../src/pages/NewEntryPage';
import { ToastProvider } from '../src/components/ui';

const settle = async () => { for (let i = 0; i < 6; i++) await act(() => new Promise((r) => setTimeout(r, 0))); };
const user = { id: 'C', grants: [{ childId: 'B', childAlias: '合成 B', role: 'CAREGIVER' }] };

function setup(post: (body: any) => Response = () => json({ id: 'e1' })) {
  const posts: any[] = [];
  mockFetch((url, init) => {
    if (url === '/api/children') return json([{ id: 'A', displayAlias: '合成 A' }, { id: 'B', displayAlias: '合成 B' }]);
    if (url.endsWith('/summary')) return json({ total_records: 2, feed_count: 1, total_feed_amount_ml: 120 });
    if (url.endsWith('/events') && init.method === 'POST') { const b = JSON.parse(String(init.body)); posts.push({ url, body: b }); return post(b); }
    throw new Error('unexpected ' + url);
  });
  renderPage(<ToastProvider><NewEntryPage /></ToastProvider>, { path: '/entry?child_id=B', user });
  return posts;
}

describe('new entry', () => {
  it('records a feed for the selected child with the expected payload', async () => {
    const posts = setup();
    await settle();
    expect(screen.getByText('今天已記錄 2 筆')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /喝奶/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('radio', { name: '母乳' }));
    fireEvent.change(within(dialog).getByLabelText('時間'), { target: { value: '10:30' } });
    fireEvent.click(screen.getByRole('button', { name: /儲存紀錄/ }));
    await settle();
    expect(posts).toHaveLength(1);
    expect(posts[0].url).toBe('/api/children/B/events');
    expect(posts[0].body).toEqual({ event_type: 'FEED', occurred_at: '10:30', payload: { milk_type: 'BREAST_MILK', amount: 150, unit: 'ml' }, client_ref: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('medication needs a name and dosage; nothing is pre-filled', async () => {
    const posts = setup();
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /用藥/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('藥品名稱')).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: /儲存紀錄/ }));
    await settle();
    expect(posts).toHaveLength(0);
    expect(within(dialog).getByText('請填寫藥品名稱')).toBeInTheDocument();
  });

  it('a failed save keeps the sheet open with the values', async () => {
    setup(() => json({ message: 'payload invalid' }, 400));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /叮嚀/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('內容'), { target: { value: '今天很開心' } });
    fireEvent.click(screen.getByRole('button', { name: /儲存紀錄/ }));
    await settle();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('內容')).toHaveValue('今天很開心');
    expect(within(dialog).getByText(/還沒儲存/)).toBeInTheDocument();
  });
});

describe('deep link', () => {
  it('?tab=growth opens the growth form', async () => {
    const { mockFetch, json, renderPage } = await import('./utils');
    const { NewEntryPage } = await import('../src/pages/NewEntryPage');
    const { screen, waitFor } = await import('@testing-library/react');
    mockFetch((url) => json(url === '/api/children' ? [{ id: 'B', displayAlias: '合成 B' }] : { total_records: 0 }));
    renderPage(<NewEntryPage />, { path: '/entry?child_id=B&tab=growth', user: { id: 'u', grants: [{ childId: 'B', role: 'CAREGIVER', scopes: ['CARE_WRITE'] }] } });
    await waitFor(() => expect(screen.getByRole('dialog').textContent).toMatch(/頭圍/));
  });

  it('typing a sentence fills in records to check; only the kept ones are saved, in the usual shape', async () => {
    const posts: any[] = [];
    const fills: any[] = [];
    mockFetch((url, init) => {
      if (url === '/api/children') return json([{ id: 'B', displayAlias: '合成 B' }]);
      if (url.endsWith('/summary')) return json({ total_records: 0 });
      if (url.endsWith('/ai-fill')) {
        fills.push(JSON.parse(String(init.body)));
        return json({
          transcript: '11:40喝150，13:10睡著，換尿布',
          entries: [
            { event_type: 'FEED', occurred_at: '2026-12-06T03:40:00.000Z', temporal_status: 'ACTUAL', payload: { milk_type: 'FORMULA', unit: 'ml', amount: 150 }, needs: [], heard: '11:40喝150' },
            { event_type: 'SLEEP_START', occurred_at: '2026-12-06T05:10:00.000Z', temporal_status: 'ACTUAL', payload: {}, needs: [], heard: '13:10睡著' },
            { event_type: 'MEAL', occurred_at: null, temporal_status: 'ACTUAL', payload: { meal_type: '午餐', description: '', completion: 'UNKNOWN' }, needs: ['time', 'description'], heard: '吃了' },
          ],
          manual: ['DIAPER'],
        });
      }
      if (url.endsWith('/events') && init.method === 'POST') { posts.push(JSON.parse(String(init.body))); return json({ id: `e${posts.length}` }); }
      throw new Error('unexpected ' + url);
    });
    renderPage(<ToastProvider><NewEntryPage /></ToastProvider>, { path: '/entry', user });
    await settle();
    fireEvent.change(screen.getByLabelText('用打字記錄'), { target: { value: '11:40喝150，13:10睡著，換尿布' } });
    fireEvent.click(screen.getByRole('button', { name: '整理' }));
    await settle();
    expect(fills).toEqual([{ text: '11:40喝150，13:10睡著，換尿布' }]);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/你寫的內容/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '尿布' })).toBeInTheDocument();
    // The meal lacks a time and a dish: nothing can be saved until it is filled in or left out.
    expect(within(dialog).getByRole('button', { name: '記錄這 3 筆' })).toBeDisabled();
    const keep = within(dialog).getAllByRole('checkbox');
    fireEvent.click(keep[2]);
    fireEvent.change(within(dialog).getByLabelText('喝奶紀錄的時間'), { target: { value: '11:45' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '記錄這 2 筆' }));
    await settle();
    expect(posts).toEqual([
      { event_type: 'FEED', occurred_at: '2026-12-06T11:45:00+08:00', payload: { milk_type: 'FORMULA', unit: 'ml', amount: 150 }, client_ref: expect.any(String) },
      { event_type: 'SLEEP_START', occurred_at: '2026-12-06T13:10:00+08:00', payload: {}, client_ref: expect.any(String) },
    ]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
