import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button, Checkbox, InlineAlert, LoadingState, Page } from '../components/ui';
import { api } from '../lib/api';
import { InviteResult } from '../features/home/InviteResult';

const KEY = 'carelink.pendingPartnerInvite';
interface Details { status: string; inviter: string; me: string; children: number }

/** Another caregiver's invitation to work together and share all their children. */
export function PartnerInvitePage() {
  const navigate = useNavigate();
  const { user, login } = useAuth();
  const [token] = useState(() => {
    const t = new URLSearchParams(window.location.search).get('token') || '';
    if (/^[a-f0-9]{64}$/.test(t)) sessionStorage.setItem(KEY, t);
    return t || sessionStorage.getItem(KEY) || '';
  });
  const [details, setDetails] = useState<Details | null>(null);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState(false);

  useEffect(() => {
    if (!user || !token) return;
    setDetails(null); setLoadError('');
    api<Details>(`/api/partners/invite/${encodeURIComponent(token)}`).then(setDetails).catch(() => setLoadError('invalid'));
  }, [user, token]);

  async function accept() {
    setBusy(true); setError('');
    try {
      await api(`/api/partners/invite/${encodeURIComponent(token)}/accept`, { method: 'POST', body: {} });
      sessionStorage.removeItem(KEY);
      setDetails((d) => (d ? { ...d, status: 'ACCEPTED' } : d));
    } catch (e) { setError(`接受失敗：${(e as Error).message}`); }
    finally { setBusy(false); }
  }

  const home = <Button variant="outline" block onClick={() => navigate('/children')}>回到首頁</Button>;
  const body = () => {
    if (!token) return <InviteResult role="alert" tone="error" title="找不到邀請連結">連結可能不完整。請回到 LINE，重新點一次保母傳來的連結</InviteResult>;
    if (!user) return <InviteResult title="你收到一份夥伴保母邀請" action={<Button size="lg" block onClick={login}>以 LINE 登入並查看邀請</Button>}>登入後會自動回到這份邀請</InviteResult>;
    if (loadError) return <InviteResult role="alert" tone="error" title="這個邀請無法使用" action={home}>邀請可能已被使用、已過期，或已經作廢。請向對方要一個新的連結</InviteResult>;
    if (!details) return <LoadingState label="載入邀請中" rows={1} />;
    if (details.status === 'ACCEPTED') {
      return (
        <InviteResult role="status" tone="done" title="已接受邀請" action={home}>
          <p>請等對方核對號碼並按確認。確認後，你們兩人的寶寶就會共用</p>
          <div className="mt-4 flex items-center rounded-full bg-paper border border-rule overflow-hidden">
            <span className="px-4 py-3 text-[14px] text-ink-2 bg-well-2">你的核對碼</span>
            <span className="flex-1 text-center text-[28px] leading-10 text-ink font-heavy tabular-nums tracking-wider">{details.me}</span>
          </div>
        </InviteResult>
      );
    }
    return (
      <InviteResult
        title="邀請你成為夥伴保母"
        action={(
          <>
            <Checkbox checked={ok} onChange={setOk}>我是保母，要和這位保母一起照顧寶寶</Checkbox>
            {error && <InlineAlert tone="error">{error}</InlineAlert>}
            <Button size="lg" block disabled={!ok} loading={busy} onClick={accept}>{busy ? '接受中…' : '接受邀請'}</Button>
          </>
        )}
      >
        核對碼 {details.inviter} 的保母邀請你一起照顧寶寶{details.children ? `（目前 ${details.children} 個）` : ''}。對方確認後，兩人的寶寶全部共用，兩人都能記錄，也都能修改收費方式和帳單。如果你是家長，請不要接受
      </InviteResult>
    );
  };

  return <Page title="夥伴保母邀請">{body()}</Page>;
}
