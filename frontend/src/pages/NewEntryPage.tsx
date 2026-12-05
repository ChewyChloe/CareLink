import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CareIcon, ChildTabs, EmptyState, ErrorState, LoadingState, Page, useToast } from '../components/ui';
import { api } from '../lib/api';
import { CATEGORY_STICKER } from '../lib/care-sticker';
import { cx } from '../lib/cx';
import { useApi } from '../lib/useApi';
import { CATEGORIES, DailySummary, EntryCategory } from '../features/entry/categories';
import { EntrySheet, EntrySubmission } from '../features/entry/EntrySheet';

interface ChildInfo { id: string; displayAlias: string }

/** The nine everyday categories get big sticker tiles; the rest sit in a row of pills below. */
const MAIN = ['FEED', 'SLEEP', 'DIAPER', 'MEAL', 'TEMPERATURE', 'PICKUP', 'MEDICATION', 'ACTIVITY', 'GROWTH_MEASUREMENT'];

/** Today's tally as a short tag under a tile: 今天 1 次, 36.8°C. */
function tag(key: string, s?: Partial<DailySummary>): string | null {
  if (!s) return null;
  const n = (v: number | undefined, unit: string) => (v ? `今天 ${v} ${unit}` : null);
  switch (key) {
    case 'FEED': return n(s.feed_count, '次');
    case 'SLEEP': return n(s.sleep_segments, '段');
    case 'DIAPER': return n(s.diaper_count, '次');
    case 'MEAL': return n(s.meal_count, '餐');
    case 'TEMPERATURE': return typeof s.latest_temperature === 'number' ? `${s.latest_temperature}°C` : null;
    case 'MEDICATION': return n(s.medication_count, '次');
    case 'ACTIVITY': return n(s.activity_count, '次');
    case 'GROWTH_MEASUREMENT': return n(s.growth_count, '次');
    default: return null;
  }
}

export const NewEntryPage: React.FC = () => {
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

  const today = useMemo(() => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'long', day: 'numeric' }).format(new Date()), []);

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
    const main = MAIN.map((k) => CATEGORIES.find((c) => c.key === k)).filter(Boolean) as EntryCategory[];
    const more = CATEGORIES.filter((c) => !MAIN.includes(c.key));
    return (
      <>
        <div className="flex flex-col items-center gap-1 -mt-1">
          <h2 className="text-[34px] leading-[44px] text-ink font-heavy">今天要記什麼？</h2>
          <svg viewBox="0 0 220 12" className="w-56 h-3 text-dot-orange" aria-hidden><path d="M4 8 C 60 3, 150 3, 216 7" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" /></svg>
          <p className="text-[15px] text-ink-2 mt-1">{summary.loading ? '讀取今天的紀錄…' : `今天已記錄 ${s?.total_records ?? 0} 筆`}</p>
        </div>

        <ul className="grid grid-cols-3 gap-2.5" aria-label="紀錄類別">
          {main.map((c) => {
            const t = tag(c.key, s);
            return (
              <li key={c.key}>
                <button
                  type="button"
                  onClick={() => setActive(c)}
                  className={cx(
                    'w-full aspect-[0.86] rounded-[22px] flex flex-col items-center justify-center gap-1 px-1 transition-colors',
                    'focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink',
                    'bg-well hover:bg-sun-soft active:bg-sun-soft',
                  )}
                >
                  <CareIcon name={CATEGORY_STICKER[c.key]} size={72} />
                  <span className="text-[19px] text-ink font-medium-ink">{c.label}</span>
                  <span className={cx('h-7 px-3 rounded-full text-[13px] flex items-center', t ? 'bg-ok-chip text-ink' : 'text-ink-3')}>{t || c.hint}</span>
                </button>
              </li>
            );
          })}
        </ul>

        <div className="flex flex-wrap items-center gap-2" aria-label="其他類別">
          <span className="text-[15px] text-ink-2 mr-1">其他</span>
          {more.map((c) => (
            <button key={c.key} type="button" onClick={() => setActive(c)} className="h-10 pl-1.5 pr-4 rounded-full bg-well text-[16px] text-ink inline-flex items-center gap-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">
              <CareIcon name={CATEGORY_STICKER[c.key] || 'journal'} size={30} />{c.label}
            </button>
          ))}
        </div>

        <section aria-labelledby="voice-heading" className="rounded-card bg-ok-soft px-5 py-4 flex flex-col gap-3">
          <h2 id="voice-heading" className="text-[20px] text-ink font-heavy">用說的也可以</h2>
          <p className="self-start relative bg-paper-raised rounded-[20px] px-4 py-2.5 text-[16px] text-ink">
            「十點半喝奶 150，十一點睡著」
          </p>
          <p className="text-[14px] leading-6 text-ink-2">
            現在可以在 LINE 傳這樣的文字給 CareLink，會整理成草稿讓你確認。App 內直接按住說話，下一版上線。
          </p>
          <button type="button" disabled className="h-14 rounded-full bg-sun/60 text-ink/70 font-heavy text-[19px] inline-flex items-center justify-center gap-2 cursor-not-allowed">
            <CareIcon name="microphone" size={40} className="opacity-70" />按住說話・即將推出
          </button>
        </section>
      </>
    );
  };

  return (
    <Page
      title={child ? `${child.displayAlias}・${today}` : '新增紀錄'}
      center
      quietTitle
      closeTo={`/children${child ? `?child_id=${encodeURIComponent(child.id)}` : ''}`}
      headerExtra={list.length > 1 ? (
        <ChildTabs items={list.map((c) => ({ id: c.id, name: c.displayAlias }))} value={child?.id} onChange={selectChild} className="justify-center" />
      ) : undefined}
    >
      {body()}
      <EntrySheet category={active} childName={child?.displayAlias || ''} onClose={() => setActive(null)} onSubmit={save} />
    </Page>
  );
};
