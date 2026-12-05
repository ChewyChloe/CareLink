import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChildTabs, ErrorState, LoadingState, Page, useToast, EmptyState } from '../components/ui';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import { cx } from '../lib/cx';
import { CATEGORIES, DailySummary, EntryCategory } from '../features/entry/categories';
import { EntrySheet, EntrySubmission } from '../features/entry/EntrySheet';

interface ChildInfo { id: string; displayAlias: string }

const linkClass =
  'h-11 inline-flex items-center text-[15px] text-accent underline underline-offset-4 decoration-accent/30 hover:decoration-accent ' +
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent rounded-control';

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
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <p className="text-[16px] leading-7 text-ink-2">
            {today}，{summary.loading ? <span>讀取今天的紀錄…</span> : <span>今天已記錄 {s?.total_records ?? 0} 筆</span>}
          </p>
          <button type="button" className={linkClass} onClick={() => navigate(`/timeline?child_id=${child.id}`)}>看日誌</button>
        </div>

        <section aria-labelledby="cat-heading" className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between">
            <h2 id="cat-heading" className="text-[17px] text-ink">要記什麼</h2>
            <span className="text-[14px] text-ink-3">今天</span>
          </div>
          <ul className="divide-y divide-rule border-y border-rule">
            {CATEGORIES.map((c) => {
              const info = s && c.summary?.(s);
              return (
                <li key={c.key}>
                  <button
                    type="button"
                    onClick={() => setActive(c)}
                    className={cx(
                      'w-full min-h-[52px] py-3 flex items-baseline gap-3 text-left hover:bg-well/60',
                      'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
                    )}
                  >
                    <span className="text-[17px] text-ink shrink-0">{c.label}</span>
                    <span className="flex-1 min-w-0 truncate text-[14px] text-ink-3">{c.hint}</span>
                    <span className={cx('shrink-0 text-[15px] tabular-nums', info ? 'text-ink-2' : 'text-ink-3')}>{info || ''}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="text-[14px] leading-6 text-ink-3">也可以在 LINE 直接傳訊息給 CareLink，例如「10:30 喝奶 150ml」。</p>
        </section>
      </>
    );
  };

  return (
    <Page
      title="新增紀錄"
      subtitle={list.length > 1 ? undefined : child?.displayAlias}
      headerExtra={list.length > 1 ? (
        <ChildTabs items={list.map((c) => ({ id: c.id, name: c.displayAlias }))} value={child?.id} onChange={selectChild} />
      ) : undefined}
    >
      {body()}
      <EntrySheet category={active} childName={child?.displayAlias || ''} onClose={() => setActive(null)} onSubmit={save} />
    </Page>
  );
};
