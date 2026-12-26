import { describe, expect, it } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { json, mockFetch, renderPage } from './utils';
import { BillingPage } from '../src/pages/BillingPage';
import { describePlan, RatePlanPage } from '../src/pages/RatePlanPage';
import { PaperworkPage } from '../src/pages/PaperworkPage';
import { estimateText } from '../src/features/billing/EstimateCard';
// What the backend really answered for a seeded month (see backend caregiver-load.db.spec.ts).
import monthCaregiver from './fixtures/load-month-caregiver.json';
import monthMom from './fixtures/load-month-mom.json';
import compliance from './fixtures/load-compliance.json';
import draft from './fixtures/load-draft.json';
import estimate from './fixtures/load-estimate.json';
import planCaregiver from './fixtures/load-plan-caregiver.json';
import subsidyCaregiver from './fixtures/load-subsidy-caregiver.json';

const settleAll = async () => { for (let i = 0; i < 6; i++) await act(() => new Promise((r) => setTimeout(r, 0))); };
const text = () => document.body.textContent || '';
const caregiver = { id: 'c', grants: [{ childId: 'A', childAlias: '湯圓', role: 'CAREGIVER' }] };
const mom = { id: 'm', grants: [{ childId: 'A', childAlias: '湯圓', role: 'GUARDIAN' }] };
const body = (c: { init: RequestInit }) => JSON.parse(String(c.init.body));

describe('帳單：疑問、補助、對帳', () => {
  it('家長看到補助後家裡實際負擔，可以只問一筆', async () => {
    const calls = mockFetch((url) => (url.includes('/contract-photos') ? json({ photos: [], can_edit: false, enabled: true }) : json(monthMom)));
    renderPage(<BillingPage />, { path: '/billing?period=2026-11', user: mom });
    await settleAll();
    expect(text()).toMatch(/準公共托育補助/);
    expect(text()).toMatch(/家裡實際負擔NT\$9,490/);
    // The ceiling warning and the caregiver's own sums are not for parents.
    expect(text()).not.toMatch(/收費上限/);
    expect(text()).not.toMatch(/和我自己計算的金額核對/);
    expect(text()).toMatch(/已詢問保母，等回覆/);
    fireEvent.click(screen.getAllByRole('button', { name: '這筆有疑問' })[0]);
    await settleAll();
    fireEvent.change(screen.getByRole('textbox', { name: '想詢問什麼' }), { target: { value: '月費是不是調過？' } });
    fireEvent.click(screen.getByRole('button', { name: '詢問保母' }));
    await settleAll();
    const ask = calls.find((c) => c.url.endsWith('/queries'))!;
    expect(body(ask)).toEqual({ key: 'BASE', question: '月費是不是調過？' });
  });

  it('保母看到幾個疑問等回覆，回覆其中一個', async () => {
    const calls = mockFetch((url) => (url.includes('/contract-photos') ? json({ photos: [], can_edit: true, enabled: true }) : json(monthCaregiver)));
    renderPage(<BillingPage />, { path: '/billing?period=2026-11', user: caregiver });
    await settleAll();
    expect(text()).toMatch(/家長有 1 個疑問等你回覆/);
    expect(text()).toMatch(/月費 19,000 超過你填寫的準公共收費上限/);
    expect(screen.queryByRole('button', { name: '這筆有疑問' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '回覆' }));
    await settleAll();
    fireEvent.change(screen.getByRole('textbox', { name: '回覆' }), { target: { value: '那天是整天，契約寫超過 6 小時才算一天' } });
    fireEvent.click(screen.getByRole('button', { name: '送出回覆' }));
    await settleAll();
    const put = calls.find((c) => /\/queries\/.+\/answer$/.test(c.url))!;
    expect(put.init.method).toBe('PUT');
    expect(body(put).answer).toMatch(/契約寫/);
  });

  it('保母填寫自己算的總額，看到差在哪一筆；可以分項填寫', async () => {
    const calls = mockFetch((url) => (url.includes('/contract-photos') ? json({ photos: [], can_edit: true, enabled: true }) : json(monthCaregiver)));
    renderPage(<BillingPage />, { path: '/billing?period=2026-11', user: caregiver });
    await settleAll();
    expect(text()).toMatch(/差 NT\$98/);
    expect(text()).toMatch(/11\/10 延托」遺漏了不滿 30 分鐘的時間：實際 40 分鐘/);
    expect(text()).toMatch(/有 2 種可能，通常只有其中一種是差額的原因/);
    fireEvent.click(screen.getByRole('button', { name: '分項填寫，找得更準' }));
    fireEvent.change(screen.getByRole('textbox', { name: '我計算的延托' }), { target: { value: '392' } });
    fireEvent.click(screen.getByRole('button', { name: '開始核對' }));
    await settleAll();
    expect(body(calls.find((c) => c.url.endsWith('/hand-check'))!)).toEqual({ hand: { total: 22392, by_type: { OVERTIME: 392 } } });
  });
});

