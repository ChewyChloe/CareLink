import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { Button, CareIcon, EmptyState, InlineAlert, Page, useToast } from '../components/ui';
import { api } from '../lib/api';

interface GroupStatus { linked: boolean; linkedAt?: string; children: Array<{ id: string; name: string }> }
interface LinkCode { code: string; text: string; expiresAt: string }

const STEPS = [
  '在 LINE 建立群組，邀請家長和 CareLink 官方帳號。',
  '選好這個群組的孩子，按「產生綁定碼」。',
  '把綁定碼貼到群組，CareLink 回覆「已連結」就好了。',
];

const hm = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

/**
 * The caregiver links a LINE group (parents + caregiver + CareLink) to one or more children.
 * Reminders then go to the group; children with no group keep getting private messages.
 */
export function LineGroupPage() {
  const { user, login } = useAuth();
  const toast = useToast();
  const caring = user?.grants.filter((g) => g.role === 'CAREGIVER') || [];
  const [status, setStatus] = useState<Record<string, GroupStatus>>({});
  const [picked, setPicked] = useState<string[]>([]);
  const [code, setCode] = useState<LinkCode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ids = caring.map((g) => g.childId).join(',');

  const load = async () => {
    const entries = await Promise.all(caring.map(async (g) => {
      try { return [g.childId, await api<GroupStatus>(`/api/children/${g.childId}/line-group`)] as const; } catch { return [g.childId, null] as const; }
    }));
    const next: Record<string, GroupStatus> = {};
    for (const [id, s] of entries) if (s) next[id] = s;
    setStatus(next);
  };
  useEffect(() => {
    setPicked(caring.length === 1 ? [caring[0].childId] : []);
    void load();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  const toggle = (id: string) => { setCode(null); setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])); };

  async function makeCode() {
    setBusy(true); setError('');
    try { setCode(await api<LinkCode>('/api/line-groups/link-codes', { method: 'POST', body: { childIds: picked } })); }
    catch (e) { setError(`產生失敗：${(e as Error).message}`); }
    finally { setBusy(false); }
  }

  async function copy() {
    if (!code) return;
    try { await navigator.clipboard.writeText(code.text); toast('已複製，貼到 LINE 群組'); }
    catch { toast('無法自動複製，請手動輸入', 'error'); }
  }

  async function unlink(id: string, name: string) {
    setBusy(true); setError('');
    try { await api(`/api/children/${id}/line-group`, { method: 'DELETE' }); toast(`${name}的提醒改回個人訊息`); await load(); }
    catch (e) { setError(`取消失敗：${(e as Error).message}`); }
    finally { setBusy(false); }
  }

  const body = () => {
    if (!user) return <EmptyState icon="login" title="請先登入" description="登入 LINE 後才能連結群組。" action={<Button onClick={login}>以 LINE 登入</Button>} />;
    if (!caring.length) return <EmptyState icon="family_restroom" title="由保母連結群組" description="LINE 群組由照顧孩子的保母連結。連好之後，提醒會發在群組裡。" />;
    return (
      <>
        <section aria-labelledby="lg-head" className="flex flex-col gap-3">
          <div className="rounded-[22px] bg-sun-soft pl-5 pr-3 py-4 flex items-center gap-3">
            <div className="flex-1">
              <h2 id="lg-head" className="text-[24px] leading-8 text-ink font-heavy">提醒發到 LINE 群組</h2>
              <p className="text-[15px] leading-6 text-ink-2 mt-1">沒有群組的孩子，提醒照樣用個人訊息發。</p>
            </div>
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
        </section>

        <section aria-labelledby="lg-kids" className="flex flex-col gap-3">
          <h2 id="lg-kids" className="text-[20px] text-ink font-heavy">這個群組的孩子</h2>
          <p className="text-[15px] text-ink-2 -mt-1">兄弟姊妹可以放在同一個群組。</p>
          <ul className="flex flex-col rounded-[20px] bg-paper-raised border border-rule px-4">
            {caring.map((g, i) => {
              const s = status[g.childId];
              const name = g.childAlias || '孩子';
              return (
                <li key={g.childId} className={'flex items-center gap-3 py-3 min-h-[64px] ' + (i ? 'dash-rule bg-top' : '')}>
                  <label className="flex-1 flex items-center gap-3 text-[18px] text-ink min-h-[44px]">
                    <input type="checkbox" checked={picked.includes(g.childId)} onChange={() => toggle(g.childId)} className="w-6 h-6 accent-[rgb(var(--sun))]" />
                    <span className="flex-1">
                      {name}
                      <span className="block text-[14px] text-ink-2">
                        {s?.linked ? `已連結群組${s.children.length > 1 ? `（和${s.children.filter((c) => c.id !== g.childId).map((c) => c.name).join('、')}同一個）` : ''}` : '還沒有群組，提醒發個人訊息'}
                      </span>
                    </span>
                  </label>
                  {s?.linked && <Button size="sm" variant="tonal" disabled={busy} onClick={() => unlink(g.childId, name)}>取消連結</Button>}
                </li>
              );
            })}
          </ul>
          <Button size="lg" block onClick={makeCode} loading={busy && !code} disabled={busy || !picked.length} className="rounded-[20px] min-h-[64px] text-[22px]">產生綁定碼</Button>
        </section>

        {error && <InlineAlert tone="error">{error}</InlineAlert>}
        {code && (
          <section aria-label="綁定碼" className="rounded-[22px] bg-ok-soft px-5 py-4 flex flex-col gap-3">
            <p className="text-[16px] text-ink">把這段字貼到 LINE 群組：</p>
            <p className="rounded-2xl bg-paper-raised py-3 text-center text-[32px] leading-10 text-ink font-heavy tabular-nums tracking-widest">{code.text}</p>
            <Button block variant="tonal" onClick={copy}>複製</Button>
            <p className="text-[14px] text-ink-2">{hm(code.expiresAt)} 前有效，要由你本人貼上。貼好後回來這頁看狀態。</p>
            <Button block variant="tonal" onClick={() => void load()}>重新整理狀態</Button>
          </section>
        )}
        <p className="text-[14px] leading-6 text-ink-2">在群組裡說的照護紀錄（打字或語音），CareLink 會直接記下來，不會在群組再發一次。</p>
      </>
    );
  };

  return <Page title="LINE 群組" back="/children" plainBack>{body()}</Page>;
}
