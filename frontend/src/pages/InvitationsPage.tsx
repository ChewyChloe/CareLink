import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { BottomSheet, Button, CareIcon, ChildTabs, EmptyState, ErrorState, InlineAlert, LoadingState, Page, useToast } from '../components/ui';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import { InvitationItem } from '../features/home/InvitationItem';
import { InviteLinkCard } from '../features/home/InviteLinkCard';
import type { Invitation } from '../features/home/invitations';

interface Created { inviteUrl: string; invitationId: string; targetRole: string; expiresAt: string }

const STEPS = ['建立連結，用 LINE 傳給家長。', '家長打開連結，按下接受。', '你和家長確認核對碼一致後啟用，家長才看得到孩子的日誌。'];

/** The caregiver owns each child and invites the parents; only they create and activate invitations. */
export function InvitationsPage() {
  const { user, login } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const caring = user?.grants.filter((g) => g.role === 'CAREGIVER') || [];
  const current = caring.find((g) => g.childId === params.get('child_id')) || caring[0];
  const childId = current?.childId || '';
  const childName = current?.childAlias || '孩子';

  const list = useApi<Invitation[]>(childId ? `/api/children/${childId}/invitations` : null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [url, setUrl] = useState('');
  const [confirming, setConfirming] = useState<Invitation | null>(null);

  useEffect(() => { setUrl(''); setActionError(''); }, [childId]);
  const closeConfirm = useCallback(() => { if (!busy) setConfirming(null); }, [busy]);

  // Switching child is ignored while a request is in flight, so its result lands on the right child.
  const selectChild = (id: string) => {
    if (busy) return;
    const p = new URLSearchParams(params); p.set('child_id', id); setParams(p, { replace: true });
  };

  async function create() {
    setBusy(true); setActionError('');
    try {
      const data = await api<Created>('/api/invitations', { method: 'POST', body: { childId, targetRole: 'GUARDIAN' } });
      setUrl(new URL(data.inviteUrl, window.location.origin).href);
      list.setData((old) => [{ id: data.invitationId, status: 'PENDING', target_role: data.targetRole, accepted_by: null, expires_at: data.expiresAt }, ...(old || [])]);
    } catch (e) {
      setActionError(`建立邀請失敗：${(e as Error).message}`);
    } finally { setBusy(false); }
  }

  async function activate(inv: Invitation) {
    setBusy(true); setActionError('');
    try {
      await api(`/api/invitations/${inv.id}/activate`, { method: 'POST', body: {} });
      setConfirming(null);
      toast(`已啟用，家長現在看得到${childName}的日誌了`);
      list.reload();
    } catch (e) {
      setConfirming(null);
      setActionError(`啟用失敗：${(e as Error).message}。請重新載入確認狀態。`);
    } finally { setBusy(false); }
  }

  const body = () => {
    if (!user) return <EmptyState icon="login" title="請先登入" description="登入 LINE 後才能建立與管理照護邀請。" action={<Button onClick={login}>以 LINE 登入</Button>} />;
    if (!childId) return <EmptyState icon="family_restroom" title="由保母邀請家長" description="照護邀請由照顧孩子的保母建立。如果你是家長，請向保母索取邀請連結；如果你是保母，請先在首頁新增孩子。" />;
    const items = list.data || [];
    // One filled button per screen: activating an accepted parent, or sending a fresh link, outranks creating another.
    const quietCreate = Boolean(url) || items.some((i) => i.status === 'ACCEPTED');
    return (
      <>
        <section aria-labelledby="inv-new" className="flex flex-col gap-3">
          <div className="rounded-[22px] bg-sun-soft pl-5 pr-3 py-4 flex items-center gap-3">
            <h2 id="inv-new" className="flex-1 text-[24px] leading-8 text-ink font-heavy">邀請家長查看{childName}的日誌</h2>
            <CareIcon name="message" size={84} />
          </div>
          <ol className="flex flex-col rounded-[20px] bg-paper-raised border border-rule px-4">
            {STEPS.map((s, i) => (
              <li key={s} className={'flex items-center gap-3.5 py-3.5 text-[17px] leading-7 text-ink ' + (i ? 'dash-rule bg-top' : '')}>
                <span className="shrink-0 w-10 h-10 rounded-full bg-accent-soft flex items-center justify-center text-[19px] font-heavy tabular-nums">{i + 1}</span>
                <span className="w-px self-stretch bg-rule" aria-hidden />
                <span>{s}</span>
              </li>
            ))}
          </ol>
          <Button size="lg" block variant={quietCreate ? 'tonal' : 'primary'} onClick={create} loading={busy && !confirming} disabled={busy || list.loading} className="rounded-[20px] min-h-[64px] text-[22px]">建立家長邀請</Button>
        </section>

        {actionError && <InlineAlert tone="error">{actionError}</InlineAlert>}
        {url && <InviteLinkCard url={url} childName={childName} />}

        <section aria-labelledby="inv-list" className="flex flex-col gap-3 border-t border-rule pt-5">
          <h2 id="inv-list" className="text-[22px] text-ink font-heavy">邀請紀錄</h2>
          {list.error ? <ErrorState message={`邀請載入失敗：${list.error.message}`} onRetry={list.reload} />
            : list.loading && !list.data ? <LoadingState label="載入邀請" rows={1} />
            : items.length === 0 ? <p className="text-[15px] text-ink-2">還沒有建立過邀請。</p>
            : (
              <ul className="flex flex-col gap-3">
                {items.map((i) => <InvitationItem key={i.id} inv={i} busy={busy} onActivate={() => setConfirming(i)} />)}
              </ul>
            )}
        </section>
      </>
    );
  };

  return (
    <Page
      title="照護邀請"
      subtitle={childId && caring.length <= 1 ? childName : undefined}
      back="/children"
      plainBack
      headerExtra={caring.length > 1 ? <ChildTabs items={caring.map((g) => ({ id: g.childId, name: g.childAlias || '孩子' }))} value={childId} onChange={selectChild} /> : undefined}
    >
      {body()}
      <BottomSheet
        open={Boolean(confirming)}
        onClose={closeConfirm}
        title="啟用這位家長？"
        footer={<div className="grid grid-cols-2 gap-2"><Button variant="tonal" onClick={() => setConfirming(null)} disabled={busy}>再確認一下</Button><Button onClick={() => confirming && activate(confirming)} loading={busy}>確定啟用</Button></div>}
      >
        <div className="flex flex-col gap-3 text-[15px] leading-6 text-ink">
          <p>請先和家長核對接受的帳號。接受這份邀請的帳號核對碼是</p>
          <p className="rounded-2xl bg-well py-3 text-center text-[32px] leading-10 text-ink font-heavy tabular-nums tracking-widest">{confirming?.accepted_by?.slice(-6) || '未知'}</p>
          <p className="text-[14px] text-ink-2">家長接受後，畫面上也會顯示一組核對碼。兩邊一樣才啟用，不一樣請不要啟用。啟用後，家長就能查看{childName}的日誌，也會在 LINE 收到每日摘要。</p>
        </div>
      </BottomSheet>
    </Page>
  );
}
