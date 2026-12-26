import React, { useState } from 'react';
import { Button, InlineAlert, useToast } from '../../components/ui';
import { api } from '../../lib/api';
import { cx } from '../../lib/cx';
import { SubsidyNote } from './SubsidyCard';
import { EstimateResponse, money, RatePlan, Scenario } from './types';

const START: Scenario = { overtime_times: 0, overtime_minutes: 30, temp_weekday_times: 0, temp_weekday_hours: 4, temp_holiday_times: 0, temp_holiday_hours: 4, night_weekday: 0, night_holiday: 0 };

/** The estimate as a few lines of plain text, to paste into a chat with parents who are still deciding. */
export function estimateText(e: EstimateResponse): string {
  const [y, m] = e.period.split('-').map(Number);
  const lines = e.bill.lines.map((l) => `・${l.label}${l.date ? `（${Number(l.date.slice(5, 7))}/${Number(l.date.slice(8))}）` : ''} ${l.amount === null ? '待定' : money(l.amount)}`);
  return [
    `${y} 年 ${m} 月托育費試算（${e.bill.plan_name}）`,
    ...lines,
    `合計 ${money(e.bill.subtotal)}`,
    ...(e.subsidy ? [`準公共補助 −${money(e.subsidy.amount)}（政府匯給家長）`, `家裡實際負擔約 ${money(e.subsidy.family_bears)}`] : []),
    '這是照收費方式和這個月的日曆試算，實際以每天的到離時間為準',
  ].join('\n');
}

/**
 * 試算: a likely month from a few counts, worked out by the same rules as the real bill. The
 * caregiver can try the numbers in the form before saving them.
 */
export const EstimateCard: React.FC<{ childId: string; plan?: RatePlan; enrolled: boolean; fullWeek: boolean }> = ({ childId, plan, enrolled, fullWeek }) => {
  const toast = useToast();
  const [s, setS] = useState<Scenario>(START);
  const [res, setRes] = useState<EstimateResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof Scenario, v: number) => { setS((p) => ({ ...p, [k]: v })); setRes(null); };

  async function run() {
    setBusy(true); setError('');
    try { setRes(await api<EstimateResponse>(`/api/children/${childId}/rate-plan/estimate`, { method: 'POST', body: { plan, scenario: s } })); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function share() {
    if (!res) return;
    const text = estimateText(res);
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); toast('已複製，可以貼到 LINE'); }
    } catch { /* closed the share sheet */ }
  }

  return (
    <section aria-labelledby="estimate" className="rounded-[22px] bg-paper-raised border border-rule px-4 py-4 flex flex-col gap-3">
      <h2 id="estimate" className="text-[19px] text-ink font-heavy">試算下個月</h2>
      <p className="text-[14px] text-ink-2">填寫大概的次數，照上面的收費方式和下個月的日曆試算一次</p>
      {enrolled && <Row label="延托" a={['次', s.overtime_times, 31, (v) => set('overtime_times', v)]} b={['每次幾分鐘', s.overtime_minutes, 600, (v) => set('overtime_minutes', v), 10]} />}
      {!fullWeek && <Row label="平日臨托" a={['次', s.temp_weekday_times, 31, (v) => set('temp_weekday_times', v)]} b={['每次幾小時', s.temp_weekday_hours, 24, (v) => set('temp_weekday_hours', v)]} />}
      <Row label="假日臨托" a={['次', s.temp_holiday_times, 15, (v) => set('temp_holiday_times', v)]} b={['每次幾小時', s.temp_holiday_hours, 24, (v) => set('temp_holiday_hours', v)]} />
      <Row label="夜托" a={['平日幾晚', s.night_weekday, 31, (v) => set('night_weekday', v)]} b={['假日幾晚', s.night_holiday, 15, (v) => set('night_holiday', v)]} />
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      <Button variant="tonal" loading={busy} onClick={run}>開始試算</Button>

      {res && (
        <div className="flex flex-col gap-3">
          <ul className="rounded-[18px] bg-paper border border-rule px-3">
            {res.bill.lines.map((l, i) => (
              <li key={l.key} className={cx('py-2', i > 0 && 'dash-rule bg-top')}>
                <div className="flex justify-between gap-3 text-[16px] text-ink"><span>{l.label}</span><span className="whitespace-nowrap">{l.amount === null ? '待設定' : money(l.amount)}</span></div>
                {l.detail && <p className="text-[13px] text-ink-2">{l.detail}</p>}
              </li>
            ))}
            <li className="border-t-2 border-sun py-3 flex justify-between text-[19px] font-heavy text-ink"><span>合計</span><span>{money(res.bill.subtotal)}</span></li>
          </ul>
          <p className="text-[14px] text-ink-2">{Number(res.period.slice(5))} 月有 {res.regular_days} 個日托日、{res.holidays} 天假日{res.left_out.length ? `；${res.left_out.join('、')}` : ''}</p>
          {res.subsidy && <SubsidyNote view={res.subsidy} total={res.bill.subtotal} preview />}
          <Button variant="tonal" onClick={share}>傳送給家長</Button>
        </div>
      )}
    </section>
  );
};

type Cell = [string, number, number, (v: number) => void, number?];
const Row: React.FC<{ label: string; a: Cell; b: Cell }> = ({ label, a, b }) => (
  <div className="flex flex-col gap-1.5">
    <span className="text-[16px] text-ink">{label}</span>
    <div className="grid grid-cols-2 gap-3">{[a, b].map(([hint, value, max, onChange, step = 1]) => <Stepper key={hint} label={`${label}${hint}`} hint={hint} value={value} max={max} step={step} onChange={onChange} />)}</div>
  </div>
);

/** Minus, the number, plus: counts are small, and a keyboard is slow with a baby on one arm. */
const Stepper: React.FC<{ label: string; hint: string; value: number; max: number; step: number; onChange: (v: number) => void }> = ({ label, hint, value, max, step, onChange }) => (
  <div className="flex flex-col gap-1">
    <span className="text-[13px] text-ink-2">{hint}</span>
    <div role="group" aria-label={label} className="h-12 rounded-full bg-well-2 flex items-center justify-between px-1">
      <button type="button" aria-label={`${label}減少`} disabled={value <= 0} onClick={() => onChange(Math.max(0, value - step))} className="w-10 h-10 rounded-full bg-paper-raised text-ink text-[22px] disabled:opacity-40">−</button>
      <span aria-live="polite" className="text-[18px] text-ink">{value}</span>
      <button type="button" aria-label={`${label}增加`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))} className="w-10 h-10 rounded-full bg-paper-raised text-ink text-[22px] disabled:opacity-40">＋</button>
    </div>
  </div>
);
