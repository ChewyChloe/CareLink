import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { BottomSheet, Button, CareIcon, EmptyState, ErrorState, InlineAlert, LoadingState, Page, TextInput, useToast } from '../components/ui';
import { api } from '../lib/api';
import { cx } from '../lib/cx';
import { useApi } from '../lib/useApi';

type Urgency = 'DONE' | 'OK' | 'SOON' | 'URGENT' | 'OVERDUE' | 'UNSET';
interface Doc {
  kind: string; label: string; ask: string; rule: string; source: string; todo: string; every_years?: number;
  due_date: string | null; hours: number | null; days_left: number | null; urgency: Urgency; status: string; points: number | null;
}
interface Task {
  id: string; kind: string; child: string; child_id: string | null; label: string; docs: string[]; source: string; deadline: string;
  happened_on: string; due_on: string; open: boolean; done: boolean; skipped: boolean; urgency: Urgency; status: string; points: number | null;
}
export interface PaperworkResponse {
  today: string; city: string | null; documents: Doc[]; tasks: Task[]; open_count: number;
  records: { attended: number; recorded: number; missing: Array<{ child: string; date: string }> };
  points_note: string; national_note: string; training_hours: number;
}

const PILL: Record<Urgency, string> = {
  DONE: 'bg-ok-soft text-ok', OK: 'bg-well text-ink-2', SOON: 'bg-sun-mid text-ink', URGENT: 'bg-accent-soft text-accent', OVERDUE: 'bg-accent text-paper', UNSET: 'bg-well text-ink-2',
};
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const full = (d: string) => `${d.slice(0, 4)}/${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

/**
 * 文件與期限: what the caregiver owes her 居家托育服務中心, in one list. Reports that fell due from
 * something recorded here (a child started, the hours changed, an illness) and the dated papers
 * she renews herself. She ticks each off once sent; nothing goes to the centre from here.
 */
export function PaperworkPage() {
  const toast = useToast();
  const res = useApi<PaperworkResponse>('/api/compliance');
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<Doc | null>(null);
  const [showDone, setShowDone] = useState(false);

  async function act(id: string, path: string, body: unknown, done: string) {
    setBusy(id);
    try { res.setData(await api<PaperworkResponse>(path, { method: 'PUT', body })); toast(done); return true; }
    catch (e) { toast((e as Error).message); return false; }
    finally { setBusy(null); }
  }

  const body = () => {
    if (res.error && !res.data) {
      return res.error.status === 403
        ? <EmptyState icon="assignment" title="這一頁是給保母用的" description="保母要送給居家托育服務中心的文件和期限會列在這裡" />
        : <ErrorState message={`載入失敗：${res.error.message}`} onRetry={res.reload} />;
    }
    if (!res.data) return <LoadingState label="載入文件與期限" rows={4} />;
    const d = res.data;
    const open = d.tasks.filter((t) => t.open);
    const closed = d.tasks.filter((t) => !t.open);
    return (
      <>
        <section aria-labelledby="pw-tasks" className="flex flex-col gap-2">
          <h2 id="pw-tasks" className="text-[22px] font-heavy text-ink">要交給居托中心的文件</h2>
          {open.length === 0 ? (
            <p className="rounded-[22px] bg-ok-soft px-4 py-4 text-[17px] text-ink">目前沒有需要繳交的文件。有新收托、停托或修改時間時，會自動列在這裡</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {open.map((t) => (
                <li key={t.id} className="rounded-[22px] bg-paper-raised border border-rule px-4 py-4 flex flex-col gap-2">
                  <div className="flex items-start gap-2">
                    <p className="flex-1 min-w-0 text-[18px] text-ink font-heavy" style={{ textWrap: 'balance' } as React.CSSProperties}>{t.child}：{t.label}</p>
                    <span className={cx('inline-flex h-7 items-center px-3 rounded-full text-[13px] whitespace-nowrap', PILL[t.urgency])}>{t.status}</span>
                  </div>
                  <p className="text-[14px] text-ink-2">{md(t.happened_on)} 發生，{t.deadline}要送出，最晚 {md(t.due_on)}</p>
                  {t.points && <p className="text-[14px] text-accent">臺北市逾期記 {t.points} 分</p>}
                  <ul className="list-disc pl-5 text-[16px] text-ink">{t.docs.map((x) => <li key={x}>{x}</li>)}</ul>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button loading={busy === t.id} onClick={() => act(t.id, `/api/compliance/tasks/${t.id}`, { state: 'DONE' }, '已記錄')}>已送出</Button>
                    <Button variant="ghost" disabled={busy === t.id} onClick={() => act(t.id, `/api/compliance/tasks/${t.id}`, { state: 'SKIPPED' }, '好，不再提醒')}>這次不用送出</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {closed.length > 0 && (
            <>
              <button type="button" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)} className="self-start min-h-[44px] text-[15px] text-accent font-heavy">{showDone ? '收起' : `最近處理過的 ${closed.length} 件`}</button>
              {showDone && (
                <ul className="rounded-[22px] bg-paper-raised border border-rule px-4">
                  {closed.map((t, i) => (
                    <li key={t.id} className={cx('py-3 flex items-center gap-3', i > 0 && 'dash-rule bg-top')}>
                      <span className="flex-1 min-w-0 text-[16px] text-ink-2">{t.child}：{t.label}（{t.status}）</span>
                      <Button size="sm" variant="ghost" disabled={busy === t.id} onClick={() => act(t.id, `/api/compliance/tasks/${t.id}`, { state: 'OPEN' }, '已改回未送出')}>改回未送出</Button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>

        <section aria-labelledby="pw-docs" className="flex flex-col gap-2">
          <h2 id="pw-docs" className="text-[22px] font-heavy text-ink">我的證件和期限</h2>
          <ul className="rounded-[22px] bg-paper-raised border border-rule px-4">
            {d.documents.map((doc, i) => (
              <li key={doc.kind} className={cx(i > 0 && 'dash-rule bg-top')}>
                <button type="button" onClick={() => setEditing(doc)} className="w-full py-3 flex flex-col gap-1 text-left focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink">
                  <span className="flex items-center gap-2">
                    <span className="flex-1 min-w-0 text-[18px] text-ink">{doc.label}</span>
                    <span className={cx('inline-flex h-7 items-center px-3 rounded-full text-[13px] whitespace-nowrap', PILL[doc.urgency])}>{doc.urgency === 'UNSET' ? '請填寫' : doc.due_date ? full(doc.due_date) : doc.urgency === 'DONE' ? '夠了' : '還沒滿'}</span>
                  </span>
                  <span className="text-[15px] text-ink-2">{doc.status}</span>
                  {doc.points && doc.urgency !== 'DONE' && doc.urgency !== 'OK' && <span className="text-[14px] text-accent">臺北市逾期記 {doc.points} 分</span>}
                </button>
              </li>
            ))}
          </ul>
          <p className="text-[14px] text-ink-2">快到期時會在早上用 LINE 提醒你一次，不會每天吵</p>
        </section>

        <section aria-labelledby="pw-records" className="flex flex-col gap-2">
          <h2 id="pw-records" className="text-[22px] font-heavy text-ink">生活紀錄</h2>
          <div className="rounded-[22px] bg-paper-raised border border-rule px-4 py-4 flex flex-col gap-2">
            {d.records.attended === 0 ? <p className="text-[16px] text-ink-2">最近 30 天還沒有到托紀錄</p> : (
              <>
                <p className="text-[17px] text-ink">最近 30 天有來的 {d.records.attended} 天裡，{d.records.recorded} 天有紀錄</p>
                {d.records.missing.length > 0 ? (
                  <>
                    <p className="text-[15px] text-ink-2">這幾天只有到離時間，補上一筆就有紀錄</p>
                    <div className="flex flex-wrap gap-2">
                      {d.records.missing.map((m) => <span key={`${m.child}${m.date}`} className="inline-flex h-9 items-center px-3 rounded-full bg-sun-soft text-ink text-[15px]">{m.child} {md(m.date)}</span>)}
                    </div>
                  </>
                ) : <p className="text-[15px] text-ok">每天都有紀錄</p>}
              </>
            )}
            <Link to="/visit-pack" className="text-[15px] text-accent font-heavy">訪視員來的時候，列印一份訪視資料</Link>
          </div>
        </section>

        <InlineAlert tone="info" title="這些期限怎麼來的">
          <p>期限照《居家式托育服務提供者登記及管理辦法》。{d.points_note}</p>
          <p className="mt-1">{d.national_note}</p>
          <p className="mt-1">每個居托中心需要的表單不完全相同，請以你的中心公告為準。這裡只提供提醒，不會替你送出文件</p>
          {!d.city && <Link to="/holidays" className="text-accent font-heavy">前往填寫縣市</Link>}
        </InlineAlert>

        <DocSheet doc={editing} hoursNeeded={d.training_hours} busy={busy === 'doc'} onClose={() => setEditing(null)}
          onSave={async (input) => { if (editing && await act('doc', `/api/compliance/documents/${editing.kind}`, input, '已儲存')) setEditing(null); }} />
      </>
    );
  };

  return (
    <Page title="文件與期限" back plainBack>
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-3">
          <CareIcon name="journal" size={56} />
          <p className="text-[15px] text-ink-2 flex-1">系統會整理居托中心需要的文件和繳交期限</p>
        </div>
        {body()}
      </div>
    </Page>
  );
}

const DocSheet: React.FC<{
  doc: Doc | null; hoursNeeded: number; busy: boolean; onClose: () => void;
  onSave: (input: { due_date?: string | null; last_date?: string | null; hours?: number | null }) => void;
}> = ({ doc, hoursNeeded, busy, onClose, onSave }) => {
  const [due, setDue] = useState('');
  const [last, setLast] = useState('');
  const [hours, setHours] = useState('');
  React.useEffect(() => { setDue(doc?.due_date || ''); setLast(''); setHours(doc?.hours != null ? String(doc.hours) : ''); }, [doc]);
  const training = doc?.kind === 'TRAINING';
  return (
    <BottomSheet open={!!doc} onClose={onClose} title={doc?.label || ''}
      footer={<Button block size="lg" loading={busy} onClick={() => onSave(training ? { hours: hours === '' ? null : Number(hours) } : last ? { last_date: last } : { due_date: due || null })}>儲存</Button>}>
      {doc && (
        <div className="flex flex-col gap-4">
          <p className="text-[16px] text-ink">{doc.rule}</p>
          {training ? (
            <label className="flex flex-col gap-1 text-[15px] text-ink">今年上了幾小時（要 {hoursNeeded} 小時）
              <TextInput inputMode="numeric" value={hours} placeholder="0" onChange={(e) => setHours(e.target.value.replace(/[^\d]/g, ''))} className="text-[18px]" />
            </label>
          ) : (
            <>
              <label className="flex flex-col gap-1 text-[15px] text-ink">{doc.ask}
                <TextInput type="date" value={due} onChange={(e) => { setDue(e.target.value); setLast(''); }} />
              </label>
              {doc.every_years && (
                <label className="flex flex-col gap-1 text-[15px] text-ink">不記得的話，請填寫上次的日期，系統會自動計算 {doc.every_years} 年後的期限
                  <TextInput type="date" value={last} onChange={(e) => setLast(e.target.value)} />
                </label>
              )}
            </>
          )}
          <p className="text-[15px] text-ink-2">{doc.todo}</p>
          <p className="text-[13px] text-ink-2">依據：{doc.source}</p>
        </div>
      )}
    </BottomSheet>
  );
};
