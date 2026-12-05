import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { BottomSheet, Button, Card, EmptyState, ErrorState, InlineAlert, LoadingState, Page, SectionTitle, useToast } from '../components/ui';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import { ChildTabs } from '../features/home/ChildTabs';
import { InvitationItem } from '../features/home/InvitationItem';
import { InviteLinkCard } from '../features/home/InviteLinkCard';
import type { Invitation } from '../features/home/invitations';

interface Created { inviteUrl: string; invitationId: string; targetRole: string; expiresAt: string }

const STEPS = ['建立邀請連結，用 LINE 傳給保母', '保母打開連結，按下接受', '你核對保母的核對碼後啟用，保母才看得到孩子的資料'];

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

  const selectChild = (id: string) => { const p = new URLSearchParams(params); p.set('child_id', id); setParams(p, { replace: true }); };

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
    if (!user) return <EmptyState icon="login" title="請先登入" description="登入 LINE 後才能建立與管理照護邀請。" action={<Button icon="login" onClick={login}>以 LINE 登入</Button>} />;
    if (!childId) return <EmptyState icon="family_restroom" title="只有家長可以邀請保母" description="照護邀請由孩子的家長建立。你目前沒有任何孩子的家長權限；如果你是保母，請向家長索取邀請連結。" />;
    const items = list.data || [];
    return (
      <>
        <Card className="flex flex-col gap-4">
          <SectionTitle title={`邀請保母照顧${childName}`} subtitle="保母接受並經你啟用後，就能記錄和查看孩子的日常。" />
          <ol className="flex flex-col gap-2.5">
            {STEPS.map((s, i) => (
              <li key={s} className="flex items-start gap-3 text-[14px] text-on-surface">
                <span className="w-6 h-6 rounded-full bg-primary-fixed text-on-primary-fixed-variant text-[13px] flex items-center justify-center shrink-0">{i + 1}</span>
                <span className="pt-0.5 leading-snug">{s}</span>
              </li>
            ))}
          </ol>
          <Button icon="person_add" size="lg" block variant={items.some((i) => i.status === 'ACCEPTED') ? 'tonal' : 'primary'} onClick={create} loading={busy && !confirming} disabled={busy || list.loading}>建立保母邀請</Button>
        </Card>

        {actionError && <InlineAlert tone="error">{actionError}</InlineAlert>}
        {url && <InviteLinkCard url={url} childName={childName} />}

        <section aria-labelledby="inv-list" className="flex flex-col gap-3">
          <h2 id="inv-list" className="px-1 text-[15px] text-on-surface-variant">邀請紀錄</h2>
          {list.error ? <ErrorState message={`邀請載入失敗：${list.error.message}`} onRetry={list.reload} />
            : list.loading && !list.data ? <LoadingState label="載入邀請" rows={1} />
            : items.length === 0 ? <p className="px-1 text-[13px] text-on-surface-variant">還沒有建立過邀請。</p>
            : items.map((i) => <InvitationItem key={i.id} inv={i} busy={busy} onActivate={() => setConfirming(i)} />)}
        </section>
      </>
    );
  };

  return (
    <Page
      title="照護邀請"
      subtitle={childId ? childName : undefined}
      back="/children"
      headerExtra={guardians.length > 1 ? <ChildTabs items={guardians.map((g) => ({ id: g.childId, name: g.childAlias || '孩子' }))} selected={childId} onSelect={selectChild} disabled={busy} /> : undefined}
    >
      {body()}
      <BottomSheet
        open={Boolean(confirming)}
        onClose={closeConfirm}
        title="啟用這位保母？"
        footer={<div className="grid grid-cols-2 gap-2"><Button variant="outline" onClick={() => setConfirming(null)} disabled={busy}>再確認一下</Button><Button onClick={() => confirming && activate(confirming)} loading={busy}>確定啟用</Button></div>}
      >
        <div className="flex flex-col gap-3 text-[15px] text-on-surface">
          <p>請先與保母核對接受帳號。接受這份邀請的帳號核對碼是：</p>
          <p className="text-center text-[28px] tracking-[0.3em] text-primary rounded-2xl bg-primary-fixed/40 py-3">{confirming?.accepted_by?.slice(-6) || '——'}</p>
          <p className="text-[13px] text-on-surface-variant">保母在接受後的畫面上會看到她自己的核對碼，兩邊一致再啟用；不一致請不要啟用。啟用後，保母就能查看並記錄{childName}的資料。</p>
        </div>
      </BottomSheet>
    </Page>
  );
}
