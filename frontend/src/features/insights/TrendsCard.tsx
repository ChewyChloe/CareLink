import React from 'react';
import { Card, CareIcon, CareIconName } from '../../components/ui';
import { useApi } from '../../lib/useApi';

export interface TrendsData {
  status: 'LEARNING' | 'READY';
  days: number;
  days_needed: number;
  usual: { milk_ml: number | null; sleep_min: number | null; diapers: number | null; bowel_every: number | null };
  items: Array<{ metric: 'MILK' | 'SLEEP' | 'DIAPER' | 'BOWEL'; title: string; detail: string }>;
}
const ICON: Record<TrendsData['items'][number]['metric'], CareIconName> = { MILK: 'milk', SLEEP: 'sleep', DIAPER: 'diaper', BOWEL: 'diaper' };

/** The last few days next to this child's own days before them. Says what differs, never why. */
export const TrendsCard: React.FC<{ childId: string; preview?: TrendsData }> = ({ childId, preview }) => {
  const res = useApi<TrendsData>(preview ? null : `/api/children/${childId}/trends`);
  const t = preview || res.data;
  // An extra on this page: when it can't be loaded the report still stands.
  if (!t?.status) return null;
  const left = Math.max(1, t.days_needed - t.days);
  return (
    <section aria-label="和平常比" className="flex flex-col gap-2">
      {t.items.length > 0 ? (
        <Card tone="peach" className="flex flex-col gap-3">
          <h2 className="text-[21px] text-ink font-heavy">這幾天和平常不太一樣</h2>
          <ul className="flex flex-col gap-3">
            {t.items.map((i) => (
              <li key={i.metric} className="flex items-start gap-3">
                <CareIcon name={ICON[i.metric]} size={40} />
                <div className="min-w-0">
                  <p className="text-[17px] leading-7 text-ink font-medium-ink">{i.title}</p>
                  <p className="text-[15px] leading-6 text-ink-2">{i.detail}</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="text-[14px] leading-6 text-ink-2">只和寶寶自己前兩週的紀錄比。不放心時，請問醫師</p>
        </Card>
      ) : (
        <Card tone={t.status === 'READY' ? 'ok' : 'well'} className="flex items-center gap-3">
          <CareIcon name={t.status === 'READY' ? 'confirm' : 'journal'} size={40} />
          <p className="text-[16px] leading-7 text-ink">
            {t.status === 'READY' ? '吃、睡、換尿布都和平常差不多' : `再記錄 ${left} 天，就能和寶寶平常的樣子比較`}
          </p>
        </Card>
      )}
    </section>
  );
};
