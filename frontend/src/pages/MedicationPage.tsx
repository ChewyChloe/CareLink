import { useState } from 'react';
import { BottomSheet, Button, CareIcon, ChildTabs, Chip, EmptyState, ErrorState, Field, InlineAlert, LoadingState, NumberStepper, Page, TextInput, useToast } from '../components/ui';
import { api } from '../lib/api';
import { getTodayKey } from '../lib/calendar-utils';
import { useApi } from '../lib/useApi';
import { useMyChild } from '../lib/useMyChild';

export interface MedOrder {
  id: string; medicine_name: string; dosage_text: string; note: string | null; due_at: string;
  status: 'PENDING' | 'SEEN' | 'GIVEN' | 'SKIPPED' | 'CANCELLED';
  seen_at: string | null; done_at: string | null; skip_reason: string | null;
}
interface MedList { side: 'CAREGIVER' | 'PARENT'; orders: MedOrder[] }

export const MAX_DOSES = 12;
const parts = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const at = (iso: string) => parts.format(new Date(iso));
const clock = (iso: string) => at(iso).split(' ').pop()!;
const isOpen = (o: MedOrder) => o.status === 'PENDING' || o.status === 'SEEN';

/** Every dose from the first day, at the same times each day; the ones already past are left out. */
export function doseTimes(from: string, days: number, times: string[], now = Date.now()): string[] {
  const out: string[] = [];
  for (let d = 0; d < days; d++) {
    const date = new Date(Date.parse(`${from}T00:00:00Z`) + d * 864e5).toISOString().slice(0, 10);
    for (const t of [...new Set(times.filter(Boolean))].sort()) {
      const iso = new Date(`${date}T${t}:00+08:00`);
      if (iso.getTime() > now) out.push(iso.toISOString());
    }
  }
  return out;
}

const STATUS: Record<MedOrder['status'], { text: string; tone: 'primary' | 'success' | 'error' | 'neutral' }> = {
  PENDING: { text: '保母還沒查看', tone: 'neutral' }, SEEN: { text: '保母看過了', tone: 'primary' },
  GIVEN: { text: '餵完了', tone: 'success' }, SKIPPED: { text: '沒有餵', tone: 'error' }, CANCELLED: { text: '家長取消', tone: 'neutral' },
};

