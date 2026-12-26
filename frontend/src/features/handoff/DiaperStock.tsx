import React, { useState } from 'react';
import { BottomSheet, Button, CareIcon, Field, InlineAlert, NumberStepper, useToast } from '../../components/ui';
import { api } from '../../lib/api';
import { useApi } from '../../lib/useApi';

export interface DiaperForecast {
  left: number | null;
  counted_at: string | null;
  per_day: number | null;
  days_with_records: number;
  runs_out_on: string | null;
  runs_out_label: string | null;
  care_days_left: number | null;
}

/** Records on this many days before a daily use is worked out. */
const DAYS_NEEDED = 3;

/** What the forecast says in one line, or what is still missing for it. */
export function forecastText(f: DiaperForecast, caregiver: boolean): string {
  if (f.left === null) return caregiver ? '點一次現在有幾片，之後照換尿布的紀錄自動扣' : '保母清點數量後，就會推算哪天會用完';
  if (f.per_day === null) return `再有 ${Math.max(1, DAYS_NEEDED - f.days_with_records)} 天換尿布紀錄，就能推算哪天會用完`;
  const daily = `平均一天用 ${Number(f.per_day.toFixed(1))} 片`;
  return f.runs_out_label ? `${daily}，大約${f.runs_out_label}用完` : daily;
}

/** Diapers left at the caregiver's and the day they run out. The caregiver counts, the records do the rest. */
export const DiaperStock: React.FC<{ childId: string; caregiver: boolean }> = ({ childId, caregiver }) => {
  const toast = useToast();
  const res = useApi<DiaperForecast>(`/api/children/${childId}/diaper-forecast`);
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const f = res.data;

  async function save() {
    setBusy(true); setError('');
    try {
      res.setData(await api<DiaperForecast>(`/api/children/${childId}/diaper-count`, { method: 'PUT', body: { count: Number(count) } }));
      setOpen(false); toast(`已記錄，還有 ${count} 片`);
    } catch (e) { setError(`沒有記下來：${(e as Error).message}`); } finally { setBusy(false); }
  }

  return (
    <section aria-labelledby="diaper-h" className="rounded-[20px] bg-paper-raised border border-rule p-4 flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <span className="w-12 h-12 rounded-full bg-sky-soft flex items-center justify-center shrink-0" aria-hidden><CareIcon name="diaper" size={36} /></span>
        <div className="flex-1 min-w-0">
          <h3 id="diaper-h" className="text-[18px] text-ink font-medium-ink">{f && f.left != null ? `尿布大約剩 ${f.left} 片` : '尿布用完預測'}</h3>
          <p className="text-[15px] leading-6 text-ink-2">
            {f && 'left' in f ? forecastText(f, caregiver) : res.error ? `載入失敗：${res.error.message}` : '載入中'}
          </p>
        </div>
      </div>
      {f && 'left' in f && f.care_days_left !== null && <p className="text-[14px] leading-6 text-ink-2">快用完時會用 LINE 提醒家長補充，附比價和附近藥局的連結</p>}
      {caregiver && f && 'left' in f && (
        <Button variant="tonal" block onClick={() => { setCount(f.left != null ? String(f.left) : ''); setError(''); setOpen(true); }}>{f.left === null ? '記錄現在有幾片' : '重新點數量'}</Button>
      )}
      {res.error && !f && <Button variant="outline" block onClick={res.reload}>再試一次</Button>}
      <BottomSheet open={open} onClose={() => setOpen(false)} title="現在有幾片尿布？"
        footer={<Button block size="lg" loading={busy} disabled={!/^\d{1,4}$/.test(count) || Number(count) > 1000} onClick={save}>儲存</Button>}>
        <div className="flex flex-col gap-3 pt-1">
          <Field label="剩下的片數" hint="拆開的和沒拆的都算">{(id) => <NumberStepper id={id} value={count} min={0} max={1000} unit="片" onChange={setCount} />}</Field>
          {error && <InlineAlert tone="error">{error}</InlineAlert>}
        </div>
      </BottomSheet>
    </section>
  );
};
