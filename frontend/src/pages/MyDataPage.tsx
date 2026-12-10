import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { BottomSheet, Button, Card, ErrorState, InlineAlert, LoadingState, Page, TextInput, useToast } from '../components/ui';
import { api } from '../lib/api';
import { clearApiCache, useApi } from '../lib/useApi';
import { OPERATOR } from '../legal/operator';

interface ChildRow { id: string; alias: string; role: string; canDelete: boolean; archivedAt?: string | null; consentedAt: string | null }
interface Summary { noticeVersion: string; agreedAt: string | null; children: ChildRow[] }
type Pending = { kind: 'withdraw' | 'child'; child: ChildRow } | { kind: 'account' };

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('zh-TW', { year: 'numeric', month: 'long', day: 'numeric' }) : '');

/** 隱私與資料: what you agreed to, taking it back, and deleting a child or your account. */
export function MyDataPage() {
  const { refreshMe, logout } = useAuth();
  const toast = useToast();
  const res = useApi<Summary>('/api/privacy');
  const [pending, setPending] = useState<Pending | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [restoring, setRestoring] = useState<string | null>(null);

  async function restore(c: ChildRow) {
    setRestoring(c.id);
    try {
      await api(`/api/children/${c.id}/restore`, { method: 'POST' });
      toast(`${c.alias}回來了`);
      clearApiCache(); res.reload(); await refreshMe();
    } catch { toast('沒有完成，請確認網路後再試一次'); }
    finally { setRestoring(null); }
  }

  const confirmWord = pending?.kind === 'account' ? '刪除帳號' : pending?.kind === 'child' ? pending.child.alias : '';
  const open = (p: Pending) => { setPending(p); setTyped(''); setError(''); };

  async function run() {
    if (!pending) return;
    setBusy(true); setError('');
    try {
      if (pending.kind === 'withdraw') {
        await api(`/api/children/${pending.child.id}/consent/withdraw`, { method: 'POST' });
        toast(`已撤回同意，你不會再看到${pending.child.alias}的紀錄`);
      } else if (pending.kind === 'child') {
        await api(`/api/children/${pending.child.id}`, { method: 'DELETE' });
        toast(`已刪除${pending.child.alias}和所有紀錄`);
      } else {
        await api('/api/me', { method: 'DELETE' });
        clearApiCache();
        await logout();
        return;
      }
      setPending(null); clearApiCache(); res.reload(); await refreshMe();
    } catch { setError('沒有完成，請確認網路後再試一次'); }
    finally { setBusy(false); }
  }

  const sheet = pending && (
    <BottomSheet
      open
      onClose={() => setPending(null)}
      title={pending.kind === 'withdraw' ? `撤回對${pending.child.alias}的同意` : pending.kind === 'child' ? `刪除${pending.child.alias}` : '刪除我的帳號'}
      footer={(
        <Button size="lg" block variant="danger" loading={busy} disabled={pending.kind !== 'withdraw' && typed.trim() !== confirmWord} onClick={run}>
          {pending.kind === 'withdraw' ? '撤回同意' : '永久刪除'}
        </Button>
      )}
    >
      <div className="flex flex-col gap-3 text-[16px] leading-7 text-ink-2">
        {pending.kind === 'withdraw' && <p>撤回後你就看不到{pending.child.alias}的紀錄，也不會再收到提醒。保母保存的紀錄不會因此刪除；要刪除，請告訴保母，或寫信到 {OPERATOR.email}</p>}
        {pending.kind === 'child' && <p>{pending.child.alias}的所有紀錄、照片、帳單和托育安排都會刪除，家長也看不到了。刪除後無法復原，需要的帳單請先另存 PDF</p>}
        {pending.kind === 'account' && <p>你新增的寶寶會連同所有紀錄一起刪除；你看得到的其他寶寶，你就不再看得到；你傳過的訊息原文會清除。你在別人的寶寶日誌裡留下的紀錄會保留，但不再顯示是誰寫的。刪除後無法復原，之後再用 LINE 登入會是全新的帳號</p>}
        {pending.kind !== 'withdraw' && (
          <label className="flex flex-col gap-1.5">
            <span>請輸入「{confirmWord}」確認</span>
            <TextInput value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </label>
        )}
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
      </div>
    </BottomSheet>
  );

  const body = () => {
    if (res.error && !res.data) return <ErrorState message="載入失敗" onRetry={res.reload} />;
    if (!res.data) return <LoadingState rows={2} />;
    const d = res.data;
    return (
      <>
        <Card className="flex flex-col gap-2">
          <h2 className="text-[18px] text-ink font-heavy">政策與條款</h2>
          {d.agreedAt && <p className="text-[15px] text-ink-2">你在 {day(d.agreedAt)} 同意了目前的版本</p>}
          <p className="flex gap-4">
            <Link to="/privacy" className="text-accent font-heavy">隱私權政策</Link>
            <Link to="/terms" className="text-accent font-heavy">服務條款</Link>
          </p>
        </Card>

        {d.children.length > 0 && (
          <Card className="flex flex-col gap-1">
            <h2 className="text-[18px] text-ink font-heavy mb-1">寶寶的資料</h2>
            {d.children.map((c, i) => (
              <div key={c.id} className={'flex items-center gap-3 py-3 ' + (i ? 'border-t border-rule' : '')}>
                <div className="flex-1">
                  <p className="text-[17px] text-ink">{c.alias}</p>
                  <p className="text-[14px] text-ink-3">{c.archivedAt ? `${day(c.archivedAt)} 封存` : c.canDelete ? '你新增的寶寶' : c.consentedAt ? `${day(c.consentedAt)} 同意` : '家長'}</p>
                </div>
                {c.archivedAt && c.canDelete && <Button size="sm" loading={restoring === c.id} onClick={() => restore(c)}>恢復</Button>}
                {c.canDelete
                  ? <Button size="sm" variant="outline" onClick={() => open({ kind: 'child', child: c })}>刪除</Button>
                  : c.role !== 'CAREGIVER' && <Button size="sm" variant="outline" onClick={() => open({ kind: 'withdraw', child: c })}>撤回同意</Button>}
              </div>
            ))}
          </Card>
        )}

        <Card className="flex flex-col gap-2">
          <h2 className="text-[18px] text-ink font-heavy">查詢或複製資料</h2>
          <p className="text-[15px] text-ink-2">想查詢、複製或更正你的資料，請寫信到 {OPERATOR.email}，我們會在 15 天內回覆</p>
        </Card>

        <Card className="flex flex-col gap-2">
          <h2 className="text-[18px] text-ink font-heavy">刪除帳號</h2>
          <p className="text-[15px] text-ink-2">刪除你的帳號和你新增的寶寶，無法復原</p>
          <Button variant="outline" className="self-start" onClick={() => open({ kind: 'account' })}>刪除我的帳號</Button>
        </Card>
        {sheet}
      </>
    );
  };

  return <Page title="隱私與資料" back><div className="flex flex-col gap-4 pb-10">{body()}</div></Page>;
}
