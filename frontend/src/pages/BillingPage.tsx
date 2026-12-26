import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import {
  BottomSheet, Button, CareIcon, ChildTabs, EmptyState, ErrorState, Icon, InlineAlert, LoadingState, Page, TextInput, useToast,
} from '../components/ui';
import { api } from '../lib/api';
import { cx } from '../lib/cx';
import { useApi } from '../lib/useApi';
import { BillLine, DayCell, Extra, money, MonthResponse } from '../features/billing/types';
import { MonthCalendar, stayText } from '../features/billing/MonthCalendar';
import { AskSheet, BillQueries } from '../features/billing/BillQueries';
import { HandCheckCard } from '../features/billing/HandCheckCard';
import { SubsidyNote } from '../features/billing/SubsidyCard';
import type { ContractPhotosResponse } from '../features/photos/ContractPhotos';
import { photoUrl } from '../features/photos/photos';

const todayTW = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(new Date());
const thisMonth = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit' }).format(new Date());
const shiftMonth = (p: string, n: number) => { const [y, m] = p.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const dayLabel = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}（${WEEK[new Date(`${d}T00:00:00Z`).getUTCDay()]}）`;
const shortDay = (iso: string) => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric' }).format(new Date(iso));
/** Charges that are often paid in cash on the day. */
const CASHABLE = new Set(['OVERTIME', 'TEMP', 'NIGHT']);

function statusPill(m: MonthResponse): { text: string; className: string } {
  if (m.paid_at) return { text: `已收款・${m.paid_method === 'TRANSFER' ? '轉帳' : '現金'}`, className: 'bg-ok-soft text-ok' };
  if (m.paid_claimed_at) return { text: m.side === 'PARENT' ? '已告訴保母付款' : '家長說已付款', className: 'bg-accent-soft text-accent' };
  if (m.status === 'CONFIRMED') return { text: '家長已確認', className: 'bg-ok-soft text-ok' };
  if (m.status === 'SENT') return { text: '待家長確認', className: 'bg-accent-soft text-accent' };
  return { text: m.side === 'PARENT' ? '試算・保母還沒送出' : '還沒送出', className: 'bg-sun-mid text-ink' };
}

const extrasOf = (b: { lines: BillLine[] }): Extra[] =>
  b.lines.filter((l) => l.type === 'EXTRA').map((l) => ({ key: l.key.replace(/^EXTRA:/, ''), label: l.label, amount: l.amount }));

/**
 * 費用帳務: the month's bill worked out from 到達 / 離開 and the rate plan. The caregiver records
 * sick days, 禮金 and cash paid on the day, then sends it; the parent confirms; the caregiver
 * marks it paid. Both can download it as a PDF.
 */
export function BillingPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const grants = (user?.grants || []).filter((g) => ['CAREGIVER', 'GUARDIAN', 'CO_PARENT'].includes(g.role));
  const requested = params.get('child_id') || params.get('childId');
  const grant = grants.find((g) => g.childId === requested) || grants[0];
  const childId = grant?.childId;
  const period = /^\d{4}-\d{2}$/.test(params.get('period') || '') ? params.get('period')! : thisMonth();
  const m = useApi<MonthResponse>(childId ? `/api/children/${childId}/bills/${period}` : null);
  const contract = useApi<ContractPhotosResponse>(childId ? `/api/children/${childId}/contract-photos` : null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [sheet, setSheet] = useState<'extra' | 'paid' | 'claim' | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [asking, setAsking] = useState<BillLine | null>(null);

  useEffect(() => { setError(''); setSheet(null); setDay(null); setAsking(null); }, [childId, period]);
  const go = (next: Record<string, string>) => { const p = new URLSearchParams(params); Object.entries(next).forEach(([k, v]) => p.set(k, v)); setParams(p, { replace: true }); };
  const base = `/api/children/${childId}/bills/${period}`;

  /** Runs an action that answers with the month, and shows it. */
  async function act(id: string, path: string, method: string, body?: unknown, done?: string) {
    setBusy(id); setError('');
    try { m.setData(await api<MonthResponse>(path, { method, body })); if (done) toast(done); return true; }
    catch (e) { setError((e as Error).message); return false; }
    finally { setBusy(null); }
  }
  const reloadAfter = async (p: Promise<unknown>, done: string) => {
    setError('');
    try { await p; m.reload(); toast(done); return true; } catch (e) { setError((e as Error).message); return false; }
  };

  const body = () => {
    if (!childId) return <EmptyState icon="child_care" title="還沒有孩子" description="接受照護邀請後，帳單會出現在這裡" />;
    if (m.error && !m.data) return <ErrorState message={`無法載入帳單：${m.error.message}`} onRetry={m.reload} />;
    if (!m.data) return <LoadingState label="正在計算這個月的費用" rows={4} />;
    const d = m.data;
    const caregiver = d.side === 'CAREGIVER';
    const planLink = `/billing/plan?child_id=${childId}`;

    if (!d.bill) {
      return caregiver
        ? <EmptyState icon="receipt_long" title="先設定收費方式" description="照紙本契約填寫一次月費、延托、臨托、夜托的價錢，帳單就會照到達、離開時間自動計算" action={<Link to={planLink}><Button>設定收費方式</Button></Link>} />
        : <EmptyState icon="receipt_long" title="保母還沒設定收費方式" description="保母照紙本契約填寫完成後，這裡就會有每個月的帳單" />;
    }
    const b = d.bill;
    const extras = extrasOf(b);
    const pill = statusPill(d);
    const canSend = caregiver && b.missing.length === 0 && (d.status === 'DRAFT' || d.changed_since_sent);
    const queries = d.queries || [];
    const waiting = new Set(queries.filter((q) => q.status === 'OPEN').map((q) => q.line_key));
    const canAsk = !caregiver && d.status === 'SENT';
    const unanswered = queries.filter((q) => q.status === 'OPEN').length;
    return (
      <>
        {!caregiver && d.plan && !d.plan.parent_checked_at && (
          <InlineAlert tone="info">保母填寫的收費方式還沒核對<Link to={planLink} className="text-accent font-heavy">去核對</Link></InlineAlert>
        )}

        <section className="rounded-[24px] bg-paper-raised border border-rule px-5 py-5">
          <span className={cx('inline-flex h-9 items-center px-4 rounded-full text-[16px] font-heavy', pill.className)}>{pill.text}</span>
          <div className="mt-4 grid grid-cols-[auto_1fr] gap-x-5">
            <div className="pr-5 border-r-2 border-rule">
              <p className="text-[15px] text-ink-2">受託幼兒</p>
              <p className="mt-1 text-[26px] leading-9 font-heavy text-ink break-keep">{d.child.name}</p>
            </div>
            <div className="min-w-0">
              <p className="text-[15px] text-ink-2">{d.preview ? '目前試算' : '本月應付'}</p>
              <p className="mt-1 text-[30px] leading-9 font-heavy text-ink break-all">{money(b.amount_due)}</p>
              {b.cash_paid_total > 0 && <p className="text-[14px] text-ink-2">已收現金 {money(b.cash_paid_total)}</p>}
            </div>
          </div>
          <p className="mt-3 text-[14px] text-ink-2">
            收費方式：{b.plan_name}
            {d.sent_at && `・${shortDay(d.sent_at)} 送出`}
            {d.confirmed_at && `・${shortDay(d.confirmed_at)} 家長確認`}
          </p>
        </section>

        {d.subsidy && <SubsidyNote view={d.subsidy} total={b.subtotal} preview={d.preview} />}
        {caregiver && unanswered > 0 && <InlineAlert tone="warning" title={`家長有 ${unanswered} 個疑問等你回覆`}>在下方的「對帳單的疑問」回覆</InlineAlert>}
        {d.preview && <InlineAlert tone="info">保母還沒送出這個月的帳單，數字可能還會變</InlineAlert>}
        {caregiver && d.changed_since_sent && (
          <InlineAlert tone="warning" title="送出後有變動">紀錄或項目有修改，家長看到的還是送出時的帳單。確認沒問題後請重新送出</InlineAlert>
        )}
        {b.missing.length > 0 && (
          <InlineAlert tone="warning" title="還有金額沒填寫">
            {b.missing.join('、')}。{caregiver ? <Link to={planLink} className="text-accent font-heavy">到收費方式填寫</Link> : '保母填寫完成後才會送出'}
          </InlineAlert>
        )}
        {caregiver && d.warnings.length > 0 && (
          <InlineAlert tone="warning" title="這些沒有計入帳單">
            <ul className="list-disc pl-5">{d.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            <Link to={`/timeline?child_id=${childId}`} className="text-accent font-heavy">到日誌補記</Link>
          </InlineAlert>
        )}
        {error && <InlineAlert tone="error">{error}</InlineAlert>}

        {d.days.length > 0 && (
          <section aria-labelledby="bill-cal" className="flex flex-col gap-2">
            <h2 id="bill-cal" className="text-[22px] font-heavy text-ink">這個月的每一天</h2>
            <MonthCalendar period={period} days={d.days} lines={b.lines} today={todayTW()} onPick={(c) => setDay(c.date)} />
          </section>
        )}

        <section aria-labelledby="bill-lines" className="flex flex-col gap-2">
          <h2 id="bill-lines" className="text-[22px] font-heavy text-ink">費用明細</h2>
          {b.lines.length === 0 ? <p className="text-[15px] text-ink-2">這個月還沒有費用</p> : (
            <ul className="rounded-[22px] bg-paper-raised border border-rule px-4">
              {b.lines.map((l, i) => (
                <Line key={l.key} line={l} first={i === 0} caregiver={caregiver && !d.paid_at} busy={busy === l.key}
                  onCash={(paid) => act(l.key, `${base}/cash`, 'PUT', { key: l.key, paid })}
                  onAsk={canAsk && !waiting.has(l.key) ? () => setAsking(l) : undefined} asked={waiting.has(l.key)} />
              ))}
              <li className="dash-rule bg-top py-3 flex items-center justify-between text-[16px] text-ink-2"><span>總計</span><span>{money(b.subtotal)}</span></li>
              {b.cash_paid_total > 0 && <li className="py-1 flex items-center justify-between text-[16px] text-ink-2"><span>已付現金</span><span>−{money(b.cash_paid_total)}</span></li>}
              <li className="border-t-2 border-sun mt-2 py-3 flex items-center justify-between text-[20px] font-heavy text-ink"><span>本月應付</span><span>{money(b.amount_due)}</span></li>
            </ul>
          )}
        </section>

        {canAsk && <p className="text-[14px] text-ink-2">哪一筆看不懂或覺得不對，按那一筆下方的「這筆有疑問」，不用退回整張帳單</p>}
        <BillQueries queries={queries} busy={busy === 'query'}
          onAnswer={(id, answer) => act('query', `${base}/queries/${id}/answer`, 'PUT', { answer }, '已回覆，家長會收到 LINE')}
          onClose={(id) => act('query', `${base}/queries/${id}/close`, 'POST', undefined, '好的')} />

        {caregiver && (
          <section aria-labelledby="bill-more" className="flex flex-col gap-2">
            <h2 id="bill-more" className="text-[20px] font-heavy text-ink">請假與其他項目</h2>
            <ul className="rounded-[22px] bg-paper-raised border border-rule px-4">
              {d.absences.map((a, i) => (
                <li key={a.date} className={cx('py-3 flex items-center gap-3', i > 0 && 'dash-rule bg-top')}>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[17px] text-ink">{dayLabel(a.date)} {a.kind === 'SICK' ? '病假' : '事假'}</span>
                    <span className="block text-[14px] text-ink-2">{a.kind === 'SICK' ? (a.receipt ? '有醫院收據，可算退費' : '沒有收據，不算傳染病退費') : '事假'}{a.note ? `・${a.note}` : ''}</span>
                  </span>
                  <Button size="sm" variant="ghost" onClick={() => reloadAfter(api(`/api/children/${childId}/absences/${a.date}`, { method: 'DELETE' }), '已刪除')}>刪除</Button>
                </li>
              ))}
              {extras.map((x, i) => (
                <li key={x.key} className={cx('py-3 flex items-center gap-3', (i > 0 || d.absences.length > 0) && 'dash-rule bg-top')}>
                  <span className="flex-1 text-[17px] text-ink">{x.label}　{x.amount === null ? '待設定' : money(x.amount)}</span>
                  <Button size="sm" variant="ghost" onClick={() => act(`x-${x.key}`, `${base}/extras`, 'PUT', { extras: extras.filter((y) => y.key !== x.key) }, '已移除')}>移除</Button>
                </li>
              ))}
              {d.absences.length === 0 && extras.length === 0 && <li className="py-3 text-[15px] text-ink-2">這個月沒有請假，也沒有禮金或其他項目</li>}
            </ul>
            <div className="grid grid-cols-1 gap-2">
              <Button variant="tonal" onClick={() => setSheet('extra')}>加上禮金</Button>
            </div>
            <p className="text-[14px] text-ink-2">要記錄請假，點上方月曆的那一天</p>
          </section>
        )}

        {caregiver && <HandCheckCard bill={b} check={d.hand_check || null} busy={busy === 'hand'} onSave={(hand) => act('hand', `${base}/hand-check`, 'PUT', { hand })} />}

        <div className="flex flex-col gap-2">
          {canSend && (
            <Button block size="lg" loading={busy === 'send'} onClick={() => act('send', `${base}/send`, 'POST', undefined, '已送出，家長會收到 LINE')}>
              {d.status === 'DRAFT' ? '送出給家長' : '重新送出'}
            </Button>
          )}
          {caregiver && d.paid_claimed_at && !d.paid_at && (
            <InlineAlert tone="info">家長 {shortDay(d.paid_claimed_at)} 說已用{d.paid_claimed_method === 'CASH' ? '現金' : '轉帳'}付款，確認收到後按「記錄收款」</InlineAlert>
          )}
          {caregiver && d.status !== 'DRAFT' && !d.paid_at && <Button block size="lg" variant={canSend ? 'tonal' : 'primary'} onClick={() => setSheet('paid')}>記錄收款</Button>}
          {caregiver && d.paid_at && <Button block variant="ghost" loading={busy === 'unpaid'} onClick={() => act('unpaid', `${base}/paid`, 'PUT', { method: null }, '已取消收款紀錄')}>取消收款紀錄</Button>}
          {!caregiver && d.status === 'SENT' && (
            <Button block size="lg" loading={busy === 'confirm'} onClick={() => act('confirm', `${base}/confirm`, 'POST', undefined, '已確認，保母會收到通知')}>確認帳單</Button>
          )}
          {!caregiver && d.status === 'CONFIRMED' && <InlineAlert tone="success">你已確認這個月的帳單{d.paid_at ? '，保母也已記錄收款' : ''}</InlineAlert>}
          {!caregiver && d.status !== 'DRAFT' && !d.paid_at && (
            d.paid_claimed_at
              ? <InlineAlert tone="info">已告訴保母你付款了，保母確認收到後你會收到 LINE</InlineAlert>
              : <Button block size="lg" variant="tonal" onClick={() => setSheet('claim')}>我已付款</Button>
          )}
          <a href={`${base}/pdf`} target="_blank" rel="noreferrer"
            className="h-12 rounded-full bg-well-2 text-ink text-[16px] inline-flex items-center justify-center gap-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">
            <CareIcon name="download" size={28} />下載 PDF
          </a>
        </div>

        {Array.isArray(contract.data?.photos) && contract.data && contract.data.enabled !== false && (contract.data.photos.length > 0 || caregiver) && (
          <Link to={planLink} className="rounded-[22px] bg-paper-raised border border-rule p-3 flex items-center gap-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">
            {contract.data.photos[0]
              ? <img src={photoUrl(contract.data.photos[0].id)} alt="" className="w-16 h-16 rounded-[14px] object-cover bg-well" />
              : <span className="w-16 h-16 rounded-[14px] bg-well inline-flex items-center justify-center text-ink-2"><Icon name="add_a_photo" size={28} /></span>}
            <span className="flex-1 min-w-0">
              <span className="block text-[17px] text-ink font-heavy">紙本契約</span>
              <span className="block text-[14px] text-ink-2">{contract.data.photos.length ? `${contract.data.photos.length} 張照片・收費方式` : '還沒上傳照片，點這裡拍攝契約'}</span>
            </span>
            <Icon name="arrow_forward" size={22} />
          </Link>
        )}

        <DaySheet cell={d.days.find((c) => c.date === day) || null} lines={b.lines} childId={childId} caregiver={caregiver && !d.paid_at}
          busy={busy === 'absence'} onClose={() => setDay(null)}
          onLeave={async (date, a) => {
            setBusy('absence');
            const path = `/api/children/${childId}/absences/${date}`;
            const ok = await reloadAfter(a ? api(path, { method: 'PUT', body: a }) : api(path, { method: 'DELETE' }), a ? '已記錄請假' : '已取消請假');
            setBusy(null);
            if (ok) setDay(null);
          }} />

        {!caregiver && (
          <AskSheet line={asking} busy={busy === 'ask'} onClose={() => setAsking(null)}
            onAsk={async (question) => { if (asking && await act('ask', `${base}/queries`, 'POST', { key: asking.key, question }, '已詢問保母，回覆後你會收到 LINE')) setAsking(null); }} />
        )}
        {!caregiver && (
          <BottomSheet open={sheet === 'claim'} onClose={() => setSheet(null)} title="告訴保母已付款">
            <p className="text-[16px] text-ink mb-3">{money(b.amount_due)}，請選擇付款方式。保母確認收到後會記錄</p>
            <div className="grid grid-cols-2 gap-2">
              <Button size="lg" loading={busy === 'claim'} onClick={async () => { if (await act('claim', `${base}/paid-claim`, 'POST', { method: 'TRANSFER' }, '已告訴保母')) setSheet(null); }}>轉帳</Button>
              <Button size="lg" variant="tonal" loading={busy === 'claim'} onClick={async () => { if (await act('claim', `${base}/paid-claim`, 'POST', { method: 'CASH' }, '已告訴保母')) setSheet(null); }}>現金</Button>
            </div>
          </BottomSheet>
        )}
        {caregiver && (
          <>
            <ExtraSheet open={sheet === 'extra'} bonuses={d.bonuses} onClose={() => setSheet(null)}
              onSave={async (x) => { if (await act('extra', `${base}/extras`, 'PUT', { extras: [...extras, x] }, `已加上${x.label}`)) setSheet(null); }} />
            <BottomSheet open={sheet === 'paid'} onClose={() => setSheet(null)} title="記錄收款">
              <p className="text-[16px] text-ink mb-3">{money(b.amount_due)}，請選擇收款方式</p>
              <div className="grid grid-cols-2 gap-2">
                <Button size="lg" onClick={async () => { if (await act('paid', `${base}/paid`, 'PUT', { method: 'CASH' }, '已記錄收到現金')) setSheet(null); }}>現金</Button>
                <Button size="lg" variant="tonal" onClick={async () => { if (await act('paid', `${base}/paid`, 'PUT', { method: 'TRANSFER' }, '已記錄收到轉帳')) setSheet(null); }}>轉帳</Button>
              </div>
            </BottomSheet>
          </>
        )}
      </>
    );
  };

  const [y, mo] = period.split('-').map(Number);
  return (
    <Page
      title="費用帳務"
      back
      plainBack
      center
      sticky={false}
      actions={childId ? <Link to={`/billing/plan?child_id=${childId}`} className="text-[16px] text-ink font-medium-ink inline-flex items-center gap-1 whitespace-nowrap">收費方式<Icon name="arrow_forward" size={20} /></Link> : undefined}
      headerExtra={grants.length > 1 ? <ChildTabs items={grants.map((g) => ({ id: g.childId, name: g.childAlias || '寶寶' }))} value={childId} onChange={(id) => go({ child_id: id })} className="pt-3" /> : undefined}
    >
      <div className="border-t border-rule -mt-3 pt-4 flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <CareIcon name="nav-billing" size={60} />
          <span aria-hidden className="self-stretch border-l-2 border-rule" />
          <div className="flex-1">
            <p className="text-[28px] leading-10 font-heavy text-ink">{y}年{mo}月</p>
            <p className="text-[17px] text-ink-2">本月托育費</p>
          </div>
          <div className="flex gap-1">
            <button type="button" aria-label="上個月" onClick={() => go({ period: shiftMonth(period, -1) })} className="w-11 h-11 rounded-full bg-well-2 text-ink text-[22px]">‹</button>
            <button type="button" aria-label="下個月" disabled={period >= thisMonth()} onClick={() => go({ period: shiftMonth(period, 1) })} className="w-11 h-11 rounded-full bg-well-2 text-ink text-[22px] disabled:opacity-40">›</button>
          </div>
        </div>
        {body()}
      </div>
    </Page>
  );
}

const Line: React.FC<{ line: BillLine; first: boolean; caregiver: boolean; busy: boolean; onCash: (paid: boolean) => void; onAsk?: () => void; asked?: boolean }> = ({ line: l, first, caregiver, busy, onCash, onAsk, asked }) => (
  <li className={cx('py-3 flex flex-col gap-1', !first && 'dash-rule bg-top')}>
    <div className="flex items-start gap-3">
      <span className="flex-1 min-w-0">
        <span className="text-[18px] text-ink">{l.label}</span>
        {l.cash_paid && <span className="ml-2 inline-flex h-6 items-center px-2.5 rounded-full bg-ok-soft text-ok text-[13px] align-middle">已付現</span>}
      </span>
      <span className={cx('text-[18px] whitespace-nowrap', l.amount === null ? 'text-accent' : l.cash_paid ? 'text-ink-2' : 'text-ink')}>{l.amount === null ? '待設定' : money(l.amount)}</span>
    </div>
    {l.detail && <p className="text-[14px] leading-5 text-ink-2">{l.detail}</p>}
    {caregiver && CASHABLE.has(l.type) && (l.amount ?? 0) > 0 && (
      <button type="button" role="checkbox" aria-checked={Boolean(l.cash_paid)} disabled={busy} onClick={() => onCash(!l.cash_paid)}
        className="self-start min-h-[40px] inline-flex items-center gap-2 text-[15px] text-ink disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink rounded-control">
        <span aria-hidden className={cx('w-6 h-6 rounded-[7px] border-2 inline-flex items-center justify-center', l.cash_paid ? 'border-accent' : 'border-rule bg-paper')}>
          {l.cash_paid && <svg viewBox="0 0 24 24" className="w-5 h-5 text-accent" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
        </span>
        當天已收現金
      </button>
    )}
    {onAsk && <button type="button" onClick={onAsk} className="self-start min-h-[40px] text-[15px] text-accent font-heavy focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink rounded-control">這筆有疑問</button>}
    {asked && <span className="self-start inline-flex h-7 items-center px-3 rounded-full bg-accent-soft text-accent text-[13px]">已詢問保母，等回覆</span>}
  </li>
);

type Leave = { kind: 'SICK' | 'PERSONAL'; receipt: boolean };
/** One day of the month: when the child came and went, leave, arrangements and what the day cost. */
const DaySheet: React.FC<{
  cell: DayCell | null; lines: BillLine[]; childId: string; caregiver: boolean; busy: boolean;
  onClose: () => void; onLeave: (date: string, a: Leave | null) => void;
}> = ({ cell, lines, childId, caregiver, busy, onClose, onLeave }) => {
  const c = cell;
  const mine = c ? lines.filter((l) => l.date === c.date && l.type !== 'SICK_REFUND' && l.type !== 'LEAVE_REFUND') : [];
  const KIND = { TEMP: '臨托', OVERTIME: '延托', NIGHT: '夜托' } as const;
  const leaveText = c?.absence ? (c.absence.kind === 'SICK' ? (c.absence.receipt ? '病假（有醫院收據）' : '病假（沒有收據）') : '事假') : '';
  const same = (a: Leave) => c?.absence?.kind === a.kind && (a.kind === 'PERSONAL' || c.absence.receipt === a.receipt);
  return (
    <BottomSheet open={!!c} onClose={onClose} title={c ? `${dayLabel(c.date)}${c.holiday ? `・${c.holiday_name || '放假'}` : ''}` : ''}>
      {c && (
        <div className="flex flex-col gap-4">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[16px]">
            <dt className="text-ink-2">到達・離開</dt>
            <dd className="text-ink">{c.stays.length ? c.stays.map(stayText).join('、') : '無紀錄'}</dd>
            {c.absence && (<><dt className="text-ink-2">請假</dt><dd className="text-ink">{leaveText}</dd></>)}
            {c.arrangements.length > 0 && (<><dt className="text-ink-2">約好的</dt><dd className="text-ink">{c.arrangements.map((a) => `${KIND[a.kind]}${a.start_time ? ` ${a.start_time}` : ''}${a.end_time ? `–${a.end_time}` : ''}`).join('、')}</dd></>)}
          </dl>
          <div>
            <p className="text-[15px] text-ink-2 mb-1">這天另外計算的費用</p>
            {mine.length === 0 ? <p className="text-[16px] text-ink">無{c.stays.length ? '（在月費裡）' : ''}</p> : (
              <ul className="rounded-[18px] bg-paper border border-rule px-3">
                {mine.map((l, i) => (
                  <li key={l.key} className={cx('py-2', i > 0 && 'dash-rule bg-top')}>
                    <div className="flex justify-between gap-3 text-[16px] text-ink"><span>{l.label}</span><span className="whitespace-nowrap">{l.amount === null ? '待設定' : money(l.amount)}</span></div>
                    {l.detail && <p className="text-[13px] text-ink-2">{l.detail}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {caregiver && (
            <div className="flex flex-col gap-2">
              <p className="text-[15px] text-ink-2">{c.absence ? '改成' : '這天請假'}</p>
              <div className="grid grid-cols-3 gap-2">
                {([['病假・有收據', { kind: 'SICK', receipt: true }], ['病假・沒收據', { kind: 'SICK', receipt: false }], ['事假', { kind: 'PERSONAL', receipt: false }]] as Array<[string, Leave]>).map(([t, a]) => (
                  <Button key={t} size="sm" variant={same(a) ? 'primary' : 'tonal'} disabled={busy || same(a)} aria-pressed={same(a)} onClick={() => onLeave(c.date, a)}>{t}</Button>
                ))}
              </div>
              {c.absence && <Button variant="ghost" disabled={busy} onClick={() => onLeave(c.date, null)}>取消請假</Button>}
            </div>
          )}
          <Link to={`/timeline?child_id=${childId}&date=${c.date}`} className="text-[15px] text-accent font-heavy">查看這天的日誌</Link>
        </div>
      )}
    </BottomSheet>
  );
};

const ExtraSheet: React.FC<{ open: boolean; bonuses: Array<{ label: string; amount: number | null }>; onClose: () => void; onSave: (x: Extra) => void }> = ({ open, bonuses, onClose, onSave }) => {
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  useEffect(() => { if (open) { setLabel(bonuses[0]?.label || ''); setAmount(bonuses[0]?.amount != null ? String(bonuses[0].amount) : ''); } }, [open, bonuses]);
  return (
    <BottomSheet open={open} onClose={onClose} title="加上禮金或其他項目"
      footer={<Button block size="lg" disabled={!label.trim()} onClick={() => onSave({ key: `x${Date.now().toString(36)}`, label: label.trim(), amount: amount === '' ? null : Number(amount) })}>加上</Button>}>
      <div className="flex flex-col gap-4">
        {bonuses.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {bonuses.map((x) => (
              <button key={x.label} type="button" onClick={() => { setLabel(x.label); setAmount(x.amount != null ? String(x.amount) : ''); }}
                className={cx('h-11 px-4 rounded-full border-2 text-[15px]', label === x.label ? 'bg-sun-soft border-sun text-ink' : 'bg-paper-raised border-rule text-ink')}>{x.label}</button>
            ))}
          </div>
        )}
        <label className="flex flex-col gap-1 text-[15px] text-ink">名稱<TextInput value={label} maxLength={20} onChange={(e) => setLabel(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-[15px] text-ink">金額
          <TextInput inputMode="numeric" value={amount} placeholder="還沒決定可以先留空" onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))} />
        </label>
        <p className="text-[14px] text-ink-2">金額空白的話帳單會寫「待設定」，填寫後才能送出</p>
      </div>
    </BottomSheet>
  );
};
