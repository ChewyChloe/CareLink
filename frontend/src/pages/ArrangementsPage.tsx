import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import {
  BottomSheet, Button, CareIcon, ChildTabs, ChoiceChips, EmptyState, ErrorState, Field, InlineAlert, LoadingState, Page, TextArea, TextInput, useToast,
} from '../components/ui';
import { api } from '../lib/api';
import { cx } from '../lib/cx';
import { useApi } from '../lib/useApi';

type Kind = 'TEMP' | 'OVERTIME' | 'NIGHT';
type Status = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED';
export interface Arrangement {
  id: string;
  child_id: string;
  care_date: string;
  kind: Kind;
  start_time: string | null;
  end_time: string | null;
  note: string | null;
  status: Status;
  requested_role: 'GUARDIAN' | 'CAREGIVER';
  requested_by_me: boolean;
  response_note: string | null;
  summary: string;
  can_respond: boolean;
  can_cancel: boolean;
  can_change?: boolean;
  lock_version: number;
}
interface Day { date: string; holiday: boolean; source: string; name: string | null }

const KIND: Record<Kind, { label: string; hint: string }> = {
  TEMP: { label: '臨托', hint: '平常沒來的日子，或是假日' },
  OVERTIME: { label: '延托', hint: '平常收托的日子，晚一點接' },
  NIGHT: { label: '夜托', hint: '晚上住保母家，隔天早上接' },
};
const SIDE = { GUARDIAN: '家長', CAREGIVER: '保母' } as const;
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const todayKey = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const dayLabel = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}（${WEEK[new Date(`${d}T00:00:00Z`).getUTCDay()]}）`;

/** The times of an arrangement in words, without the date. */
function timeText(a: Pick<Arrangement, 'kind' | 'start_time' | 'end_time'>) {
  if (a.kind === 'OVERTIME') return a.end_time ? `${a.end_time} 接` : '';
  if (a.kind === 'NIGHT') return [a.start_time && `${a.start_time} 起`, a.end_time && `隔天 ${a.end_time} 接`].filter(Boolean).join('，');
  return a.start_time || a.end_time ? `${a.start_time || ''}–${a.end_time || ''}` : '';
}

/** Where an arrangement stands, from the reader's side. */
function statusText(a: Arrangement): { text: string; tone: string } {
  const asker = SIDE[a.requested_role];
  const answerer = a.requested_role === 'GUARDIAN' ? '保母' : '家長';
  switch (a.status) {
    case 'ACCEPTED': return { text: '說好了', tone: 'bg-ok-soft' };
    case 'DECLINED': return { text: `${answerer}這次沒辦法`, tone: 'bg-accent-soft' };
    case 'CANCELLED': return { text: `${asker}取消了`, tone: 'bg-well' };
    default: return { text: `等${answerer}回覆`, tone: 'bg-sun-soft' };
  }
}

/**
 * 托育安排: 臨托, 延托 and 夜托 agreed ahead. Either side asks; the other side gets a LINE card
 * and answers here or right on the card. Nothing on this page is a price.
 */
export function ArrangementsPage() {
  const { user, login } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const grants = (user?.grants || []).filter((g) => g.role === 'GUARDIAN' || g.role === 'CAREGIVER');
  const requested = params.get('child_id');
  const grant = grants.find((g) => g.childId === requested) || grants[0];
  const childId = grant?.childId;
  const childName = grant?.childAlias || '寶寶';
  const role = grant?.role as 'GUARDIAN' | 'CAREGIVER' | undefined;
  const other = role === 'CAREGIVER' ? '家長' : '保母';

  const list = useApi<Arrangement[]>(childId ? `/api/children/${childId}/arrangements` : null);
  const [asking, setAsking] = useState(false);
  const [declining, setDeclining] = useState<Arrangement | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);
  const [changing, setChanging] = useState<Arrangement | null>(null);

  useEffect(() => { setAsking(false); setDeclining(null); setError(''); setConfirmCancel(null); }, [childId]);
  const selectChild = (id: string) => { const p = new URLSearchParams(params); p.set('child_id', id); setParams(p, { replace: true }); };

  const replace = (a: Arrangement) => list.setData((list.data || []).map((x) => (x.id === a.id ? a : x)));

  async function answer(a: Arrangement, decision: 'ACCEPT' | 'DECLINE', note?: string) {
    setBusy(a.id); setError('');
    try {
      replace(await api<Arrangement>(`/api/arrangements/${a.id}/respond`, { method: 'POST', body: { decision, note: note || undefined, lock_version: a.lock_version } }));
      setDeclining(null);
      toast(decision === 'ACCEPT' ? `已回覆可以，${other}會收到通知` : `已回覆這次沒辦法，${other}會收到通知`);
    } catch (e) {
      setError(`回覆失敗：${(e as Error).message}`);
      list.reload();
    } finally { setBusy(null); }
  }

  async function change(a: Arrangement, start: string, end: string) {
    setBusy(a.id); setError('');
    try {
      replace(await api<Arrangement>(`/api/arrangements/${a.id}/change`, { method: 'POST', body: { start_time: start || null, end_time: end || null, lock_version: a.lock_version } }));
      setChanging(null);
      toast(`已送出新的時間，等${other}回覆`);
    } catch (e) {
      setError(`修改失敗：${(e as Error).message}`);
      list.reload();
    } finally { setBusy(null); }
  }

  async function cancel(a: Arrangement) {
    setBusy(a.id); setError('');
    try {
      replace(await api<Arrangement>(`/api/arrangements/${a.id}/cancel`, { method: 'POST' }));
      setConfirmCancel(null);
      toast(`已取消，${other}會收到通知`);
    } catch (e) {
      setError(`取消失敗：${(e as Error).message}`);
      list.reload();
    } finally { setBusy(null); }
  }

  const body = () => {
    if (!user) return <EmptyState icon="login" title="請先登入" description="登入 LINE 後才能安排臨托、延托" action={<Button onClick={login}>以 LINE 登入</Button>} />;
    if (!childId) return <EmptyState icon="child_care" title="還沒有可以安排的孩子" description="接受照護邀請後，就能在這裡和對方說好臨托、延托、夜托" />;
    const items = list.data || [];
    const toAnswer = items.filter((a) => a.can_respond);
    const rest = items.filter((a) => !a.can_respond && a.status !== 'CANCELLED');
    const cancelled = items.filter((a) => a.status === 'CANCELLED');
    return (
      <>
        <section className="rounded-[22px] bg-sun-soft pl-5 pr-3 py-4 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <h2 className="text-[24px] leading-8 text-ink font-heavy">要多托一下嗎？</h2>
            <p className="text-[15px] leading-6 text-ink-2 mt-1">臨托、延托、夜托先在這裡說好，{other}會收到 LINE，可以直接在 LINE 上回覆</p>
          </div>
          <CareIcon name="calendar" size={84} />
        </section>
        <Button block size="lg" sticker={<CareIcon name="add" size={28} />} onClick={() => setAsking(true)}>提出安排</Button>

        {error && <InlineAlert tone="error">{error}</InlineAlert>}

        {list.error && !list.data ? <ErrorState message={`載入失敗：${list.error.message}`} onRetry={list.reload} />
          : !list.data ? <LoadingState label="載入托育安排" rows={2} />
          : (
            <>
              {toAnswer.length > 0 && (
                <section aria-labelledby="ar-answer" className="flex flex-col gap-3">
                  <h2 id="ar-answer" className="text-[20px] text-ink font-heavy">等你回覆</h2>
                  {toAnswer.map((a) => (
                    <article key={a.id} className="rounded-[22px] bg-paper-raised border-2 border-sun px-4 py-4 flex flex-col gap-3">
                      <div>
                        <p className="text-[14px] text-ink-2">{SIDE[a.requested_role]}想安排{KIND[a.kind].label}</p>
                        <p className="text-[24px] leading-8 text-ink font-heavy mt-0.5">{dayLabel(a.care_date)} {KIND[a.kind].label}</p>
                        {timeText(a) && <p className="text-[18px] text-ink">{timeText(a)}</p>}
                        {a.note && <p className="text-[15px] text-ink-2 mt-1">備註：{a.note}</p>}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <Button loading={busy === a.id} disabled={Boolean(busy)} onClick={() => answer(a, 'ACCEPT')}>可以</Button>
                        <Button variant="tonal" disabled={Boolean(busy)} onClick={() => setDeclining(a)}>這次沒辦法</Button>
                      </div>
                    </article>
                  ))}
                </section>
              )}

              <section aria-labelledby="ar-next" className="flex flex-col gap-3">
                <h2 id="ar-next" className="text-[20px] text-ink font-heavy">接下來的安排</h2>
                {rest.length === 0 ? (
                  <p className="text-[15px] text-ink-2">還沒有安排。需要臨托、延托或夜托時，按上方的「提出安排」</p>
                ) : (
                  <ul className="flex flex-col rounded-[20px] bg-paper-raised border border-rule px-4">
                    {rest.map((a, i) => {
                      const st = statusText(a);
                      return (
                        <li key={a.id} className={cx('py-3 flex flex-col gap-2', i > 0 && 'dash-rule bg-top')}>
                          <div className="flex items-start gap-3">
                            <span className="flex-1 min-w-0">
                              <span className="block text-[18px] text-ink">{dayLabel(a.care_date)} {KIND[a.kind].label}</span>
                              <span className="block text-[15px] text-ink-2">{[timeText(a), a.requested_by_me ? '你提出的' : `${SIDE[a.requested_role]}提出的`].filter(Boolean).join('・')}</span>
                              {a.note && <span className="block text-[14px] text-ink-2">備註：{a.note}</span>}
                              {a.response_note && <span className="block text-[14px] text-ink-2">回覆：{a.response_note}</span>}
                            </span>
                            <span className={cx('shrink-0 rounded-full px-3 py-1 text-[14px] text-ink', st.tone)}>{st.text}</span>
                          </div>
                          {a.can_cancel && (confirmCancel === a.id ? (
                            <div className="flex items-center gap-2">
                              <span className="flex-1 text-[15px] text-ink">確定要取消？{other}會收到通知</span>
                              <Button size="sm" variant="danger" loading={busy === a.id} disabled={Boolean(busy)} onClick={() => cancel(a)}>取消安排</Button>
                              <Button size="sm" variant="ghost" onClick={() => setConfirmCancel(null)}>不要</Button>
                            </div>
                          ) : (
                            <div className="flex gap-2">
                              {a.can_change && <Button size="sm" variant="tonal" onClick={() => setChanging(a)}>修改時間</Button>}
                              <Button size="sm" variant="tonal" onClick={() => setConfirmCancel(a.id)}>取消這個安排</Button>
                            </div>
                          ))}
                          {!a.can_cancel && a.can_change && <Button size="sm" variant="tonal" className="self-start" onClick={() => setChanging(a)}>修改時間</Button>}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {changing && <ChangeSheet a={changing} busy={busy === changing.id} other={other} onClose={() => setChanging(null)} onSave={(st, en) => change(changing, st, en)} />}

              {cancelled.length > 0 && (
                <p className="text-[14px] text-ink-2">已取消：{cancelled.map((a) => `${dayLabel(a.care_date)} ${KIND[a.kind].label}`).join('、')}</p>
              )}
            </>
          )}
      </>
    );
  };

  return (
    <Page
      title="托育安排"
      subtitle={grants.length === 1 ? childName : undefined}
      back="/children"
      plainBack
      headerExtra={grants.length > 1 ? (
        <ChildTabs items={grants.map((g) => ({ id: g.childId, name: g.childAlias || '寶寶' }))} value={childId} onChange={selectChild} className="pt-3" />
      ) : undefined}
    >
      <div className="flex flex-col gap-5">{body()}</div>
      {childId && role && (
        <AskSheet
          open={asking}
          childId={childId}
          childName={childName}
          other={other}
          existing={list.data || []}
          onClose={() => setAsking(false)}
          onCreated={(a) => { list.setData([...(list.data || []), a].sort((x, y) => x.care_date.localeCompare(y.care_date))); setAsking(false); toast(`已送出，${other}會收到 LINE`); }}
        />
      )}
      <DeclineSheet arrangement={declining} busy={Boolean(busy)} onClose={() => setDeclining(null)} onSend={(note) => declining && answer(declining, 'DECLINE', note)} />
    </Page>
  );
}

const DEFAULT_TIMES: Record<Kind, { start: string; end: string }> = {
  TEMP: { start: '08:00', end: '17:00' },
  OVERTIME: { start: '', end: '19:00' },
  NIGHT: { start: '19:00', end: '07:00' },
};

const AskSheet: React.FC<{
  open: boolean;
  childId: string;
  childName: string;
  other: string;
  existing: Arrangement[];
  onClose: () => void;
  onCreated: (a: Arrangement) => void;
}> = ({ open, childId, childName, other, existing, onClose, onCreated }) => {
  const today = useMemo(todayKey, [open]);
  const [kind, setKind] = useState<Kind>('OVERTIME');
  const [date, setDate] = useState(today);
  const [start, setStart] = useState(DEFAULT_TIMES.OVERTIME.start);
  const [end, setEnd] = useState(DEFAULT_TIMES.OVERTIME.end);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const days = useApi<Day[]>(open ? `/api/calendar/days?from=${today}&to=${plus(today, 120)}&child_id=${childId}` : null);

  useEffect(() => { if (open) { setKind('OVERTIME'); setDate(today); setStart(''); setEnd('19:00'); setNote(''); setError(''); } }, [open, today]);
  const pickKind = (k: Kind) => { setKind(k); setStart(DEFAULT_TIMES[k].start); setEnd(DEFAULT_TIMES[k].end); setError(''); };

  const day = days.data?.find((d) => d.date === date);
  const dayNote = !date ? '' : !day ? '' : day.holiday ? `${dayLabel(date)} 是假日${day.name ? `（${day.name}）` : ''}` : `${dayLabel(date)} 照常收托`;
  const same = existing.find((a) => a.care_date === date && a.kind === kind && (a.status === 'PENDING' || a.status === 'ACCEPTED'));
  const quick = [0, 1, 2].map((n) => plus(today, n));

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!date) { setError('請選擇日期'); return; }
    if (kind === 'OVERTIME' && !end) { setError('延托請填寫預計幾點接'); return; }
    if (kind === 'TEMP' && start && end && end <= start) { setError('接回時間要晚於開始時間'); return; }
    setSending(true); setError('');
    try {
      onCreated(await api<Arrangement>(`/api/children/${childId}/arrangements`, {
        method: 'POST',
        body: { care_date: date, kind, start_time: kind === 'OVERTIME' ? undefined : start || undefined, end_time: end || undefined, note: note.trim() || undefined },
      }));
    } catch (err) { setError((err as Error).message); }
    finally { setSending(false); }
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={`幫${childName}提出安排`}
      icon={<CareIcon name="calendar" size={40} />}
      footer={<Button type="submit" form="ask-arrangement" block size="lg" loading={sending}>送出，請{other}確認</Button>}
    >
      <form id="ask-arrangement" onSubmit={send} className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <ChoiceChips label="要哪一種" value={kind} onChange={pickKind} options={(Object.keys(KIND) as Kind[]).map((k) => ({ value: k, label: KIND[k].label }))} />
          <p className="text-[15px] text-ink-2">{KIND[kind].hint}</p>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-[15px] text-ink font-medium-ink">哪一天</span>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="快速選擇日期">
            {quick.map((d, i) => (
              <button key={d} type="button" role="radio" aria-checked={date === d} onClick={() => setDate(d)}
                className={cx('min-h-[48px] rounded-2xl border-2 text-[15px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
                  date === d ? 'bg-sun-soft border-sun text-ink font-medium-ink' : 'bg-paper-raised border-rule text-ink')}>
                {['今天', '明天', '後天'][i]}<span className="block text-[13px] text-ink-2">{dayLabel(d)}</span>
              </button>
            ))}
          </div>
          <TextInput type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} aria-label="其他日期" />
          {dayNote && <p className={cx('text-[15px]', day?.holiday ? 'text-ink font-medium-ink' : 'text-ink-2')}>{dayNote}</p>}
          {day?.holiday && kind === 'OVERTIME' && (
            <div className="rounded-2xl bg-sun-soft px-4 py-3 flex flex-col gap-2">
              <p className="text-[15px] text-ink">這天放假，保母平常不收托，所以不算延托。這天要托的話，請選擇「臨托」（假日臨托）</p>
              <Button type="button" size="sm" variant="tonal" className="self-start" onClick={() => pickKind('TEMP')}>改成臨托</Button>
            </div>
          )}
        </div>

        <div className={cx('grid gap-3', kind === 'OVERTIME' ? 'grid-cols-1' : 'grid-cols-2')}>
          {kind !== 'OVERTIME' && (
            <Field label={kind === 'NIGHT' ? '晚上幾點開始' : '幾點送來'}>{(id) => <TextInput id={id} type="time" value={start} onChange={(e) => setStart(e.target.value)} />}</Field>
          )}
          <Field label={kind === 'NIGHT' ? '隔天早上幾點接' : kind === 'OVERTIME' ? '預計幾點接' : '幾點接'}>
            {(id) => <TextInput id={id} type="time" value={end} onChange={(e) => setEnd(e.target.value)} required={kind === 'OVERTIME'} />}
          </Field>
        </div>

        <Field label="備註（選填）" hint="例如：要開會、會帶晚餐">
          {(id) => <TextArea id={id} rows={2} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>

        {same && <InlineAlert tone="warning">{dayLabel(date)} 已經有一筆{KIND[kind].label}（{statusText(same).text}），確定要再提一筆嗎？</InlineAlert>}
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
      </form>
    </BottomSheet>
  );
};

const DeclineSheet: React.FC<{ arrangement: Arrangement | null; busy: boolean; onClose: () => void; onSend: (note: string) => void }> = ({ arrangement, busy, onClose, onSend }) => {
  const [note, setNote] = useState('');
  useEffect(() => setNote(''), [arrangement?.id]);
  return (
    <BottomSheet
      open={Boolean(arrangement)}
      onClose={onClose}
      title="這次沒辦法"
      footer={<Button block size="lg" loading={busy} onClick={() => onSend(note.trim())}>送出回覆</Button>}
    >
      {arrangement && (
        <div className="flex flex-col gap-3">
          <p className="text-[17px] text-ink">{dayLabel(arrangement.care_date)} {KIND[arrangement.kind].label} {timeText(arrangement)}</p>
          <Field label="留言（選填）" hint="例如：那天要帶孩子回診，下週二可以">
            {(id) => <TextArea id={id} rows={3} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />}
          </Field>
        </div>
      )}
    </BottomSheet>
  );
};

/** Change the times of an arrangement; it goes back to the other side to answer. */
function ChangeSheet({ a, busy, other, onClose, onSave }: { a: Arrangement; busy: boolean; other: string; onClose: () => void; onSave: (start: string, end: string) => void }) {
  const [start, setStart] = useState(a.start_time || '');
  const [end, setEnd] = useState(a.end_time || '');
  const same = start === (a.start_time || '') && end === (a.end_time || '');
  return (
    <BottomSheet open onClose={() => { if (!busy) onClose(); }} title={`改${dayLabel(a.care_date)}${KIND[a.kind].label}的時間`}
      footer={<Button size="lg" block loading={busy} disabled={same || (a.kind === 'OVERTIME' && !end)} onClick={() => onSave(start, end)}>送出新的時間</Button>}>
      <div className="flex flex-col gap-4">
        {a.kind !== 'OVERTIME' && <Field label={a.kind === 'NIGHT' ? '晚上幾點開始' : '幾點送來'}>{(id) => <TextInput id={id} type="time" value={start} onChange={(e) => setStart(e.target.value)} />}</Field>}
        <Field label={a.kind === 'NIGHT' ? '隔天早上幾點接' : a.kind === 'OVERTIME' ? '預計幾點接' : '幾點接'}>
          {(id) => <TextInput id={id} type="time" value={end} onChange={(e) => setEnd(e.target.value)} />}
        </Field>
        <p className="text-[15px] text-ink-2">送出後會等{other}再回覆一次，{other}會收到 LINE</p>
      </div>
    </BottomSheet>
  );
}