describe('對帳：兩個項目各有差額', () => {
  it('不說「只有其中一種」，因為兩筆可能都有誤', async () => {
    const state = structuredClone(monthCaregiver) as any;
    state.hand_check.groups = state.hand_check.groups.map((g: any, i: number) => (i < 2 ? { ...g, hand: g.system - 98, diff: -98 } : g));
    mockFetch((url) => (url.includes('/contract-photos') ? json({ photos: [], can_edit: true, enabled: true }) : json(state)));
    renderPage(<BillingPage />, { path: '/billing?period=2026-11', user: caregiver });
    await settleAll();
    expect(text()).toMatch(/11\/5 延托/);
    expect(text()).not.toMatch(/通常只有其中一種/);
  });
});

describe('收費方式：契約帶入、試算', () => {
  const handler = (url: string) => {
    if (url.endsWith('/contract-photos/read')) return json(draft);
    if (url.endsWith('/contract-photos')) return json({ photos: [{ id: '11111111-1111-1111-1111-111111111111', created_at: '2026-11-01T00:00:00Z' }], can_edit: true, enabled: true });
    if (url.endsWith('/subsidy')) return json(subsidyCaregiver);
    if (url.endsWith('/estimate')) return json(estimate);
    if (url.endsWith('/rate-plan')) return json({ ...planCaregiver, plan: null, template: null });
    return json({}, 404);
  };

  it('從契約照片帶入：表單換成讀到的數字，沒讀到的列出來，而且還沒儲存', async () => {
    const calls = mockFetch(handler);
    renderPage(<RatePlanPage />, { path: '/billing/plan?child_id=A', user: caregiver });
    await settleAll();
    fireEvent.click(screen.getByRole('button', { name: '從照片帶入收費方式' }));
    await settleAll();
    expect(text()).toMatch(/從 3 張照片帶入 19 項記錄/);
    expect(text()).toMatch(/假日臨托時薪、佳節禮金。請照紙本核對/);
    expect(text()).toMatch(/寶寶事假不退費/);
    expect(screen.getByRole('textbox', { name: '延托每小時' })).toHaveValue('196');
    expect(calls.some((c) => c.init.method === 'PUT')).toBe(false);
  });

  it('契約有逐年延托、還沒開始餵副食品：表單看得到，也能改', async () => {
    const plan = { ...structuredClone((draft as any).plan), overtime_changes: [{ from: '2027-01-01', hourly: 200 }], meals: { mode: 'MONTHLY', amount: 1600, from: null, holiday_per_meal: 90 }, personal_leave: { refund_from_day: 4, refund_ratio: 0.5 } };
    const calls = mockFetch((url) => (url.endsWith('/read') ? json({ ...draft, plan }) : handler(url)));
    renderPage(<RatePlanPage />, { path: '/billing/plan?child_id=A', user: caregiver });
    await settleAll();
    fireEvent.click(screen.getByRole('button', { name: '從照片帶入收費方式' }));
    await settleAll();
    expect(screen.getByRole('textbox', { name: '改成每小時' })).toHaveValue('200');
    expect(text()).toMatch(/日期空白的時候，帳單不會收取副食費/);
    fireEvent.change(screen.getByLabelText(/哪天開始餵/), { target: { value: '2027-02-10' } });
    fireEvent.click(screen.getByRole('button', { name: '儲存收費方式' }));
    await settleAll();
    const sent = body(calls.find((c) => c.init.method === 'PUT')!).plan;
    expect(sent.meals).toEqual({ mode: 'MONTHLY', amount: 1600, from: '2027-02-10', holiday_per_meal: 90 });
    expect(sent.personal_leave).toEqual({ refund_from_day: 4, refund_ratio: 0.5 });
    const said = Object.fromEntries(describePlan(sent));
    expect(said['延托']).toContain('（2027/1/1 起 200）');
    expect(said['副食費']).toContain('2027/2/10 那個月起收費');
    expect(said['家長請假退費']).toContain('第 4 天起');
  });

  it('試算用表單上還沒存的數字，結果可以變成一段文字傳給家長', async () => {
    const calls = mockFetch(handler);
    renderPage(<RatePlanPage />, { path: '/billing/plan?child_id=A', user: caregiver });
    await settleAll();
    fireEvent.click(screen.getByRole('button', { name: '延托次增加' }));
    fireEvent.click(screen.getByRole('button', { name: '開始試算' }));
    await settleAll();
    const sent = body(calls.find((c) => c.url.endsWith('/estimate'))!);
    expect(sent.scenario.overtime_times).toBe(1);
    expect(sent.plan.monthly.amount).toBe(19000);
    expect(text()).toMatch(/合計NT\$27,488/);
    expect(text()).toMatch(/家裡實際負擔NT\$14,488/);
    const shared = estimateText(estimate as any);
    expect(shared).toMatch(/^2027 年 1 月托育費試算（新寶寶）/);
    expect(shared).toMatch(/家裡實際負擔約 NT\$14,488/);
    expect(shared).not.toMatch(/收費上限/);
  });
});

