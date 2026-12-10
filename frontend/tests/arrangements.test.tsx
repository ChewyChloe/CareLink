import { describe, expect, it } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { json, mockFetch, renderPage } from './utils';
import { ArrangementsPage, Arrangement } from '../src/pages/ArrangementsPage';

const settleAll = async () => { for (let i = 0; i < 6; i++) await act(() => new Promise((r) => setTimeout(r, 0))); };
const text = () => document.body.textContent || '';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

const row = (over: Partial<Arrangement>): Arrangement => ({
  id: 'a1', child_id: 'A', care_date: tomorrow, kind: 'TEMP', start_time: '08:00', end_time: '17:00', note: null, status: 'PENDING',
  requested_role: 'GUARDIAN', requested_by_me: false, response_note: null, summary: '', can_respond: false, can_cancel: false, lock_version: 1, ...over,
});

describe('托育安排', () => {
  it('the caregiver answers a parent\'s request, and can say why not', async () => {
    let items = [row({ can_respond: true, note: '要開會' }), row({ id: 'a2', kind: 'OVERTIME', start_time: null, end_time: '19:00', status: 'ACCEPTED' })];
    const calls = mockFetch((url, init) => {
      if (url === '/api/children/A/arrangements') return json(items);
      if (url === '/api/arrangements/a1/respond') {
        const b = JSON.parse(String(init.body));
        items = items.map((a) => (a.id === 'a1' ? { ...a, can_respond: false, status: b.decision === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED', response_note: b.note || null } : a));
        return json(items[0]);
      }
      return json({}, 404);
    });
    renderPage(<ArrangementsPage />, { path: '/arrangements', user: { id: 'u', grants: [{ childId: 'A', childAlias: '湯圓', role: 'CAREGIVER' }] } });
    await settleAll();
    const card = screen.getByRole('heading', { name: '等你回覆' }).parentElement!;
    expect(card.textContent).toMatch(new RegExp(`${md(tomorrow)}（.） 臨托`));
    expect(card.textContent).toMatch(/08:00–17:00/);
    expect(card.textContent).toMatch(/備註：要開會/);
    expect(text()).toMatch(/19:00 接/);
    expect(text()).toMatch(/說好了/);
    expect(text()).not.toMatch(/NT\$|元/);

    fireEvent.click(within(card).getByRole('button', { name: '這次沒辦法' }));
    fireEvent.change(screen.getByLabelText('想說的話（選填）'), { target: { value: '那天要回診' } });
    fireEvent.click(screen.getByRole('button', { name: '送出回覆' }));
    await settleAll();
    expect(JSON.parse(String(calls.find((c) => c.url.endsWith('/respond'))!.init.body))).toEqual({ decision: 'DECLINE', note: '那天要回診', lock_version: 1 });
    expect(screen.queryByRole('heading', { name: '等你回覆' })).toBeNull();
    expect(text()).toMatch(/保母這次沒辦法/);
    expect(text()).toMatch(/回覆：那天要回診/);
  });

  it('a parent asks for 延托 tomorrow; the day off is shown; their own request can be cancelled', async () => {
    let items: Arrangement[] = [];
    const calls = mockFetch((url, init) => {
      if (url === '/api/children/A/arrangements' && (init.method || 'GET') === 'GET') return json(items);
      if (url === '/api/children/A/arrangements') {
        const b = JSON.parse(String(init.body));
        const made = row({ id: 'n1', ...b, start_time: b.start_time ?? null, note: b.note ?? null, requested_by_me: true, can_cancel: true });
        items = [made];
        return json(made, 201);
      }
      if (url.startsWith('/api/calendar/days')) return json([{ date: tomorrow, holiday: true, source: 'CALENDAR', name: '行憲紀念日' }]);
      if (url === '/api/arrangements/n1/cancel') return json({ ...items[0], status: 'CANCELLED', can_cancel: false });
      return json({}, 404);
    });
    renderPage(<ArrangementsPage />, { path: '/arrangements', user: { id: 'u', grants: [{ childId: 'A', childAlias: '湯圓', role: 'GUARDIAN' }] } });
    await settleAll();
    expect(text()).toMatch(/還沒有安排/);
    fireEvent.click(screen.getByRole('button', { name: '提出安排' }));
    await settleAll();
    fireEvent.click(screen.getByRole('radio', { name: /明天/ }));
    expect(text()).toMatch(/是假日（行憲紀念日）/);
    fireEvent.change(screen.getByLabelText('預計幾點接'), { target: { value: '19:30' } });
    fireEvent.change(screen.getByLabelText('備註（選填）'), { target: { value: '要開會' } });
    fireEvent.click(screen.getByRole('button', { name: '送出，請保母確認' }));
    await settleAll();
    expect(JSON.parse(String(calls.find((c) => c.init.method === 'POST')!.init.body))).toEqual({ care_date: tomorrow, kind: 'OVERTIME', end_time: '19:30', note: '要開會' });
    expect(text()).toMatch(/等保母回覆/);
    expect(text()).toMatch(/你提出的/);

    fireEvent.click(screen.getByRole('button', { name: '取消這個安排' }));
    fireEvent.click(screen.getByRole('button', { name: '取消安排' }));
    await settleAll();
    expect(calls.some((c) => c.url === '/api/arrangements/n1/cancel')).toBe(true);
    expect(text()).toMatch(/已取消：/);
  });

  it('an agreed one can have its time changed; it goes back to the other side', async () => {
    const calls = mockFetch((url) => url === '/api/children/A/arrangements'
      ? json([row({ kind: 'OVERTIME', start_time: null, end_time: '19:00', status: 'ACCEPTED', can_cancel: true, can_change: true })])
      : url === '/api/arrangements/a1/change' ? json(row({ kind: 'OVERTIME', start_time: null, end_time: '18:30', status: 'PENDING', requested_by_me: true, can_cancel: true, can_change: true }))
      : json([]));
    renderPage(<ArrangementsPage />, { path: '/arrangements?child_id=A', user: { id: 'u', grants: [{ childId: 'A', childAlias: '湯圓', role: 'CAREGIVER' }] } });
    await settleAll();
    fireEvent.click(screen.getByRole('button', { name: '改時間' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: '送出新的時間' })).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('預計幾點接'), { target: { value: '18:30' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '送出新的時間' }));
    await settleAll();
    const sent = calls.find((c) => c.url === '/api/arrangements/a1/change');
    expect(JSON.parse(String(sent?.init.body))).toEqual({ start_time: null, end_time: '18:30', lock_version: 1 });
    expect(text()).toMatch(/18:30/);
  });

  it('switches between children', async () => {
    const calls = mockFetch(() => json([]));
    renderPage(<ArrangementsPage />, { path: '/arrangements?child_id=B', user: { id: 'u', grants: [{ childId: 'A', childAlias: '湯圓', role: 'CAREGIVER' }, { childId: 'B', childAlias: '湯包', role: 'CAREGIVER' }] } });
    await settleAll();
    expect(screen.getByRole('tab', { name: '湯包' })).toHaveAttribute('aria-selected', 'true');
    expect(calls.map((c) => c.url)).toContain('/api/children/B/arrangements');
  });
});
