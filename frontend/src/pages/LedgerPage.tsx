import { useEffect, useState } from 'react';
import { Button, Card, CareIcon, ChildTabs, EmptyState, ErrorState, Field, InlineAlert, LoadingState, Page, TextInput } from '../components/ui';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useMyChild } from '../lib/useMyChild';

interface Check { ok: boolean; count: number; since: string | null; last_at: string | null; code: string | null; checked_at: string; problems: string[] }
type Found = { found: false } | { found: true; seq: number; at: string; after: number; ok: boolean; problems: string[] };

const day = (iso: string) => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

/** Works the chain out again and looks up the code on an older printed sheet. For both sides. */
export function LedgerPage() {
  const { user, login, kids, child, select } = useMyChild();
  const res = useApi<Check>(child ? `/api/children/${child.id}/ledger` : null);
  const [code, setCode] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setFound(null); setError(''); setCode(''); }, [child?.id]);

  const find = async () => {
    if (!child) return;
    setBusy(true); setError(''); setFound(null);
    try { setFound(await api<Found>(`/api/children/${child.id}/ledger/find?code=${encodeURIComponent(code)}`)); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const body = () => {
    if (!user) return <EmptyState icon="login" title="請先登入" action={<Button onClick={login}>以 LINE 登入</Button>} />;
    if (!child) return <EmptyState icon="child_care" title="還沒有寶寶" />;
    if (res.error && !res.data) return <ErrorState message={`核對失敗：${res.error.message}`} onRetry={res.reload} />;
    const c = res.data;
    if (!c) return <LoadingState label="核對每一筆紀錄" rows={2} />;
    return (
      <>
        <Card tone={c.ok ? 'ok' : 'peach'} className="flex items-center gap-4">
          <CareIcon name={c.ok ? 'confirm' : 'message'} size={64} />
          <div className="min-w-0">
            <h2 className="text-[22px] leading-8 text-ink font-heavy">{!c.count ? '還沒有紀錄' : c.ok ? '全部對得上' : '有地方對不上'}</h2>
            <p className="text-[15px] leading-6 text-ink-2">{c.count ? `剛剛核對了 ${c.count} 筆，從 ${day(c.since!)} 開始` : '有紀錄之後就能核對'}</p>
          </div>
        </Card>
        {!c.ok && <InlineAlert tone="error" title="請截圖這一頁，聯絡 CareLink 經營者"><ul className="flex flex-col gap-1">{c.problems.map((p) => <li key={p}>{p}</li>)}</ul></InlineAlert>}
        {c.code && (
          <section className="flex flex-col gap-1">
            <h2 className="text-[21px] text-ink font-heavy">現在的核對碼</h2>
            <p className="text-[24px] leading-10 text-ink tracking-wide select-all">{c.code}</p>
            <p className="text-[15px] leading-6 text-ink-2">截圖或抄下來。以後用它就能確認今天以前的紀錄有沒有被修改過</p>
          </section>
        )}
        <section className="rounded-[20px] bg-paper-raised border border-rule p-4 flex flex-col gap-3">
          <h2 className="text-[21px] text-ink font-heavy">核對以前的碼</h2>
          <Field label="驗證單上的核對碼">{(id) => <TextInput id={id} value={code} onChange={(e) => setCode(e.target.value)} placeholder="16 個英數字" autoCapitalize="characters" autoComplete="off" spellCheck={false} />}</Field>
          <Button block variant="tonal" loading={busy} disabled={code.replace(/[\s-]/g, '').length < 16} onClick={find}>核對</Button>
          {error && <InlineAlert tone="error">{error}</InlineAlert>}
          {found && (found.found
            ? found.ok
              ? <InlineAlert tone="success" title="對得上">這個碼是 {day(found.at)} 的，那之前的紀錄都沒有被修改過。之後又多了 {found.after} 筆</InlineAlert>
              : <InlineAlert tone="error" title="找得到這個碼，但有紀錄對不上">{found.problems.join('。')}</InlineAlert>
            : <InlineAlert tone="error" title="找不到這個碼">先看看有沒有抄錯、有沒有選對寶寶。都沒錯的話，表示以前的紀錄被改寫過</InlineAlert>)}
        </section>
        <p className="text-[14px] leading-6 text-ink-2">每筆紀錄存下時會算出一個碼，並接在前一筆後面，修改任何一筆，碼就對不上。正常的更正會留下新的一筆，不會影響核對</p>
      </>
    );
  };
  return (
    <Page title="紀錄驗證" back="/children" plainBack headerExtra={kids.length > 1 ? <ChildTabs items={kids} value={child?.id} onChange={select} /> : undefined}>
      {body()}
    </Page>
  );
}
