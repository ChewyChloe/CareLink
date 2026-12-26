import React from 'react';
import { describe, expect, it } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { json, mockFetch, renderPage } from './utils';
import { ReportsPage } from '../src/pages/ReportsPage';
import { DevelopmentPage, summaryText } from '../src/pages/DevelopmentPage';
import { FoodsPage } from '../src/pages/FoodsPage';
import { MedicationPage, doseTimes } from '../src/pages/MedicationPage';
import { VisitPackPage } from '../src/pages/VisitPackPage';
import { LedgerPage } from '../src/pages/LedgerPage';

const settle = async () => { for (let i = 0; i < 6; i++) await act(() => new Promise((r) => setTimeout(r, 0))); };
const text = () => document.body.textContent || '';
const user = (role: string) => ({ id: 'u', grants: [{ childId: 'A', childAlias: '小安', role }] });
const body = (c?: { init: RequestInit }) => JSON.parse(String(c?.init.body));

describe('reports: diapers, growth and trends', () => {
  const overview = { children: [{ id: 'A', nickname: '小安', ageText: '1歲' }] };
  const thisMonth = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit' }).format(new Date());
  const report = {
    month: thisMonth, attendance_days: 2, total_records: 6, milk_total_count: 0, milk_total_volume_ml: 0, nap_average_minutes: 0, milk_trend: [], sleep_trend: [],
    diaper_trend: [{ date: `${thisMonth}-01`, diapers: 5, bowels: 1 }, { date: `${thisMonth}-02`, diapers: 4, bowels: 0 }],
    growth_measurements: [
      { date: '9/2', occurred_at: '2026-09-02T01:00:00Z', height_cm: 78.5, weight_kg: 10.2 },
      { date: '7/2', occurred_at: '2026-07-02T01:00:00Z', height_cm: 75, weight_kg: null },
    ],
  };
  const trends = { status: 'READY', days: 14, days_needed: 5, usual: {}, items: [{ metric: 'MILK', title: '奶量連兩天比平常少', detail: '12/20 300 ml' }] };

  it('charts diapers, bowels and height, and says what differs from usual', async () => {
    mockFetch((url) => json(url.includes('/trends') ? trends : url.includes('/reports') ? report : overview));
    renderPage(<ReportsPage />, { path: '/reports?child_id=A', user: user('GUARDIAN') });
    await settle();
    expect(screen.getByLabelText(/月每天換尿布/)).toBeTruthy();
    expect(text()).toMatch(/1天有排便/);
    const height = screen.getByLabelText('身高變化');
    expect(height.textContent).toMatch(/78\.5 cm/);
    fireEvent.click(within(height).getByRole('button', { name: /2026\/7\/2 75 cm/ }));
    expect(height.textContent).toMatch(/^75 cm/);
    // One weight only: a line needs two.
    expect(screen.queryByLabelText('體重變化')).toBeNull();
    expect(text()).toMatch(/這幾天和平常不太一樣.*奶量連兩天比平常少/);
  });

  it('still shows the month when the trends or the diaper days are missing', async () => {
    const { diaper_trend: _, ...old } = report;
    mockFetch((url) => (url.includes('/trends') ? json({}, 500) : json(url.includes('/reports') ? old : overview)));
    renderPage(<ReportsPage />, { path: '/reports?child_id=A', user: user('GUARDIAN') });
    await settle();
    expect(text()).toMatch(/這個月沒有換尿布紀錄/);
    expect(text()).not.toMatch(/這幾天和平常/);
  });
});

describe('發展小問題', () => {
  const q = { key: 'wave', area: '人際', text: '會揮手說再見嗎', caregiver: 'YES', parent: null };
  const dev = { side: 'PARENT', months: 13, stage: { stage: 2, window: '10 個月到 1 歲半', questions: [q] }, next: null, earlier: [], disclaimer: '不是診斷', bring: '健保卡', answers: { YES: '會了', NOT_YET: '還沒', UNSURE: '沒注意到' } };

  it('a parent answers for home and sees what the caregiver answered', async () => {
    const calls = mockFetch((_u, init) => json(init.method === 'PUT' ? { ...dev, stage: { ...dev.stage, questions: [{ ...q, parent: 'NOT_YET' }] } } : dev));
    renderPage(<DevelopmentPage />, { path: '/development', user: user('GUARDIAN') });
    await settle();
    expect(text()).toMatch(/小安 1 歲 1 個月/);
    expect(text()).toMatch(/在家的時候/);
    expect(text()).toMatch(/保母：會了/);
    fireEvent.click(screen.getByText('還沒'));
    await settle();
    expect(body(calls.find((c) => c.init.method === 'PUT'))).toEqual({ stage: 2, question: 'wave', answer: 'NOT_YET' });
    expect(text()).toMatch(/已全部填寫/);
  });

  it('the summary carries both answers and says it is not a diagnosis', () => {
    expect(summaryText('小安', 13, dev.stage as any, dev as any)).toBe('小安的發展觀察（10 個月到 1 歲半），目前 1 歲 1 個月\n1. 會揮手說再見嗎\n   保母：會了　家長：未填寫\n不是診斷');
  });
});

