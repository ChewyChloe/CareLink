import React, { useEffect, useState } from 'react';
import { Button, CareIcon, TextInput, useToast } from '../../components/ui';
import { api } from '../../lib/api';

export interface DiaperForecast {
  left: number | null;
  counted_at: string | null;
  per_day: number | null;
  days_with_records: number;
  runs_out_on: string | null;
  runs_out_label: string | null;
  care_days_left: number | null;
}

/**
 * Diapers at the caregiver's: counted once, then worked out from the diaper changes recorded.
 * When they will not last past the next care day, the parents get a 交班 reminder by themselves.
 */
export const DiaperStock: React.FC<{ childId: string }> = ({ childId }) => {
  const toast = useToast();
  const [f, setF] = useState<DiaperForecast | null>(null);
  const [editing, setEditing] = useState(false);
  const [count, setCount] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setF(null); setEditing(false); setError(null);
    api<DiaperForecast>(`/api/children/${childId}/diaper-forecast`).then((x) => { if (live) setF(x); }).catch(() => { if (live) setError('尿布存量暫時讀不到'); });
    return () => { live = false; };
  }, [childId]);

  const save = async () => {
    const n = Number(count);
    if (!count || !Number.isInteger(n) || n < 0 || n > 1000) { setError('請填 0 到 1000 的整數'); return; }
    setSaving(true); setError(null);
    try {
      setF(await api<DiaperForecast>(`/api/children/${childId}/diaper-count`, { method: 'PUT', body: { count: n } }));
      setEditing(false); setCount('');
      toast(`已記下尿布剩 ${n} 片`);
    } catch (e) {
      setError(`沒有存到：${(e as Error).message || '請再試一次'}`);
    } finally { setSaving(false); }
  };

  if (!f && !error) return null;
  const counted = f?.left !== null && f?.left !== undefined;
  const ask = !counted || editing;

  return (
    <section aria-labelledby="diaper-h" className="rounded-[20px] bg-paper-raised border border-rule p-4 flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <span className="w-12 h-12 rounded-full bg-sky-soft flex items-center justify-center shrink-0" aria-hidden><CareIcon name="diaper" size={36} /></span>
        <div className="flex-1 min-w-0">
          <h3 id="diaper-h" className="text-[18px] text-ink font-medium-ink">尿布存量</h3>
          {counted && f && (
            <p className="text-[15px] leading-6 text-ink-2">
              {f.per_day === null
                ? `換尿布紀錄還不到 3 天，先算不出哪天用完`
                : f.runs_out_label
                  ? `最近平均每天換 ${f.per_day} 片，${f.runs_out_label}大概會用完`
                  : `最近平均每天換 ${f.per_day} 片，還夠用一陣子`}
            </p>
          )}
        </div>
        {counted && f && !editing && <p className="text-[15px] text-ink-2 shrink-0"><span className="text-[28px] text-ink font-heavy">{f.left}</span> 片</p>}
      </div>

      {ask ? (
        <div className="flex flex-col gap-2">
          <label htmlFor="diaper-count" className="text-[16px] text-ink">{counted ? '現在數到幾片？' : '保母家現在還有幾片尿布？'}</label>
          <div className="flex gap-2">
            <TextInput id="diaper-count" inputMode="numeric" value={count} placeholder="例如 40" className="flex-1"
              onChange={(e) => setCount(e.target.value.replace(/[^\d]/g, ''))} />
            <Button onClick={save} loading={saving}>記下</Button>
            {counted && <Button variant="tonal" onClick={() => { setEditing(false); setError(null); }}>取消</Button>}
          </div>
          {!counted && <p className="text-[14px] leading-6 text-ink-2">數一次就好，之後會照換尿布紀錄自動扣。快用完時會自動提醒家長帶。</p>}
        </div>
      ) : (
        <button type="button" onClick={() => setEditing(true)} className="self-start text-[15px] text-ink-2 underline underline-offset-4 min-h-[44px]">重新數一次</button>
      )}
      {error && <p role="alert" className="text-[14px] text-error">{error}</p>}
    </section>
  );
};
