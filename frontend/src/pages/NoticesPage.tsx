import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { BottomSheet, Button, CareIcon, CareIconName, ChildTabs, EmptyState, ErrorState, InlineAlert, LoadingState, Page } from '../components/ui';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import { cx } from '../lib/cx';

export interface NoticeKind { key: string; label: string; on: boolean; hint?: string }
interface NoticeSettings { kinds: NoticeKind[] }

const ICON: Record<string, CareIconName> = {
  FEED: 'milk', MEAL: 'baby-food', SLEEP_START: 'sleep', DIAPER: 'diaper', BOWEL_MOVEMENT: 'diaper', TEMPERATURE: 'temperature',
  MEDICATION: 'medicine', GROWTH_MEASUREMENT: 'growth', HEALTH: 'medicine', HYGIENE: 'diaper', ACTIVITY: 'activity', NOTE: 'message', CHECK_IN: 'pickup',
};

/** Turning these off means a fever or a fall is only heard of in the evening: asked first. */
export const ASK_BEFORE_OFF: Record<string, string> = {
  TEMPERATURE: '關掉後，寶寶發燒（37.5 度以上）不會馬上用 LINE 通知，要到晚上的每日摘要才看得到',
  HEALTH: '關掉後，寶寶生病、受傷、跌倒不會馬上用 LINE 通知，要到晚上的每日摘要才看得到',
};

/** An on/off switch; the whole row is the target. */
function Switch({ on, label, hint, icon, disabled, onChange }: { on: boolean; label: string; hint?: string; icon: CareIconName; disabled?: boolean; onChange: (next: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="w-full min-h-[64px] flex items-center gap-3 py-2.5 text-left disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink"
    >
      <CareIcon name={icon} size={36} />
      <span className="flex-1 min-w-0">
        <span className="block text-[17px] text-ink">{label}</span>
        {hint && <span className="block text-[14px] text-ink-2">{hint}</span>}
      </span>
      <span className="text-[14px] text-ink-2 w-[4.5em] text-right">{on ? '馬上通知' : '每日摘要'}</span>
      <span aria-hidden className={cx('shrink-0 w-[52px] h-[32px] rounded-full p-[1px] border-2 transition-colors', on ? 'bg-accent border-accent' : 'bg-paper border-ink-2')}>
        <span className={cx('block w-[26px] h-[26px] rounded-full transition-transform', on ? 'translate-x-[20px] bg-paper-raised' : 'bg-ink-2')} />
      </span>
    </button>
  );
}

/**
 * Which of a child's records the other side hears about on LINE at once. The rest are in the
 * evening daily summary. The same list can be changed by sending 「喝奶也要通知」 on LINE.
 */
export function NoticesPage() {
  const { user, login } = useAuth();
  const [params, setParams] = useSearchParams();
  const kids = Array.from(new Map((user?.grants || []).map((g) => [g.childId, g.childAlias || '寶寶'])).entries()).map(([id, name]) => ({ id, name }));
  const child = kids.find((k) => k.id === params.get('child_id')) || kids[0];
  const settings = useApi<NoticeSettings>(child ? `/api/children/${child.id}/notice-settings` : null);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [said, setSaid] = useState('');
  const [asking, setAsking] = useState<NoticeKind | null>(null);

  function change(kind: NoticeKind, on: boolean) {
    if (!on && ASK_BEFORE_OFF[kind.key]) setAsking(kind);
    else void toggle(kind, on);
  }

  async function toggle(kind: NoticeKind, on: boolean) {
    if (!child) return;
    setSaving(kind.key); setError(''); setSaid('');
    const before = settings.data;
    settings.setData((prev) => ({ kinds: (prev?.kinds || []).map((k) => (k.key === kind.key ? { ...k, on } : k)) }));
    try {
      settings.setData(await api<NoticeSettings>(`/api/children/${child.id}/notice-settings`, { method: 'PUT', body: { key: kind.key, on } }));
      setSaid(`已改好：${kind.label}${on ? '會馬上通知' : '改到每日摘要'}`);
    } catch (e) {
      if (before) settings.setData(before);
      setError(`沒有改成：${(e as Error).message}`);
    } finally { setSaving(null); }
  }

  const body = () => {
    if (!user) return <EmptyState icon="login" title="請先登入" description="登入 LINE 後才能設定通知" action={<Button onClick={login}>以 LINE 登入</Button>} />;
    if (!child) return <EmptyState icon="child_care" title="還沒有寶寶" description="有寶寶之後，就能選擇哪些紀錄要馬上通知" />;
    return (
      <>
        <section className="rounded-[22px] bg-sun-soft pl-5 pr-3 py-4 flex items-center gap-3">
          <div className="flex-1">
            <h2 className="text-[24px] leading-8 text-ink font-heavy">哪些紀錄要馬上通知</h2>
            <p className="text-[15px] leading-6 text-ink-2 mt-1">已開啟的項目，記錄後會立即用 LINE 通知對方；未開啟的項目，會整理在晚上的每日摘要</p>
          </div>
          <CareIcon name="message" size={84} />
        </section>
        {kids.length > 1 && (
          <ChildTabs items={kids} value={child.id} onChange={(id) => { const p = new URLSearchParams(params); p.set('child_id', id); setParams(p, { replace: true }); }} />
        )}
        {settings.loading && !settings.data && <LoadingState label="載入通知設定" rows={4} />}
        {settings.error && !settings.data && <ErrorState message={`通知設定載入失敗：${settings.error.message}`} onRetry={settings.reload} />}
        {settings.data && (
          <ul aria-label={`${child.name}的通知項目`} className="rounded-card bg-paper-raised border border-rule px-4">
            {settings.data.kinds.map((k, i) => (
              <li key={k.key} className={i ? 'dash-rule bg-top' : ''}>
                <Switch on={k.on} label={k.label} hint={k.hint} icon={ICON[k.key] || 'journal'} disabled={saving === k.key} onChange={(on) => change(k, on)} />
              </li>
            ))}
          </ul>
        )}
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
        {/* Read out by screen readers when a change is saved; seen as a short line too. */}
        <p role="status" aria-live="polite" className="text-[15px] text-ok min-h-[1.5em]">{said}</p>
        <p className="text-[14px] leading-6 text-ink-2">也可以在 LINE 傳「喝奶也要通知」「體溫不用通知」來改，兩邊是同一份設定</p>
      </>
    );
  };

  return (
    <Page title="通知項目" back="/children" plainBack>
      {body()}
      <BottomSheet
        open={Boolean(asking)}
        onClose={() => setAsking(null)}
        title={`確定不馬上通知${asking?.label || ''}？`}
        footer={(
          <div className="flex flex-col gap-2">
            <Button block onClick={() => setAsking(null)}>保持馬上通知</Button>
            <Button block variant="outline" onClick={() => { const k = asking!; setAsking(null); void toggle(k, false); }}>確定關掉</Button>
          </div>
        )}
      >
        <p className="text-[17px] leading-7 text-ink">{asking ? ASK_BEFORE_OFF[asking.key] : ''}</p>
      </BottomSheet>
    </Page>
  );
}