describe('副食品試吃', () => {
  const foods = [
    { food: '蛋', first_on: '2026-12-10', last_on: '2026-12-10', times: 1, allergen: true, status: 'WATCH', reaction: { on: '2026-12-11', text: '臉上有紅疹' }, marked: null },
    { food: '南瓜', first_on: '2026-12-01', last_on: '2026-12-09', times: 4, allergen: false, status: 'TRIED', reaction: null, marked: null },
  ];
  it('lists what to watch with the reaction written down, and saves a mark', async () => {
    const calls = mockFetch(() => json({ foods }));
    renderPage(<FoodsPage />, { path: '/foods', user: user('CAREGIVER') });
    await settle();
    expect(screen.getByLabelText('留意').textContent).toMatch(/12\/11 記了「臉上有紅疹」/);
    expect(screen.getByLabelText('吃過沒事').textContent).toMatch(/南瓜4 次/);
    fireEvent.click(screen.getByRole('button', { name: /蛋/ }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toMatch(/常見的過敏原/);
    fireEvent.click(within(dialog).getByText('先不要吃'));
    fireEvent.click(within(dialog).getByRole('button', { name: '儲存' }));
    await settle();
    expect(body(calls.find((c) => c.init.method === 'PUT'))).toEqual({ food: '蛋', status: 'AVOID' });
  });
});

describe('餵藥單', () => {
  const order = { id: 'o1', medicine_name: '退燒藥水', dosage_text: '4 ml', note: '飯後', due_at: '2026-12-24T04:00:00Z', status: 'SEEN', seen_at: null, done_at: null, skip_reason: null };

  it('the caregiver checks name, medicine, dose and time again before reporting', async () => {
    const calls = mockFetch((_u, init) => json(init.method === 'POST' ? { message: '記好了' } : { side: 'CAREGIVER', orders: [order] }));
    renderPage(<MedicationPage />, { path: '/medication', user: user('CAREGIVER') });
    await settle();
    expect(screen.queryByRole('button', { name: '填寫餵藥單' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '餵完了' }));
    expect(calls.some((c) => c.init.method === 'POST')).toBe(false);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toMatch(/小安.*退燒藥水.*4 ml.*12:00.*飯後/);
    fireEvent.click(within(dialog).getByRole('button', { name: '都對，餵完了' }));
    await settle();
    expect(calls.find((c) => c.init.method === 'POST')?.url).toBe('/api/medication-orders/o1/given');
  });

  it('a parent can write and cancel, not report', async () => {
    mockFetch(() => json({ side: 'PARENT', orders: [order] }));
    renderPage(<MedicationPage />, { path: '/medication', user: user('GUARDIAN') });
    await settle();
    expect(screen.getByRole('button', { name: '填寫餵藥單' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '取消這次' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '餵完了' })).toBeNull();
  });

  it('doses follow Taipei time, sorted, without the ones already past', () => {
    const now = Date.parse('2026-12-24T01:00:00Z'); // 09:00
    expect(doseTimes('2026-12-24', 2, ['12:00', '08:00', '12:00', ''], now)).toEqual(['2026-12-24T04:00:00.000Z', '2026-12-25T00:00:00.000Z', '2026-12-25T04:00:00.000Z']);
  });
});

describe('訪視資料 and 紀錄驗證', () => {
  it('offers the PDF for the month and says what is missing', async () => {
    mockFetch(() => json({ period: '2026-12', children: [{ id: 'A', name: '小安', has_birth_date: false, contract_photos: 0, records: 12, days: 3 }] }));
    renderPage(<VisitPackPage />, { path: '/visit-pack', user: user('CAREGIVER') });
    await settle();
    expect(screen.getByRole('link', { name: /下載訪視 PDF/ }).getAttribute('href')).toMatch(/^\/api\/visit-pack\?month=\d{4}-\d{2}$/);
    expect(text()).toMatch(/小安還沒填寫生日、小安還沒上傳契約照片/);
  });

  it('is not for parents', async () => {
    const calls = mockFetch(() => json({}));
    renderPage(<VisitPackPage />, { path: '/visit-pack', user: user('GUARDIAN') });
    await settle();
    expect(calls).toHaveLength(0);
    expect(text()).toMatch(/由保母匯出/);
  });

  it('checks the chain and looks up an older code', async () => {
    const calls = mockFetch((url) => json(url.includes('/find') ? { found: false } : { ok: true, count: 40, since: '2026-12-01T01:00:00Z', last_at: '2026-12-24T01:00:00Z', code: '8AD7 3BB6 C6DB 907E', checked_at: '', problems: [] }));
    renderPage(<LedgerPage />, { path: '/ledger', user: user('GUARDIAN') });
    await settle();
    expect(text()).toMatch(/全部對得上/);
    expect(text()).toMatch(/8AD7 3BB6 C6DB 907E/);
    fireEvent.change(screen.getByLabelText('驗證單上的核對碼'), { target: { value: '1111 2222 3333 4444' } });
    fireEvent.click(screen.getByRole('button', { name: '核對' }));
    await settle();
    expect(calls.some((c) => c.url.includes('code=1111%202222%203333%204444'))).toBe(true);
    expect(text()).toMatch(/找不到這個碼/);
  });
});
