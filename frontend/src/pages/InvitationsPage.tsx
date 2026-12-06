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

const STEPS = ['建立邀請連結，用 LINE 傳給保母。', '保母打開連結，按下接受。', '你和保母確認核對碼一致後啟用，保母才看得到孩子的資料。'];

export function InvitationsPage() {
  const { user, login } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const guardians = user?.grants.filter((g) => g.role === 'GUARDIAN') || [];
  const current = guardians.find((g) => g.childId === params.get('child_id')) || guardians[0];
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
      const data = await api<Created>('/api/invitations', { method: 'POST', body: { childId, targetRole: 'CAREGIVER' } });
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
      toast(`已啟用保母，現在可以照顧${childName}了`);
      list.reload();
    } catch (e) {
      setConfirming(null);
      setActionError(`啟用失敗：${(e as Error).message}。請重新載入確認狀態。`);
    } finally { setBusy(false); }
  }

  const body = () => {
    if (!user) return <EmptyState icon="login" title="請先登入" description="登入 LINE 後才能建立與管理照護邀請。" action={<Button onClick={login}>以 LINE 登入</Button>} />;
    if (!childId) return <EmptyState icon="family_restroom" title="只有家長可以邀請保母" description="照護邀請由孩子的家長建立。你目前沒有任何孩子的家長權限；如果你是保母，請向家長索取邀請連結。" />;
    const items = list.data || [];
    // One filled button per screen: activating an accepted caregiver, or sending a fresh link, outranks creating another.
    const quietCreate = Boolean(url) || items.some((i) => i.status === 'ACCEPTED');
    return (
      <>
        <section aria-labelledby="inv-new" className="flex flex-col gap-3">
          <div className="rounded-[22px] bg-sun-soft pl-5 pr-3 py-4 flex items-center gap-3">
            <h2 id="inv-new" className="flex-1 text-[24px] leading-8 text-ink font-heavy">邀請保母照顧{childName}</h2>
            <CareIcon name="message" size={84} />
          </div>
          <ol className="flex flex-col">
            {STEPS.map((s, i) => (
              <li key={s} className={'flex items-center gap-4 py-3 text-[17px] leading-7 text-ink ' + (i ? 'border-t border-rule' : '')}>
                <span className="shrink-0 w-10 h-10 rounded-full bg-accent-soft flex items-center justify-center text-[19px] font-heavy tabular-nums">{i + 1}</span>
                <span className="w-px self-stretch bg-rule" aria-hidden />
                <span>{s}</span>
              </li>
            ))}
          </ol>
          <Button size="lg" block variant={quietCreate ? 'tonal' : 'primary'} onClick={create} loading={busy && !confirming} disabled={busy || list.loading} className="rounded-[20px] min-h-[64px] text-[22px]">建立保母邀請</Button>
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
      subtitle={childId && guardians.length <= 1 ? childName : undefined}
      back="/children"
      plainBack
      headerExtra={guardians.length > 1 ? <ChildTabs items={guardians.map((g) => ({ id: g.childId, name: g.childAlias || '孩子' }))} value={childId} onChange={selectChild} /> : undefined}
    >
      {body()}
      <BottomSheet
        open={Boolean(confirming)}
        onClose={closeConfirm}
        title="啟用這位保母？"
        footer={<div className="grid grid-cols-2 gap-2"><Button variant="tonal" onClick={() => setConfirming(null)} disabled={busy}>再確認一下</Button><Button onClick={() => confirming && activate(confirming)} loading={busy}>確定啟用</Button></div>}
      >
        <div className="flex flex-col gap-3 text-[15px] leading-6 text-ink">
          <p>請先和保母核對接受的帳號。接受這份邀請的帳號核對碼是</p>
          <p className="rounded-2xl bg-well py-3 text-center text-[32px] leading-10 text-ink font-heavy tabular-nums tracking-widest">{confirming?.accepted_by?.slice(-6) || '未知'}</p>
          <p className="text-[14px] text-ink-2">保母接受後，她的畫面上也會顯示一組核對碼。兩邊一樣才啟用，不一樣請不要啟用。啟用後，保母就能查看並記錄{childName}的資料。</p>
        </div>
      </BottomSheet>
    </Page>
  );
}
