import React, { useEffect, useState } from 'react';
import { Button, ChoiceChips, InlineAlert, TextInput, useToast } from '../../components/ui';
import { api } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { money, SubsidyCategory, SubsidyConfig, SubsidyResponse, SubsidyView } from './types';

const CATEGORY: Record<SubsidyCategory, string> = { GENERAL: '一般', MID_LOW: '中低收', LOW: '低收・弱勢' };

/** 準公共補助 beside a bill or an estimate: what the government pays the parents, and what is left for the family. */
export const SubsidyNote: React.FC<{ view: SubsidyView; total: number; preview?: boolean }> = ({ view, total, preview }) => (
  <section aria-label="準公共托育補助" className="rounded-[22px] bg-ok-soft px-4 py-4 flex flex-col gap-2">
    <h2 className="text-[19px] font-heavy text-ink">準公共托育補助</h2>
    <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-[16px] text-ink">
      <dt>{preview ? '這個月試算' : '這個月的費用'}</dt><dd className="text-right">{money(total)}</dd>
      <dt>政府補助</dt><dd className="text-right">−{money(view.amount)}</dd>
      <dt className="font-heavy pt-1 border-t-2 border-ok/30">家裡實際負擔</dt><dd className="text-right font-heavy pt-1 border-t-2 border-ok/30">{money(view.family_bears)}</dd>
    </dl>
    <p className="text-[14px] text-ink-2">補助由政府直接匯給家長，付給保母的金額不變</p>
    {view.notes.map((n) => <p key={n} className="text-[14px] text-ink-2">{n}</p>)}
    {view.warnings.map((w) => <InlineAlert key={w} tone="warning">{w}</InlineAlert>)}
  </section>
);

/** The caregiver says whether this child's family gets the subsidy; the amount comes from the table. */
export const SubsidySettings: React.FC<{ childId: string; onSaved?: () => void }> = ({ childId, onSaved }) => {
  const toast = useToast();
  const res = useApi<SubsidyResponse>(`/api/children/${childId}/subsidy`);
  const [c, setC] = useState<SubsidyConfig | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (res.data?.config) setC({ ...res.data.config }); }, [res.data]);
  if (!res.data?.table || !c) return null;
  const d = res.data;
  const table = d.table[c.category][Math.min(3, c.birth_order) - 1];
  const num = (v: string) => { const raw = v.replace(/[^\d]/g, ''); return raw === '' ? null : Number(raw); };

  if (!d.can_edit) {
    if (!d.config.quasi_public) return null;
    return (
      <section className="rounded-[22px] bg-paper-raised border border-rule px-4 py-4 flex flex-col gap-1">
        <h2 className="text-[19px] text-ink font-heavy">準公共托育補助</h2>
        <p className="text-[16px] text-ink">每月 {money(d.config.amount ?? table)}，由政府匯到家長帳戶</p>
        <p className="text-[14px] text-ink-2">送托 15 天內要透過保母的居家托育服務中心申請，超過就從送件那天算起</p>
      </section>
    );
  }
  async function save() {
    setBusy(true); setError('');
    try { res.setData(await api<SubsidyResponse>(`/api/children/${childId}/subsidy`, { method: 'PUT', body: { config: c } })); toast('已儲存'); onSaved?.(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <section className="rounded-[22px] bg-paper-raised border border-rule px-4 py-4 flex flex-col gap-3">
      <h2 className="text-[19px] text-ink font-heavy">準公共托育補助</h2>
      <ChoiceChips label="這個孩子有沒有準公共補助" columns={2} value={c.quasi_public ? 'YES' : 'NO'}
        onChange={(v) => setC({ ...c, quasi_public: v === 'YES' })} options={[{ value: 'NO', label: '沒有' }, { value: 'YES', label: '有，我是準公共' }]} />
      {c.quasi_public && (
        <>
          <div className="flex flex-col gap-1.5">
            <span className="text-[15px] text-ink">家庭身分</span>
            <ChoiceChips label="家庭身分" value={c.category} onChange={(v) => setC({ ...c, category: v })} options={(Object.keys(CATEGORY) as SubsidyCategory[]).map((k) => ({ value: k, label: CATEGORY[k] }))} />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[15px] text-ink">家裡第幾個孩子</span>
            <ChoiceChips label="第幾名子女" value={String(c.birth_order) as '1' | '2' | '3'} onChange={(v) => setC({ ...c, birth_order: Number(v) })} options={[{ value: '1', label: '第 1 個' }, { value: '2', label: '第 2 個' }, { value: '3', label: '第 3 個以上' }]} />
          </div>
          <p className="text-[16px] text-ink">照表每月補助 <span className="font-heavy">{money(table)}</span></p>
          <label className="flex flex-col gap-1 text-[14px] text-ink-2">核定金額（與上方不同才需要填寫）
            <TextInput inputMode="numeric" value={c.amount === null ? '' : String(c.amount)} placeholder={`照表 ${table}`} onChange={(e) => setC({ ...c, amount: num(e.target.value) })} />
          </label>
          <label className="flex flex-col gap-1 text-[14px] text-ink-2">你的準公共契約上的每月收費上限
            <TextInput inputMode="numeric" value={c.fee_cap === null ? '' : String(c.fee_cap)} placeholder="填寫後，月費超過時會提醒你" onChange={(e) => setC({ ...c, fee_cap: num(e.target.value) })} />
          </label>
          <p className="text-[14px] text-ink-2">金額來自{d.source.rule}，{d.source.since}，不包含各縣市的加碼補助，實際以核定為準</p>
        </>
      )}
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      <Button variant="tonal" loading={busy} onClick={save}>儲存補助設定</Button>
    </section>
  );
};