/** 餵藥單: parents write it, the caregiver confirms reading it, then reports each dose with one more check. */
export function MedicationPage() {
  const { user, login, kids, child, select } = useMyChild();
  const toast = useToast();
  const res = useApi<MedList>(child ? `/api/children/${child.id}/medication-orders` : null);
  const [sheet, setSheet] = useState<{ kind: 'given' | 'skip' | 'cancel'; order: MedOrder } | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const empty = { name: '', dose: '', note: '', from: getTodayKey(), days: '1', times: [''] };
  const [form, setForm] = useState(empty);

  async function act(path: string, body: unknown, failed: string) {
    setBusy(true); setError('');
    try {
      const r = await api<{ message?: string }>(path, { method: 'POST', body: body || {} });
      if (r?.message) toast(r.message);
      setSheet(null); setReason(''); res.reload();
      return true;
    } catch (e) { setError(`${failed}：${(e as Error).message}`); return false; } finally { setBusy(false); }
  }

  const doses = doseTimes(form.from, Math.min(14, Math.max(1, Number(form.days) || 1)), form.times);
  const create = async () => {
    if (!child) return;
    if (await act(`/api/children/${child.id}/medication-orders`, { medicine_name: form.name.trim(), dosage_text: form.dose.trim(), note: form.note.trim() || undefined, due_at: doses }, '沒有送出')) {
      setAdding(false); setForm(empty); toast('已傳給保母，看過後會顯示在這裡');
    }
  };

  const body = () => {
    if (!user) return <EmptyState icon="login" title="請先登入" action={<Button onClick={login}>以 LINE 登入</Button>} />;
    if (!child) return <EmptyState icon="child_care" title="還沒有寶寶" />;
    if (res.error && !res.data) return <ErrorState message={`載入失敗：${res.error.message}`} onRetry={res.reload} />;
    if (!res.data) return <LoadingState label="載入餵藥單" rows={2} />;
    const caregiver = res.data.side === 'CAREGIVER';
    const orders = res.data.orders || [];
    const open = orders.filter(isOpen);
    const past = orders.filter((o) => !isOpen(o)).reverse();
    return (
      <>
        <section className="rounded-[22px] bg-sun-soft pl-5 pr-3 py-4 flex items-center gap-3">
          <div className="flex-1">
            <h2 className="text-[24px] leading-8 text-ink font-heavy">{open.length ? `還有 ${open.length} 次要餵` : '現在沒有要餵的藥'}</h2>
            <p className="text-[15px] leading-6 text-ink-2 mt-1">{caregiver ? '時間到會用 LINE 提醒你，餵完按一下就會記錄' : '填寫藥名、劑量和時間，保母看過、餵完都會記錄在這裡'}</p>
          </div>
          <CareIcon name="medicine" size={84} />
        </section>
        {!caregiver && <Button block size="lg" onClick={() => { setError(''); setAdding(true); }}>填寫餵藥單</Button>}
        {caregiver && !open.length && <p className="text-[15px] leading-6 text-ink-2">餵藥單由家長填寫。家長口頭交代時，也請對方在這裡填寫一次，兩邊才對得起來</p>}
        {error && !sheet && !adding && <InlineAlert tone="error">{error}</InlineAlert>}
        {open.length > 0 && (
          <ul aria-label="要餵的藥" className="flex flex-col gap-3">
            {open.map((o) => (
              <li key={o.id} className="rounded-[22px] bg-paper-raised border border-rule p-4 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[22px] leading-8 text-ink font-heavy">{at(o.due_at)}</p>
                    <p className="text-[18px] leading-7 text-ink">{o.medicine_name}，{o.dosage_text}</p>
                    {o.note && <p className="text-[15px] leading-6 text-ink-2">{o.note}</p>}
                  </div>
                  <Chip tone={STATUS[o.status].tone}>{!caregiver ? STATUS[o.status].text : o.status === 'PENDING' ? '新的' : '你看過了'}</Chip>
                </div>
                {caregiver ? (
                  o.status === 'PENDING'
                    ? <Button block loading={busy} onClick={() => act(`/api/medication-orders/${o.id}/seen`, null, '沒有記下來')}>我看過了</Button>
                    : (
                      <div className="grid grid-cols-2 gap-2">
                        <Button variant="outline" onClick={() => { setError(''); setSheet({ kind: 'skip', order: o }); }}>沒有餵</Button>
                        <Button onClick={() => { setError(''); setSheet({ kind: 'given', order: o }); }}>餵完了</Button>
                      </div>
                    )
                ) : <Button variant="outline" onClick={() => { setError(''); setSheet({ kind: 'cancel', order: o }); }}>取消這次</Button>}
              </li>
            ))}
          </ul>
        )}
        {past.length > 0 && (
          <section aria-label="最近兩週" className="flex flex-col gap-2">
            <h2 className="text-[21px] text-ink font-heavy">最近兩週</h2>
            <ul className="rounded-[20px] bg-paper-raised border border-rule px-4 divide-y divide-rule">
              {past.map((o) => (
                <li key={o.id} className="py-3 flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-[16px] leading-6 text-ink">{at(o.due_at)}　{o.medicine_name}，{o.dosage_text}</p>
                    <p className="text-[14px] leading-6 text-ink-2">
                      {o.status === 'GIVEN' && o.done_at ? `${clock(o.done_at)} 餵的` : o.status === 'SKIPPED' ? o.skip_reason || '保母回報沒有餵' : '不用餵了'}
                    </p>
                  </div>
                  <Chip tone={STATUS[o.status].tone}>{STATUS[o.status].text}</Chip>
                </li>
              ))}
            </ul>
          </section>
        )}
      </>
    );
  };

  const o = sheet?.order;
  return (
    <Page title="餵藥單" back="/children" plainBack headerExtra={kids.length > 1 ? <ChildTabs items={kids} value={child?.id} onChange={select} /> : undefined}>
      {body()}
      <BottomSheet open={Boolean(sheet)} onClose={() => setSheet(null)}
        title={sheet?.kind === 'given' ? '再對一次' : sheet?.kind === 'skip' ? '這次沒有餵？' : '取消這次的藥？'}
        footer={o && (
          <div className="flex flex-col gap-2">
            {sheet?.kind === 'given' && <Button block size="lg" loading={busy} onClick={() => act(`/api/medication-orders/${o.id}/given`, null, '沒有記下來')}>都對，餵完了</Button>}
            {sheet?.kind === 'skip' && <Button block size="lg" loading={busy} onClick={() => act(`/api/medication-orders/${o.id}/skip`, { reason: reason.trim() || undefined }, '沒有記下來')}>告訴家長沒有餵</Button>}
            {sheet?.kind === 'cancel' && <Button block size="lg" variant="danger" loading={busy} onClick={() => act(`/api/medication-orders/${o.id}/cancel`, null, '沒有取消')}>取消，通知保母不用餵</Button>}
            <Button block variant="ghost" onClick={() => setSheet(null)}>回去</Button>
          </div>
        )}>
        {o && (
          <div className="flex flex-col gap-4 pt-1">
            <dl className="rounded-[20px] bg-well p-4 grid grid-cols-[4.5rem_1fr] gap-y-2 text-[18px] leading-7 text-ink">
              <dt className="text-ink-2">寶寶</dt><dd>{child?.name}</dd>
              <dt className="text-ink-2">藥名</dt><dd>{o.medicine_name}</dd>
              <dt className="text-ink-2">劑量</dt><dd>{o.dosage_text}</dd>
              <dt className="text-ink-2">時間</dt><dd>{at(o.due_at)}</dd>
              {o.note && <><dt className="text-ink-2">備註</dt><dd>{o.note}</dd></>}
            </dl>
            {sheet?.kind === 'skip' && <Field label="原因（選填）">{(id) => <TextInput id={id} maxLength={200} placeholder="例如 吐出來了、家長接走了" value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>}
            {error && <InlineAlert tone="error">{error}</InlineAlert>}
          </div>
        )}
      </BottomSheet>
      <BottomSheet open={adding} onClose={() => setAdding(false)} title="填寫餵藥單"
        footer={<Button block size="lg" loading={busy} disabled={!form.name.trim() || !form.dose.trim() || !doses.length || doses.length > MAX_DOSES} onClick={create}>{doses.length ? `傳給保母，共 ${doses.length} 次` : '傳給保母'}</Button>}>
        <div className="flex flex-col gap-4 pt-1">
          <Field label="藥名">{(id) => <TextInput id={id} maxLength={60} placeholder="照藥袋上寫的" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
          <Field label="一次的劑量">{(id) => <TextInput id={id} maxLength={60} placeholder="例如 4 ml" value={form.dose} onChange={(e) => setForm({ ...form, dose: e.target.value })} />}</Field>
          <Field label="從哪天開始">{(id) => <TextInput id={id} type="date" min={getTodayKey()} value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value || getTodayKey() })} />}</Field>
          <Field label="連續幾天">{(id) => <NumberStepper id={id} value={form.days} min={1} max={14} unit="天" onChange={(days) => setForm({ ...form, days })} />}</Field>
          <div className="flex flex-col gap-2">
            <p className="text-[15px] text-ink font-medium-ink">每天幾點</p>
            {form.times.map((t, i) => (
              <div key={i} className="flex items-center gap-2">
                <TextInput type="time" aria-label={`第 ${i + 1} 個時間`} value={t} onChange={(e) => setForm({ ...form, times: form.times.map((x, j) => (j === i ? e.target.value : x)) })} />
                {form.times.length > 1 && <Button variant="ghost" size="sm" className="shrink-0" onClick={() => setForm({ ...form, times: form.times.filter((_, j) => j !== i) })}>拿掉</Button>}
              </div>
            ))}
            {form.times.length < 4 && <Button variant="tonal" size="sm" icon="add" className="self-start" onClick={() => setForm({ ...form, times: [...form.times, ''] })}>再新增一個時間</Button>}
          </div>
          <Field label="備註（選填）">{(id) => <TextInput id={id} maxLength={300} placeholder="例如 飯後、要冷藏" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />}</Field>
          {doses.length > MAX_DOSES && <InlineAlert tone="warning">一次最多排 {MAX_DOSES} 次，現在是 {doses.length} 次，請分成兩張填寫</InlineAlert>}
          {form.times.some(Boolean) && !doses.length && <InlineAlert tone="warning">這些時間都已經過了</InlineAlert>}
          {error && <InlineAlert tone="error">{error}</InlineAlert>}
        </div>
      </BottomSheet>
    </Page>
  );
}
