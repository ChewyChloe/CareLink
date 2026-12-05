import React from 'react';
import { CareIcon, CareIconName, InlineAlert, Skeleton } from '../../components/ui';
import { cx } from '../../lib/cx';
import type { DailySummaryMetrics } from './types';

const clock = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;

/** The day's four tallies in one beige card, each beside its sticker. Confirmed events only. */
export const DaySummary: React.FC<{
  summary: DailySummaryMetrics | undefined;
  loading: boolean;
  error?: string;
  isToday: boolean;
  isPreview: boolean;
}> = ({ summary: s, loading, error, isToday }) => {
  const title = isToday ? '今天' : '這天';
  if (error) return <InlineAlert tone="error">{error}</InlineAlert>;
  if (loading || !s) {
    return (
      <div role="status"><span className="sr-only">摘要載入中</span><Skeleton className="h-[184px]" /></div>
    );
  }
  if (!s.total_records) return null;
  const temp = typeof s.latest_temperature === 'number' ? `${s.latest_temperature}°C` : null;
  const cells: Array<{ icon: CareIconName; label: string; value: string | null; big?: boolean }> = [
    { icon: 'milk', label: '喝奶', value: s.feed_count ? `${s.feed_count}次 / ${s.total_feed_amount_ml || 0} ml` : null },
    { icon: 'sleep', label: '睡眠', value: s.sleep_segments ? `${s.sleep_segments}段 / ${clock(s.total_sleep_minutes || 0)}` : null },
    { icon: 'diaper', label: '換尿布', value: s.diaper_count ? `${s.diaper_count}次` : null },
    { icon: 'temperature', label: '最近體溫', value: temp, big: true },
  ];
  return (
    <section aria-label={`${title}的摘要`} className="rounded-card bg-well px-3 grid grid-cols-2">
      {cells.map((c, i) => (
        <div key={c.label} className={cx('flex items-center gap-2 py-4 px-0.5 min-w-0', i % 2 === 0 && 'border-r border-rule pr-3', i % 2 === 1 && 'pl-3', i < 2 && 'border-b border-rule')}>
          <CareIcon name={c.icon} size={44} />
          <span className="w-px self-stretch my-1 bg-rule" aria-hidden />
          <span className="min-w-0">
            <span className="block text-[15px] text-ink">{c.label}</span>
            <span className={cx('block leading-6 break-keep', c.value ? 'text-ink font-heavy' : 'text-ink-3', c.big && c.value ? 'text-[22px]' : 'text-[15px]')}>{c.value || '未記錄'}</span>
          </span>
        </div>
      ))}
    </section>
  );
};
