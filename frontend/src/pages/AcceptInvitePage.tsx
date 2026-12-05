import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button, Card, ChildAvatar, Icon, InlineAlert, LoadingState, Page } from '../components/ui';
import { INVITATION_TOKEN_KEY, rememberInvitationToken } from '../lib/invitation-token';
import { roleLabel } from '../features/home/invitations';
import { InviteResult } from '../features/home/InviteResult';

const key = INVITATION_TOKEN_KEY;
interface Details { childAlias: string; inviter: string; targetRole: string; status: string }

export function AcceptInvitePage() {
  const navigate = useNavigate();
  const { user, login, refreshMe } = useAuth();
  const [token] = useState(() => {
    const incoming = new URLSearchParams(window.location.search).get('token');
    rememberInvitationToken(window.location.search, sessionStorage);
    return incoming || sessionStorage.getItem(key) || '';
  });
  const [details, setDetails] = useState<Details | null>(null);
  const [loadError, setLoadError] = useState('');
  const [acceptError, setAcceptError] = useState('');
  const [busy, setBusy] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!user || !token) return;
    const controller = new AbortController();
    setDetails(null); setLoadError('');
    fetch(`/api/invitations/${encodeURIComponent(token)}`, { credentials: 'include', signal: controller.signal })
      .then(async (r) => { if (!r.ok) throw new Error(r.status === 401 ? '登入已過期，請重新登入' : r.status >= 500 ? '伺服器暫時無法回應，請稍後再試' : '邀請無效、已使用或過期'); return r.json(); })
      .then(setDetails).catch((e) => { if (e.name !== 'AbortError') setLoadError(e.message); });
    return () => controller.abort();
  }, [user, token, nonce]);

  async function accept() {
    setBusy(true); setAcceptError('');
    try {
      const r = await fetch(`/api/invitations/${encodeURIComponent(token)}/accept`, { method: 'POST', credentials: 'include' });
      if (!r.ok) throw new Error(r.status === 401 ? '登入已過期，請重新登入後再接受' : '接受失敗；請重新載入確認邀請狀態');
      setDetails((d) => (d ? { ...d, status: 'ACCEPTED' } : d));
      sessionStorage.removeItem(key);
      await refreshMe();
    } catch (e) { setAcceptError((e as Error).message); } finally { setBusy(false); }
  }

  const home = <Button variant="tonal" icon="home" block onClick={() => navigate('/children')}>回到首頁</Button>;

  const body = () => {
    if (!token) return <InviteResult role="alert" icon="link_off" tone="error" title="找不到邀請連結">連結可能不完整。請回到 LINE，重新點一次家長傳來的邀請連結。</InviteResult>;
    if (!user) return <InviteResult icon="mail" tone="primary" title="你收到一份照護邀請" action={<Button size="lg" icon="login" block onClick={login}>以 LINE 登入並查看邀請</Button>}>登入後會自動回到這份邀請。</InviteResult>;
    if (loadError) {
      const invalid = loadError.startsWith('邀請無效');
      return (
        <InviteResult role="alert" icon={invalid ? 'event_busy' : 'cloud_off'} tone="error" title={invalid ? '這個邀請無法使用' : '邀請載入失敗'}
          action={invalid ? home : <Button variant="tonal" icon="refresh" block onClick={() => setNonce((n) => n + 1)}>重新載入</Button>}>
          {invalid ? '邀請可能已被使用、已過期，或不是給這個帳號的。請向家長索取新的邀請連結。' : loadError}
        </InviteResult>
      );
    }
    if (!details) return <LoadingState label="載入邀請中" rows={1} />;
    const role = roleLabel(details.targetRole);
    if (details.status === 'ACCEPTED') {
      return (
        <InviteResult role="status" icon="check_circle" tone="success" title="已接受邀請" action={home}>
          接下來請等家長核對並啟用。啟用前，你還看不到{details.childAlias}的資料。
          <span className="block mt-4 rounded-2xl bg-surface-container-low px-4 py-3">
            <span className="block text-[13px]">你的帳號核對碼</span>
            <span className="block text-[26px] tracking-[0.3em] text-primary">{user.id.slice(-6)}</span>
            <span className="block text-[12px]">家長啟用前會向你核對這組號碼</span>
          </span>
        </InviteResult>
      );
    }
    if (details.status === 'ACTIVE') return <InviteResult icon="verified" tone="success" title="邀請已啟用" action={home}>你已經可以照顧{details.childAlias}了。</InviteResult>;
    if (details.status !== 'PENDING') return <InviteResult role="alert" icon="event_busy" tone="neutral" title="這個邀請無法使用" action={home}>邀請目前的狀態無法接受。請向家長索取新的邀請連結。</InviteResult>;
    return (
      <>
        <Card className="flex flex-col items-center text-center gap-3 py-8">
          <ChildAvatar name={details.childAlias} size={72} ring />
          <p className="text-[13px] text-on-surface-variant">{details.inviter}邀請你成為</p>
          <p className="text-[22px] text-on-surface">{details.childAlias}的{role}</p>
        </Card>
        <Card className="flex flex-col gap-2.5">
          <p className="text-[15px] text-on-surface">接受之後</p>
          {['家長會核對你的帳號並啟用', `啟用後，你就能記錄和查看${details.childAlias}的日常`].map((t) => (
            <p key={t} className="flex items-start gap-2 text-[14px] text-on-surface-variant"><Icon name="check" size={18} className="text-primary mt-0.5" />{t}</p>
          ))}
        </Card>
        {acceptError && <InlineAlert tone="error">{acceptError}</InlineAlert>}
        <Button size="lg" icon="handshake" block loading={busy} onClick={accept}>{busy ? '接受中…' : '確認接受'}</Button>
      </>
    );
  };

  return <Page title="接受照護邀請">{body()}</Page>;
}
