import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChildAvatar, Chip, ErrorState, Icon, IconBadge, LoadingState, Page, Card, useToast, EmptyState, Button } from '../components/ui';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import { cx } from '../lib/cx';
import { CATEGORIES, DailySummary, EntryCategory } from '../features/entry/categories';
import { EntrySheet, EntrySubmission } from '../features/entry/EntrySheet';

interface ChildInfo { id: string; displayAlias: string }

export const NewEntryPage: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const children = useApi<ChildInfo[]>('/api/children');
  const list = children.data || [];
  const child = list.find((c) => c.id === params.get('child_id')) || list[0];
  const summary = useApi<DailySummary>(child ? `/api/children/${child.id}/summary` : null);
  const [active, setActive] = useState<EntryCategory | null>(null);

  // Links like /entry?tab=growth open that category's form directly, once.
  const tab = params.get('tab');
  useEffect(() => {
    if (!tab || !child) return;
    const match = CATEGORIES.find((c) => c.key.toLowerCase().startsWith(tab.toLowerCase()));
    if (match) setActive(match);
    const p = new URLSearchParams(params); p.delete('tab'); setParams(p, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, child?.id]);

  const today = useMemo(() => new Intl.DateTimeFormat('zh-TW', { month: 'long', day: 'numeric', weekday: 'short' }).format(new Date()), []);

  const save = async ({ eventType, time, payload }: EntrySubmission) => {
    await api(`/api/children/${child!.id}/events`, { method: 'POST', body: { event_type: eventType, occurred_at: time, payload } });
    setActive(null);
    toast(`已記錄${child!.displayAlias}的${active?.label}`);
    summary.reload();
  };

  const selectChild = (id: string) => { const p = new URLSearchParams(params); p.set('child_id', id); setParams(p, { replace: true }); };

  const body = () => {
    if (children.loading) return <LoadingState label="載入孩子資料" rows={4} />;
    if (children.error) return <ErrorState message={children.error.message} onRetry={children.reload} />;
    if (!child) return <EmptyState icon="child_care" title="還沒有可以記錄的孩子" description="接受家長的照護邀請後，就能在這裡記錄。" />;
    if (summary.error) return <ErrorState message={`今日摘要載入失敗：${summary.error.message}`} onRetry={summary.reload} />;
    const s = summary.data;
    return (
      <>
        <Card className="flex items-center gap-3">
          <ChildAvatar name={child.displayAlias} size={44} />
          <div className="flex-1 min-w-0">
            <p className="text-[13px] text-on-surface-variant">{today}</p>
            <p className="text-[17px] text-on-surface">{summary.loading ? '讀取今天的紀錄…' : `今天已記錄 ${s?.total_records ?? 0} 筆`}</p>
          </div>
          <Button variant="ghost" size="sm" icon="auto_stories" onClick={() => navigate(`/timeline?child_id=${child.id}`)}>看日誌</Button>
        </Card>

        <section aria-labelledby="cat-heading" className="flex flex-col gap-3">
          <h2 id="cat-heading" className="text-[15px] text-on-surface-variant px-1">選擇要記錄的項目</h2>
          <ul className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {CATEGORIES.map((c) => {
              const info = s && c.summary?.(s);
              return (
                <li key={c.key}>
                  <button
                    type="button"
                    onClick={() => setActive(c)}
                    className={cx(
                      'w-full h-full min-h-[104px] text-left rounded-card bg-surface-container-lowest border border-surface-container-high/70 shadow-card',
                      'p-3.5 flex flex-col gap-2 transition-all active:scale-[0.98] hover:shadow-raised',
                      'focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
                    )}
                  >
                    <span className="flex items-start justify-between gap-2">
                      <IconBadge icon={c.icon} tone={c.tone} />
                      {info && <Chip tone={c.tone}>{info}</Chip>}
                    </span>
                    <span>
                      <span className="block text-[17px] text-on-surface">{c.label}</span>
                      <span className="block text-[12px] text-on-surface-variant">{c.hint}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
        <p className="flex items-center gap-1.5 text-[13px] text-on-surface-variant px-1">
          <Icon name="lightbulb" size={16} />也可以直接在 LINE 傳訊息給 CareLink，例如「10:30 喝奶 150ml」
        </p>
      </>
    );
  };

  return (
    <Page
      title="新增紀錄"
      subtitle={child ? child.displayAlias : undefined}
      headerExtra={list.length > 1 ? (
        <div className="flex gap-2 overflow-x-auto -mx-1 px-1" role="tablist" aria-label="選擇孩子">
          {list.map((c) => (
            <button key={c.id} role="tab" aria-selected={c.id === child?.id} onClick={() => selectChild(c.id)} className={cx('shrink-0 h-9 pl-1 pr-3.5 rounded-full flex items-center gap-2 text-[14px] border transition', c.id === child?.id ? 'bg-primary-fixed border-primary text-on-primary-fixed-variant' : 'bg-surface-container-lowest border-surface-container-high text-on-surface')}>
              <ChildAvatar name={c.displayAlias} size={28} />{c.displayAlias}
            </button>
          ))}
        </div>
      ) : undefined}
    >
      {body()}
      <EntrySheet category={active} childName={child?.displayAlias || ''} onClose={() => setActive(null)} onSubmit={save} />
    </Page>
  );
};
