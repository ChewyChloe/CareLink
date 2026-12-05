import React from 'react';
import { useNavigate } from 'react-router-dom';
import { CareIcon, CareIconName, Chip } from '../../components/ui';
import { cx } from '../../lib/cx';
import { useApi } from '../../lib/useApi';
import type { DailySummary } from '../entry/categories';
import type { ChildOverviewItem, RemindersData } from './types';
import { WeekStrip } from './WeekStrip';

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const longDate = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return `${m}月${d}日 星期${WEEK[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}`;
};
const sleepShort = (min?: number) => {
  if (!min) return null;
  const h = Math.floor(min / 60);
  return h ? `${h}時${min % 60 ? `${min % 60}分` : ''}` : `${min}分`;
};

/** Synthetic tallies for ?preview=true. */
const PREVIEW_SUMMARY: Partial<DailySummary> = { total_feed_amount_ml: 150, feed_count: 1, total_sleep_minutes: 85, sleep_segments: 1, diaper_count: 2 };

/** One child's day: who and when, the hero count, three tallies, then what needs doing. */
export const ChildToday: React.FC<{
  child: ChildOverviewItem;
  reminders: RemindersData;
  todayKey: string;
  isPreview: boolean;
  tabs?: React.ReactNode;
}> = ({ child, reminders, todayKey, isPreview, tabs }) => {
  const navigate = useNavigate();
  const summary = useApi<DailySummary>(isPreview ? null : `/api/children/${child.id}/summary`);
  const s = isPreview ? PREVIEW_SUMMARY : summary.data;
  const q = `child_id=${encodeURIComponent(child.id)}${isPreview ? '&preview=true' : ''}`;
  const n = child.todayRecordCount;
  const status = child.todayCareStatus.replace(/^今日/, '');
  const pickups = reminders.plannedPickups.filter((p) => p.childId === child.id);
  const supplies = reminders.supplyTasks.filter((t) => t.childId === child.id);
  const toDo = supplies.length + child.pendingHandoffCount;

  const tallies: Array<{ icon: CareIconName; label: string; value: string | null }> = [
    { icon: 'milk', label: '喝奶', value: s?.total_feed_amount_ml ? `${s.total_feed_amount_ml} ml` : null },
    { icon: 'sleep', label: '睡眠', value: sleepShort(s?.total_sleep_minutes) },
    { icon: 'diaper', label: '尿布', value: s?.diaper_count ? `${s.diaper_count}次` : null },
  ];

  return (
    <article aria-label={child.nickname} className="flex flex-col gap-5">
      <header className="flex items-center gap-4">
        {child.avatarUrl
          ? <img src={child.avatarUrl} alt="" className="w-16 h-16 rounded-full object-cover" />
          : <CareIcon name="mascot" size={68} />}
        <span className="w-px self-stretch bg-rule" aria-hidden />
        <div className="min-w-0">
          <p className="text-[15px] text-ink-2">{longDate(todayKey)}</p>
          <h1 className="text-[30px] leading-10 text-ink font-heavy truncate">{child.nickname}的今天</h1>
        </div>
      </header>

      {tabs}

      <WeekStrip todayKey={todayKey} onPick={(d) => navigate(`/timeline?${q}${d === todayKey ? '' : `&date=${d}`}`)} />

      <button
        type="button"
        onClick={() => navigate(`/timeline?${q}`)}
        className="relative overflow-hidden text-left rounded-card bg-sun-soft px-5 py-5 min-h-[168px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
      >
        <span className="relative z-10 flex flex-col items-start gap-2 max-w-[62%]">
          <span className="text-[18px] text-ink">今天已記錄</span>
          <span className="text-[44px] leading-[48px] text-ink font-heavy">{n} <span className="text-[34px]">筆</span></span>
          <Chip tone="success" className="h-8 px-4 text-[16px] bg-dot-green/70 text-ink">{status || '今天'}</Chip>
          {child.latestEventText && <span className="text-[16px] text-ink line-clamp-2">{child.latestEventText}</span>}
        </span>
        <CareIcon name="mascot" size={150} className="absolute right-1 bottom-1 sm:right-6" />
      </button>

      <div className="flex flex-col gap-2">
        <ul className="grid grid-cols-3 gap-2.5" aria-label="今天的數字">
          {tallies.map((t) => (
            <li key={t.label} className="flex items-center gap-1 rounded-2xl bg-paper-raised border border-rule pl-1.5 pr-1 py-3 min-w-0">
              <CareIcon name={t.icon} size={36} />
              <span className="min-w-0">
                <span className="block text-[14px] leading-5 text-ink-2">{t.label}</span>
                <span className={cx('block text-[14px] leading-5 whitespace-nowrap', t.value ? 'text-ink' : 'text-ink-3')}>{t.value || '還沒有'}</span>
              </span>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => navigate(`/timeline?${q}`)} className="self-end h-11 px-1 inline-flex items-center gap-2 text-[17px] text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink rounded-full">
          查看今日誌 <span aria-hidden className="text-[20px]">→</span>
        </button>
      </div>

      <section aria-labelledby={`todo-${child.id}`} className="flex flex-col gap-3 border-t border-rule pt-5">
        <h2 id={`todo-${child.id}`} className="text-[21px] text-ink font-heavy">待辦與交班</h2>
        <div className="grid grid-cols-2 gap-3">
          <TodoCard
            tone="bg-ok-soft"
            icon="handoff"
            title="交班"
            line={supplies.length === 1 && !child.pendingHandoffCount ? `請準備${supplies[0].itemName}` : toDo ? `${toDo}項待準備` : '沒有待辦'}
            onClick={() => navigate(`/handoff?${q}`)}
          />
          <TodoCard tone="bg-accent-soft" icon="billing" title={`${Number(todayKey.slice(5, 7))}月帳單`} line="查看明細" onClick={() => navigate(`/billing?${q}`)} />
        </div>
        {pickups.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => navigate(`/handoff?${q}`)}
            className="flex items-center gap-4 rounded-card bg-paper-raised border border-rule px-4 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
          >
            <CareIcon name="pickup" size={52} />
            <span className="w-px self-stretch bg-rule" aria-hidden />
            <span className="flex-1 min-w-0">
              <span className="block text-[19px] text-ink">{p.pickupTime ? `今晚 ${p.pickupTime}` : '今天'} {p.person ? `${p.person}來接` : '預計接回'}</span>
              {p.note && <span className="block text-[14px] text-ink-2 truncate">{p.note}</span>}
            </span>
            <span aria-hidden className="text-[22px] text-ink">→</span>
          </button>
        ))}
      </section>
    </article>
  );
};

const TodoCard: React.FC<{ tone: string; icon: CareIconName; title: string; line: string; onClick: () => void }> = ({ tone, icon, title, line, onClick }) => (
  <button type="button" onClick={onClick} className={cx('flex items-center gap-2.5 rounded-card px-3 py-4 text-left min-w-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink', tone)}>
    <CareIcon name={icon} size={48} />
    <span className="w-px self-stretch bg-ink/15" aria-hidden />
    <span className="min-w-0">
      <span className="block text-[17px] text-ink font-medium-ink whitespace-nowrap">{title}</span>
      <span className="block text-[15px] text-ink-2">{line}</span>
    </span>
  </button>
);
