import React from 'react';
import { describe, expect, it } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { json, mockFetch, renderPage } from './utils';
import { RatePlanPage } from '../src/pages/RatePlanPage';
import { TimelinePage } from '../src/pages/TimelinePage';
import { NewEntryPage } from '../src/pages/NewEntryPage';
import { ToastProvider } from '../src/components/ui';
import { RATE_TEMPLATES_FOR_TESTS } from './rate-templates';

const settle = async () => { for (let i = 0; i < 8; i++) await act(() => new Promise((r) => setTimeout(r, 0))); };
const text = () => document.body.textContent || '';
const pick = (input: HTMLElement, n = 1) =>
  fireEvent.change(input, { target: { files: Array.from({ length: n }, (_, i) => new File([new Uint8Array([0xff, 0xd8, 0xff, i])], `p${i}.jpg`, { type: 'image/jpeg' })) } });

const caregiver = { id: 'c', grants: [{ childId: 'A', childAlias: '湯圓', role: 'CAREGIVER', scopes: ['CARE_READ', 'CARE_WRITE'] }] };
const mom = { id: 'm', grants: [{ childId: 'A', childAlias: '湯圓', role: 'GUARDIAN', scopes: ['CARE_READ'] }] };
const plan = (over = {}) => ({ plan: RATE_TEMPLATES_FOR_TESTS.NEW_BABY, template: 'NEW_BABY', parent_checked_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', can_edit: true, can_check: false, templates: RATE_TEMPLATES_FOR_TESTS, ...over });

describe('契約照片', () => {
  it('the caregiver adds pages; the page then says the parent has to check again', async () => {
    let photos: Array<{ id: string; created_at: string }> = [];
    const uploads: string[] = [];
    mockFetch((url, init) => {
      if (url === '/api/children/A/rate-plan') return json(plan());
      if (url === '/api/children/A/contract-photos' && init.method === 'POST') {
        expect(init.body).toBeInstanceOf(FormData);
        expect((init.body as FormData).get('photo')).toBeTruthy();
        uploads.push(url);
        photos = [...photos, { id: `p${photos.length + 1}`, created_at: '2026-12-06T00:00:00Z' }];
        return json({ photos, can_edit: true, enabled: true });
      }
      if (url === '/api/children/A/contract-photos') return json({ photos, can_edit: true, enabled: true });
      throw new Error('unexpected ' + url);
    });
    renderPage(<ToastProvider><RatePlanPage /></ToastProvider>, { path: '/billing/plan', user: caregiver });
    await settle();
    expect(text()).toMatch(/家長 .* 核對過/);
    pick(screen.getByLabelText('加契約照片'), 2);
    await settle();
    expect(uploads).toHaveLength(2);
    const list = screen.getByRole('list', { name: '契約照片' });
    expect(Array.from(list.querySelectorAll('img')).map((i) => i.getAttribute('src'))).toEqual(['/api/photos/p1', '/api/photos/p2']);
    expect(text()).toMatch(/家長還沒核對/);
  });

  it('a parent looks at the pages large while checking, and cannot change them', async () => {
    mockFetch((url) => {
      if (url === '/api/children/A/rate-plan') return json(plan({ can_edit: false, can_check: true, parent_checked_at: null }));
      if (url === '/api/children/A/contract-photos') return json({ photos: [{ id: 'p1', created_at: 'x' }, { id: 'p2', created_at: 'x' }], can_edit: false, enabled: true });
      throw new Error('unexpected ' + url);
    });
    renderPage(<ToastProvider><RatePlanPage /></ToastProvider>, { path: '/billing/plan', user: mom });
    await settle();
    expect(screen.queryByLabelText('加契約照片')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '契約照片第 2 張，放大看' }));
    const big = screen.getByRole('dialog', { name: '契約照片第 2 張' });
    expect(within(big).getByRole('img', { name: '契約照片第 2 張' })).toHaveAttribute('src', '/api/photos/p2');
    expect(within(big).queryByRole('button', { name: '刪除這張' })).toBeNull();
    fireEvent.click(within(big).getByRole('button', { name: '上一張' }));
    expect(screen.getByRole('dialog', { name: '契約照片第 1 張' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '關閉' }));
    expect(screen.getByRole('button', { name: '和紙本契約一樣' })).toBeInTheDocument();
  });
});

describe('紀錄照片', () => {
  it('a record in the journal shows its photos and takes more', async () => {
    let photos = ['p1'];
    const uploads: string[] = [];
    const grants = caregiver.grants;
    mockFetch((url, init) => {
      if (url === '/api/me') return json({ grants });
      if (url.includes('/timeline?')) return json({ items: [{ event_id: 'e1', revision_no: 1, event_type: 'ACTIVITY', temporal_status: 'ACTUAL', status: 'RECORDED', occurred_at: '2026-10-08T10:00:00+08:00', payload: { activity: '共讀' }, photos }], parent_read_status: { viewed: false } });
      if (url.includes('/summary?')) return json({ total_records: 1 });
      if (url.endsWith('/instructions')) return json([]);
      if (url === '/api/care-events/e1/photos' && init.method === 'POST') { uploads.push(url); photos = [...photos, 'p2']; return json({ id: 'p2', photos }); }
      throw new Error('unexpected ' + url);
    });
    renderPage(<ToastProvider><TimelinePage /></ToastProvider>, { path: '/timeline?child_id=A&date=2026-10-08', user: { id: 'c', grants } });
    await settle();
    expect(screen.getByRole('button', { name: /活動.*1 張照片/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /活動/ }));
    expect(screen.getByRole('button', { name: '這筆紀錄的照片第 1 張，放大看' })).toBeInTheDocument();
    pick(screen.getByLabelText('加這筆紀錄的照片'));
    await settle();
    expect(uploads).toEqual(['/api/care-events/e1/photos']);
    expect(screen.getByRole('button', { name: /活動.*2 張照片/ })).toBeInTheDocument();
  });

  it('photos chosen while recording are sent once the record is saved', async () => {
    const order: string[] = [];
    mockFetch((url, init) => {
      if (url === '/api/children') return json([{ id: 'A', displayAlias: '湯圓' }]);
      if (url.endsWith('/summary')) return json({ total_records: 0 });
      if (url.endsWith('/events') && init.method === 'POST') { order.push('record'); return json({ event_id: 'e9' }); }
      if (url === '/api/care-events/e9/photos') { order.push('photo'); return json({ id: 'x', photos: ['x'] }); }
      throw new Error('unexpected ' + url);
    });
    renderPage(<ToastProvider><NewEntryPage /></ToastProvider>, { path: '/entry?child_id=A', user: caregiver });
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /喝奶/ }));
    const dialog = screen.getByRole('dialog');
    pick(within(dialog).getByLabelText('選照片'), 2);
    expect(within(dialog).getAllByRole('button', { name: /拿掉第/ })).toHaveLength(2);
    fireEvent.click(within(dialog).getByRole('button', { name: '拿掉第 2 張' }));
    fireEvent.click(screen.getByRole('button', { name: /儲存紀錄/ }));
    await settle();
    expect(order).toEqual(['record', 'photo']);
    expect(text()).toMatch(/已記錄湯圓的喝奶和 1 張照片/);
  });
});
