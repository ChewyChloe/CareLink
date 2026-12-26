import React, { useEffect, useState } from 'react';
import { Button, InlineAlert, TextInput } from '../../components/ui';
import { cx } from '../../lib/cx';
import { CheckGroup, HandCheckView, money, MonthBill } from './types';

const GROUPS: Array<[CheckGroup, string, string[]]> = [
  ['BASE', '日托月費', ['BASE']], ['OVERTIME', '延托', ['OVERTIME']], ['TEMP', '臨托', ['TEMP']],
  ['NIGHT', '夜托', ['NIGHT']], ['MEAL', '副食費', ['MEAL']], ['OTHER', '退費・禮金・其他', ['SICK_REFUND', 'LEAVE_REFUND', 'EXTRA']],
];
const digits = (v: string) => v.replace(/[^\d-]/g, '').replace(/(?!^)-/g, '');

/**
 * 核對我計算的金額: the caregiver types the total she worked out by hand; the page says whether it
 * matches and, when it does not, which lines would explain the difference. Only she sees it.
 */
export const HandCheckCard: React.FC<{
  bill: MonthBill; check: HandCheckView | null; busy: boolean;
  onSave: (hand: { total: number; by_type?: Partial<Record<CheckGroup, number>> } | null) => void;
}> = ({ bill, check, busy, onSave }) => {
  const [total, setTotal] = useState('');
  const [parts, setParts] = useState<Partial<Record<CheckGroup, string>>>({});
  const [detail, setDetail] = useState(false);
  useEffect(() => {
    setTotal(check ? String(check.hand_total) : '');
    setParts(Object.fromEntries(Object.entries(check?.by_type || {}).map(([k, v]) => [k, String(v)])));
    setDetail(Object.keys(check?.by_type || {}).length > 0);
  }, [check]);
  const used = GROUPS.filter(([, , types]) => bill.lines.some((l) => types.includes(l.type)));
  const save = () => {
    const by = Object.fromEntries(Object.entries(parts).filter(([, v]) => v !== '' && v !== '-').map(([k, v]) => [k, Number(v)])) as Partial<Record<CheckGroup, number>>;
    onSave({ total: Number(total), ...(detail && Object.keys(by).length ? { by_type: by } : {}) });
  };

  return (
    <section aria-labelledby="hand-check" className="rounded-[22px] bg-paper-raised border border-rule px-4 py-4 flex flex-col gap-3">
      <h2 id="hand-check" className="text-[20px] font-heavy text-ink">核對我計算的金額</h2>
      <p className="text-[14px] text-ink-2">請填寫你計算的本月總額（包含當天已收的現金），只有你看得到</p>
      <label className="flex flex-col gap-1 text-[15px] text-ink">我計算的總金額
        <TextInput inputMode="numeric" value={total} placeholder={`系統計算的是 ${bill.subtotal}`} onChange={(e) => setTotal(digits(e.target.value))} className="text-[18px]" />
      </label>
      {detail && (
        <div className="grid grid-cols-2 gap-3">
          {used.map(([g, label]) => (
            <label key={g} className="flex flex-col gap-1 text-[14px] text-ink-2">{label}
              <TextInput inputMode="numeric" aria-label={`我計算的${label}`} value={parts[g] ?? ''} onChange={(e) => setParts((p) => ({ ...p, [g]: digits(e.target.value) }))} />
            </label>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button loading={busy} disabled={total === '' || total === '-'} onClick={save}>開始核對</Button>
        {!detail && <Button variant="ghost" onClick={() => setDetail(true)}>分項填寫，找得更準</Button>}
        {check && <Button variant="ghost" disabled={busy} onClick={() => onSave(null)}>清除</Button>}
      </div>

      {check && (check.match ? (
        <InlineAlert tone="success" title="一樣">你和系統計算的金額都是 {money(check.system_total)}</InlineAlert>
      ) : (
        <div className="flex flex-col gap-2">
          <InlineAlert tone="warning" title={`差 ${money(Math.abs(check.diff))}`}>
            你計算的金額是 {money(check.hand_total)}，系統計算的金額是 {money(check.system_total)}
          </InlineAlert>
          {check.hints.length > 0 ? (
            <div className="rounded-[16px] bg-sun-soft px-3 py-2 text-[16px] text-ink">
              {/* The total alone cannot tell which line it was: several can explain the same gap. */}
              {check.hints.length > 1 && check.groups.filter((g) => g.diff).length <= 1 && <p className="pb-2 font-heavy">有 {check.hints.length} 種可能，通常只有其中一種是差額的原因，請逐筆核對</p>}
              <ul>
                {check.hints.map((h, i) => <li key={h.text} className={cx(check.hints.length > 1 && 'py-2', i > 0 && 'dash-rule bg-top')}>{h.text}</li>)}
              </ul>
            </div>
          ) : <p className="text-[15px] text-ink-2">看不出是哪一筆。{detail ? '對一下各項的數字' : '按「分項填寫」，一項一項比比看'}</p>}
          {check.groups.some((g) => g.diff !== null) && (
            <ul className="rounded-[18px] bg-paper border border-rule px-3">
              {check.groups.filter((g) => g.diff !== null).map((g, i) => (
                <li key={g.group} className={cx('py-2 flex flex-col gap-1', i > 0 && 'dash-rule bg-top')}>
                  <div className="flex justify-between gap-3 text-[16px] text-ink">
                    <span>{g.label}</span>
                    <span className={cx('whitespace-nowrap', g.diff === 0 ? 'text-ok' : 'text-accent')}>{g.diff === 0 ? '一樣' : `你 ${money(g.hand!)}・這裡 ${money(g.system)}`}</span>
                  </div>
                  {g.diff !== 0 && g.lines.map((l) => <p key={l.key} className="text-[13px] text-ink-2">{l.label} {l.amount === null ? '待設定' : money(l.amount)}{l.detail ? `：${l.detail}` : ''}</p>)}
                </li>
              ))}
            </ul>
          )}
          <p className="text-[14px] text-ink-2">系統依照收費方式和到達、離開時間計算。紀錄有誤請到日誌修改，與契約不同請到收費方式修改</p>
        </div>
      ))}
    </section>
  );
};
