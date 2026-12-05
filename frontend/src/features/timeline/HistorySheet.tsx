import React from 'react';
import { BottomSheet, Chip, ErrorState, IconBadge, LoadingState } from '../../components/ui';
import { displayTime } from '../../lib/care-display';
import { useApi } from '../../lib/useApi';
import { eventMeta, eventSummary } from './describe';
import type { CareRecord, RevisionItem } from './types';

const ACTION: Record<string, { label: string; tone: 'primary' | 'secondary' | 'error' }> = {
  CREATE: { label: '建立', tone: 'primary' },
  RECORD: { label: '建立', tone: 'primary' },
  CORRECT: { label: '更正', tone: 'secondary' },
  VOID: { label: '作廢', tone: 'error' },
};

const fullTime = (iso: string) =>
  new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

/** Every confirmed revision of one event, newest version last as the server returns it. */
export const HistorySheet: React.FC<{ item: CareRecord | null; onClose: () => void }> = ({ item, onClose }) => {
  const history = useApi<{ revisions?: RevisionItem[] }>(item ? `/api/care-events/${item.event_id}/history` : null);
  if (!item) return null;
  const meta = eventMeta(item.event_type);
  const revisions = history.data?.revisions || [];
  return (
    <BottomSheet open onClose={onClose} title={`${meta.label}的修改紀錄`} icon={<IconBadge icon="history" tone={meta.tone} />}>
      {history.loading ? (
        <LoadingState label="載入修改紀錄" rows={1} />
      ) : history.error ? (
        <ErrorState message={history.error.status === 401 ? '登入已過期，請重新登入' : `修改紀錄載入失敗：${history.error.message}`} onRetry={history.reload} />
      ) : revisions.length === 0 ? (
        <p className="py-6 text-center text-[14px] text-on-surface-variant">沒有可顯示的版本。</p>
      ) : (
        <ol className="flex flex-col gap-2 pb-2">
          {revisions.map((rev) => {
            const a = ACTION[rev.action] || { label: rev.action, tone: 'primary' as const };
            return (
              <li key={rev.id} className="rounded-2xl bg-surface-container-low p-3 flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <span className="text-[15px] text-on-surface">第 {rev.revision_no} 版</span>
                  <Chip tone={a.tone}>{a.label}</Chip>
                  <span className="ml-auto text-[13px] text-on-surface-variant tabular-nums">{displayTime(rev.occurred_at)}</span>
                </div>
                <p className="text-[14px] text-on-surface">{eventSummary(item.event_type, rev.payload) || meta.label}</p>
                {rev.reason && <p className="text-[13px] text-on-surface-variant">原因：{rev.reason}</p>}
                {rev.confirmed_at && <p className="text-[12px] text-outline">確認於 {fullTime(rev.confirmed_at)}</p>}
              </li>
            );
          })}
        </ol>
      )}
    </BottomSheet>
  );
};
