import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Link } from 'react-router-dom';
import { Button, Checkbox, InlineAlert, LoadingState, Page } from '../components/ui';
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
  const [consent, setConsent] = useState(false);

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
      const r = await fetch(`/api/invitations/${encodeURIComponent(token)}/accept`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ consent: true }) });
      if (!r.ok) throw new Error(r.status === 401 ? '登入已過期，請重新登入後再接受' : '接受失敗；請重新載入確認邀請狀態');
      setDetails((d) => (d ? { ...d, status: 'ACCEPTED' } : d));
      sessionStorage.removeItem(key);
      await refreshMe();
    } catch (e) { setAcceptError((e as Error).message); } finally { setBusy(false); }
  }

  const home = <Button variant="outline" block onClick={() => navigate('/children')}>回到首頁</Button>;

  const body = () => {
    if (!token) return <InviteResult role="alert" tone="error" title="找不到邀請連結">連結可能不完整。請回到 LINE，重新點一次保母傳來的邀請連結。</InviteResult>;
    if (!user) return <InviteResult title="你收到一份照護邀請" action={<Button size="lg" block onClick={login}>以 LINE 登入並查看邀請</Button>}>登入後會自動回到這份邀請。</InviteResult>;
    if (loadError) {
      const invalid = loadError.startsWith('邀請無效');
      return (
        <InviteResult role="alert" tone="error" title={invalid ? '這個邀請無法使用' : '邀請載入失敗'}
          action={invalid ? home : <Button variant="outline" block onClick={() => setNonce((n) => n + 1)}>重新載入</Button>}>
          {invalid ? '邀請可能已被使用、已過期，或不是給這個帳號的。請向保母索取新的邀請連結。' : loadError}
        </InviteResult>
      );
    }
    if (!details) return <LoadingState label="載入邀請中" rows={1} />;
    const role = roleLabel(details.targetRole);
    if (details.status === 'ACCEPTED') {
      return (
        <InviteResult role="status" tone="done" title="已接受邀請" action={home}>
          <p>接下來請等保母核對並啟用。啟用前，你還看不到{details.childAlias}的資料。</p>
          <div className="mt-4 flex items-center rounded-full bg-paper border border-rule overflow-hidden">
            <span className="px-4 py-3 text-[14px] text-ink-2 bg-well-2">你的核對碼</span>
            <span className="flex-1 text-center text-[28px] leading-10 text-ink font-heavy tabular-nums tracking-wider">{user.id.slice(-6)}</span>
          </div>
          <p className="mt-2 text-[14px] text-ink-2">保母啟用前會向你核對這組號碼。</p>
        </InviteResult>
      );
    }
    if (details.status === 'ACTIVE') return <InviteResult tone="done" title="邀請已啟用" action={home}>你已經看得到{details.childAlias}的日誌了。</InviteResult>;
    if (details.status !== 'PENDING') return <InviteResult role="alert" title="這個邀請無法使用" action={home}>邀請目前的狀態無法接受。請向保母索取新的邀請連結。</InviteResult>;
    return (
      <InviteResult
        title={`${details.inviter}邀請你成為${details.childAlias}的${role}`}
        action={(
          <>
            <p className="text-[15px]">接受前請先閱讀<Link to="/privacy" className="text-accent font-heavy">隱私權政策</Link>。</p>
            <Checkbox checked={consent} onChange={setConsent}>我是{details.childAlias}的家長，同意 CareLink 依隱私權政策保存與處理{details.childAlias}的照護紀錄</Checkbox>
            {acceptError && <InlineAlert tone="error">{acceptError}</InlineAlert>}
            <Button size="lg" block disabled={!consent} loading={busy} onClick={accept}>{busy ? '接受中…' : '確認接受'}</Button>
          </>
        )}
      >
        接受之後，保母會核對你的帳號再啟用。啟用後，你就能查看{details.childAlias}的日誌，也會在 LINE 收到每日摘要。
      </InviteResult>
    );
  };

  return <Page title="接受照護邀請">{body()}</Page>;
}
