import React from 'react';
import { InlineAlert, Skeleton, StatTile } from '../../components/ui';
import { sleepParts } from './describe';
import type { DailySummaryMetrics } from './types';

/** Totals for the day, set straight on the page. Counted from confirmed events only. */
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
      <div className="grid grid-cols-2 gap-x-6 gap-y-3" role="status">
        <span className="sr-only">摘要載入中</span>
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14" />)}
      </div>
    );
  }
  if (!s.total_records) return null;
  const sleep = sleepParts(s.total_sleep_minutes || 0);
  return (
    <section aria-label={`${title}的摘要`} className="grid grid-cols-2 gap-x-6 gap-y-4">
      <StatTile
        label={s.feed_count ? `喝奶 ${s.feed_count} 次` : '喝奶'}
        value={s.total_feed_amount_ml || 0}
        unit="ml"
      />
      <StatTile
        label={s.sleep_segments ? `睡眠 ${s.sleep_segments} 段` : '睡眠'}
        value={sleep.map(([n, u], i) => (
          <React.Fragment key={u}>{i > 0 && ' '}{n} <span className="text-[14px] text-ink-2">{u}</span></React.Fragment>
        ))}
      />
      <StatTile label="換尿布" value={s.diaper_count || 0} unit="次" />
      <StatTile
        label="最近體溫"
        value={typeof s.latest_temperature === 'number' ? s.latest_temperature : <span className="text-ink-3 text-[20px]">未記錄</span>}
        unit={typeof s.latest_temperature === 'number' ? '°C' : undefined}
      />
    </section>
  );
};
