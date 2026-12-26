import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { BottomSheet, Button, CareIcon, EmptyState, ErrorState, InlineAlert, LoadingState, Page, useToast } from '../components/ui';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import { InviteLinkCard } from '../features/home/InviteLinkCard';

export interface PartnerStatus {
  me: string;
  partner: { id: string; code: string; since: string | null; shared_children: number } | null;
  invite: { id: string; status: 'PENDING' | 'ACCEPTED'; expires_at: string; code: string | null } | null;
}

const STEPS = ['建立連結，用 LINE 傳給另一位保母', '對方打開連結，按下接受', '兩邊核對碼一樣，你按確認，兩人的寶寶就會共用'];
const SHARE_TEXT = '【CareLink 夥伴保母邀請】請點選下方連結，接受後我們就能一起照顧、記錄所有寶寶：';

/**
 * Two caregivers who work together: once partners, each sees and looks after all of the other's
 * children, with the same rights (records, rate plans, bills, contract photos).
 */
export function PartnersPage() {
  const { user, login, refreshMe } = useAuth();
  const toast = useToast();
  const st = useApi<PartnerStatus>(user ? '/api/partners' : null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sheet, setSheet] = useState<'confirm' | 'end' | 'cancel' | null>(null);

  async function run(fn: () => Promise<void>, failed: string) {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(`${failed}：${(e as Error).message}`); }
    finally { setBusy(false); setSheet(null); }
  }

  const invite = () => run(async () => {
    const r = await api<{ inviteUrl: string }>('/api/partners/invite', { method: 'POST', body: {} });
    setUrl(new URL(r.inviteUrl, window.location.origin).href);
    st.reload();
  }, '建立邀請失敗');
  const confirm = (id: string) => run(async () => {
    const r = await api<{ shared_children: number }>(`/api/partners/${id}/confirm`, { method: 'POST', body: {} });
    toast(r.shared_children ? `已成為夥伴保母，共用 ${r.shared_children} 個寶寶` : '已成為夥伴保母');
    setUrl(''); st.reload(); await refreshMe?.();
  }, '確認失敗');
  const cancel = (id: string) => run(async () => {
    st.setData(await api<PartnerStatus>(`/api/partners/${id}/cancel`, { method: 'POST', body: {} }));
    setUrl(''); toast('已作廢，這個連結不能再用了');
  }, '作廢失敗');
  const end = (id: string) => run(async () => {
    st.setData(await api<PartnerStatus>(`/api/partners/${id}/end`, { method: 'POST', body: {} }));
    toast('已結束夥伴關係'); await refreshMe?.();
  }, '結束失敗');

  const body = () => {
    if (!user) return <EmptyState icon="login" title="請先登入" description="登入 LINE 後才能邀請夥伴保母" action={<Button onClick={login}>以 LINE 登入</Button>} />;
    if (st.error) return <ErrorState message={`載入失敗：${st.error.message}`} onRetry={st.reload} />;
    if (!st.data) return <LoadingState label="載入夥伴保母" rows={2} />;
    const { partner, invite: open, me } = st.data;

    if (partner) {
      return (
        <section aria-labelledby="pt-now" className="flex flex-col gap-3">
          <div className="rounded-[22px] bg-accent-soft pl-5 pr-3 py-4 flex items-center gap-3">
            <div className="flex-1">
              <h2 id="pt-now" className="text-[22px] leading-8 text-ink font-heavy">你和夥伴保母一起照顧寶寶</h2>
              <p className="text-[15px] text-ink-2">夥伴的核對碼 <span className="font-heavy tabular-nums tracking-wider text-ink">{partner.code}</span>{partner.since ? `・${new Date(partner.since).toLocaleDateString('zh-TW', { month: 'numeric', day: 'numeric' })} 起` : ''}</p>
            </div>
            <CareIcon name="profile" size={76} />
          </div>
          <ul className="flex flex-col rounded-[20px] bg-paper-raised border border-rule px-4 text-[16px] leading-7 text-ink">
            <li className="py-3">兩人的寶寶都共用，之後新增的寶寶也會自動共用</li>
            <li className="py-3 dash-rule bg-top">兩人都能記錄、交班，也都能修改收費方式、帳單和契約照片</li>
            <li className="py-3 dash-rule bg-top">假日和縣市由兩人共用，一人修改後，另一人會同步更新</li>
          </ul>
          <Button variant="outline" block onClick={() => setSheet('end')} disabled={busy}>結束夥伴關係</Button>
          <BottomSheet
            open={sheet === 'end'}
            onClose={() => { if (!busy) setSheet(null); }}
            title="結束夥伴關係？"
            footer={<div className="grid grid-cols-2 gap-2"><Button variant="tonal" onClick={() => setSheet(null)} disabled={busy}>先不要</Button><Button variant="danger" loading={busy} onClick={() => end(partner.id)}>結束</Button></div>}
          >
            <p className="text-[15px] leading-6 text-ink">結束後，兩人各自只看得到自己新增的寶寶。之前的紀錄和帳單都會留著。之後需要的話，可以再邀請一次</p>
          </BottomSheet>
        </section>
      );
    }

    return (
      <section aria-labelledby="pt-new" className="flex flex-col gap-3">
        <div className="rounded-[22px] bg-sun-soft pl-5 pr-3 py-4 flex items-center gap-3">
          <div className="flex-1">
            <h2 id="pt-new" className="text-[22px] leading-8 text-ink font-heavy">和另一位保母一起照顧寶寶</h2>
            <p className="text-[15px] text-ink-2">成為夥伴後，兩人的寶寶全部共用，兩人都能記錄和管理帳單</p>
          </div>
          <CareIcon name="message" size={76} />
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

        {open?.status === 'ACCEPTED' ? (
          <div className="rounded-[20px] bg-paper-raised border border-rule px-4 py-4 flex flex-col gap-3">
            <p className="text-[17px] text-ink">對方已經接受了。請和對方核對畫面上的號碼</p>
            <p className="rounded-2xl bg-well py-3 text-center text-[32px] leading-10 text-ink font-heavy tabular-nums tracking-widest">{open.code}</p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="tonal" onClick={() => setSheet('cancel')} disabled={busy}>號碼不一樣</Button>
              <Button onClick={() => setSheet('confirm')} disabled={busy}>號碼一樣</Button>
            </div>
          </div>
        ) : (
          <Button size="lg" block variant={url || open ? 'tonal' : 'primary'} onClick={invite} loading={busy && !sheet} disabled={busy} className="rounded-[20px] min-h-[64px] text-[22px]">
            {open ? '重新建立邀請連結' : '邀請夥伴保母'}
          </Button>
        )}
        {open?.status === 'PENDING' && !url && (
          <p className="text-[15px] text-ink-2">已經傳出一個邀請連結，等對方接受。重新建立的話，舊連結就不能用了。<button type="button" className="text-accent font-heavy underline" onClick={() => setSheet('cancel')}>作廢這個連結</button></p>
        )}
        {url && <InviteLinkCard url={url} childName="寶寶" who="保母" shareText={SHARE_TEXT} />}
        <p className="text-[14px] text-ink-2">你的核對碼是 <span className="font-heavy tabular-nums tracking-wider text-ink">{me}</span>。同一時間只能有一位夥伴保母</p>

        <BottomSheet
          open={sheet === 'confirm'}
          onClose={() => { if (!busy) setSheet(null); }}
          title="確定和這位保母成為夥伴？"
          footer={<div className="grid grid-cols-2 gap-2"><Button variant="tonal" onClick={() => setSheet(null)} disabled={busy}>再確認一下</Button><Button loading={busy} onClick={() => open && confirm(open.id)}>確定</Button></div>}
        >
          <p className="text-[15px] leading-6 text-ink">確定後，你們兩人的寶寶會全部共用。對方可以看所有紀錄，也能修改收費方式、帳單和契約照片。家長的資料也會讓對方看到</p>
        </BottomSheet>
        <BottomSheet
          open={sheet === 'cancel'}
          onClose={() => { if (!busy) setSheet(null); }}
          title="作廢這個邀請連結？"
          footer={<div className="grid grid-cols-2 gap-2"><Button variant="tonal" onClick={() => setSheet(null)} disabled={busy}>先不要</Button><Button variant="danger" loading={busy} onClick={() => open && cancel(open.id)}>作廢</Button></div>}
        >
          <p className="text-[15px] leading-6 text-ink">作廢後，就算有人拿到這個連結也不能用了。號碼不一樣，代表接受的人可能不是你要邀請的保母，請作廢後重新邀請</p>
        </BottomSheet>
      </section>
    );
  };

  return (
    <Page title="夥伴保母" back="/children" plainBack>
      {body()}
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
    </Page>
  );
}
