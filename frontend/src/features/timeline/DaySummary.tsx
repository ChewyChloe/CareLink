import React from 'react';
import { Card, InlineAlert, SectionTitle, Skeleton, StatTile } from '../../components/ui';
import { sleepParts } from './describe';
import type { DailySummaryMetrics } from './types';

const Unit: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="text-[13px] text-on-surface-variant">{children}</span>
);

/** Totals for the day, counted by the server (or confirmedSummary in preview) from confirmed events only. */
export const DaySummary: React.FC<{
  summary: DailySummaryMetrics | undefined;
  loading: boolean;
  error?: string;
  isToday: boolean;
  isPreview: boolean;
}> = ({ summary: s, loading, error, isToday, isPreview }) => {
  const title = isToday ? '今天的摘要' : '這天的摘要';
  const subtitle = isPreview ? '依下方合成紀錄計算' : '只計算已確認的紀錄';
  return (
    <Card as="section" aria-label={title} className="flex flex-col gap-3">
      <SectionTitle title={title} subtitle={subtitle} />
      {error ? (
        <InlineAlert tone="error">{error}</InlineAlert>
      ) : loading || !s ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[76px]" />)}
        </div>
      ) : !s.total_records ? (
        <p className="text-[14px] text-on-surface-variant">這天還沒有可以統計的紀錄。</p>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <StatTile
            icon="device_thermostat"
            tone="primary"
            label="最近體溫"
            value={typeof s.latest_temperature === 'number' ? s.latest_temperature : <span className="text-on-surface-variant">未記錄</span>}
            unit={typeof s.latest_temperature === 'number' ? '°C' : undefined}
          />
          <StatTile
            icon="baby_changing_station"
            tone="secondary"
            label={s.feed_count ? `喝奶 · ${s.feed_count} 次` : '喝奶'}
            value={s.total_feed_amount_ml || 0}
            unit="ml"
          />
          <StatTile icon="water_drop" tone="tertiary" label="換尿布" value={s.diaper_count || 0} unit="次" />
          <StatTile
            icon="bedtime"
            tone="tertiary"
            label={s.sleep_segments ? `睡眠 · ${s.sleep_segments} 段` : '睡眠'}
            value={sleepParts(s.total_sleep_minutes || 0).map(([n, u], i) => (
              <React.Fragment key={u}>{i > 0 && ' '}{n} <Unit>{u}</Unit></React.Fragment>
            ))}
          />
        </div>
      )}
    </Card>
  );
};