describe('文件與期限', () => {
  it('列出要送的文件和期限，按「已送出」記下來', async () => {
    const calls = mockFetch(() => json(compliance));
    renderPage(<PaperworkPage />, { path: '/paperwork', user: caregiver });
    await settleAll();
    expect(text()).toMatch(/湯圓：開始收托，向居托中心報備/);
    expect(text()).toMatch(/收托兒童異動通報單（新收托）/);
    expect(text()).toMatch(/48 小時內要送/);
    expect(text()).toMatch(/臺北市逾期記 2 分/);
    expect(text()).toMatch(/現在可以申請換發/);
    expect(text()).toMatch(/今年 12 小時，還差 6 小時/);
    expect(text()).toMatch(/施行日期和各項點數還沒公告/);
    fireEvent.click(screen.getAllByRole('button', { name: '已送出' })[0]);
    await settleAll();
    const put = calls.find((c) => c.init.method === 'PUT')!;
    expect(put.url).toMatch(/\/api\/compliance\/tasks\//);
    expect(body(put)).toEqual({ state: 'DONE' });
  });

  it('填寫上次體檢的日期，送出 last_date 讓後端算兩年後', async () => {
    const calls = mockFetch(() => json(compliance));
    renderPage(<PaperworkPage />, { path: '/paperwork', user: caregiver });
    await settleAll();
    fireEvent.click(screen.getByRole('button', { name: /健康檢查/ }));
    await settleAll();
    fireEvent.change(screen.getByLabelText(/不記得的話/), { target: { value: '2025-06-01' } });
    fireEvent.click(screen.getByRole('button', { name: '儲存' }));
    await settleAll();
    const put = calls.find((c) => c.url.endsWith('/documents/HEALTH_CHECK'))!;
    expect(body(put)).toEqual({ last_date: '2025-06-01' });
  });

  it('家長打開會看到這一頁是給保母的', async () => {
    mockFetch(() => json({ message: '這一頁是給保母用的' }, 403));
    renderPage(<PaperworkPage />, { path: '/paperwork', user: mom });
    await settleAll();
    expect(text()).toMatch(/這一頁是給保母用的/);
  });
});
