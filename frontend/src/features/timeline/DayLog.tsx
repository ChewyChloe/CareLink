import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, EmptyState, ErrorState, LoadingState, useToast } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { confirmedSummary } from '../../lib/confirmed-summary';
import { useApi } from '../../lib/useApi';
import { CorrectionSheet, Editing } from './CorrectionSheet';
import { DaySummary } from './DaySummary';
import { eventMeta } from './describe';
import { EventList } from './EventList';
import { HistorySheet } from './HistorySheet';
import { ReadReceipt, ReceiptState } from './ReadReceipt';
import { CareRecord, DailySummaryMetrics, TimelineResponse, toRecord } from './types';

const failText = (e: ApiError, what: string) => (e.status === 401 ? '登入已過期，請重新登入' : `${what}失敗：${e.message}`);
const newestFirst = (a: CareRecord, b: CareRecord) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at);

/**
 * One child's log for one date. Mounted with a key per child+date so a new day
 * never shows the previous day's data while loading.
 */
export const DayLog: React.FC<{
  childId: string;
  childName: string;
  date: string;
  isToday: boolean;
  isPreview: boolean;
  previewItems: CareRecord[];
  asGuardian: boolean;
  canWrite: boolean;
  onAdd: () => void;
}> = ({ childId, childName, date, isToday, isPreview, previewItems, asGuardian, canWrite, onAdd }) => {
  const toast = useToast();
  const live = !isPreview && childId;
  const timeline = useApi<TimelineResponse>(live ? `/api/children/${childId}/timeline?date=${date}&limit=50` : null);
  const summary = useApi<DailySummaryMetrics>(live ? `/api/children/${childId}/summary?date=${date}` : null);
  const [editing, setEditing] = useState<Editing>(null);
  const [historyOf, setHistoryOf] = useState<CareRecord | null>(null);
  const [receipt, setReceipt] = useState<ReceiptState | undefined>(undefined);
  const receiptSent = useRef(false);

  const items = useMemo(
    () => (isPreview ? previewItems : (timeline.data?.items || []).map(toRecord)).slice().sort(newestFirst),
    [isPreview, previewItems, timeline.data],
  );
  const shownSummary = isPreview ? confirmedSummary(previewItems, date) : summary.data;

  // Parents: opening a day's log records a real daily_log_view (same request as before).
  const sendReceipt = useCallback(() => {
    setReceipt('sending');
    api(`/api/children/${childId}/daily-log-views`, { method: 'POST', body: { care_date: date } })
      .then(() => setReceipt('sent'))
      .catch(() => setReceipt('failed'));
  }, [childId, date]);
  useEffect(() => {
    if (!asGuardian || isPreview || !timeline.data || receiptSent.current) return;
    receiptSent.current = true;
    sendReceipt();
  }, [asGuardian, isPreview, timeline.data, sendReceipt]);

  const onSaved = (action: 'CORRECT' | 'VOID') => {
    const label = editing ? eventMeta(editing.item.event_type).label : '';
    setEditing(null);
    toast(action === 'CORRECT' ? `已更正${childName}的${label}紀錄` : `已作廢${childName}的${label}紀錄`);
    timeline.reload();
    summary.reload();
  };

  if (!isPreview && timeline.loading && !timeline.data) return <LoadingState label="載入日誌" rows={4} />;
  if (!isPreview && timeline.error) {
    return (
      <ErrorState message={failText(timeline.error, '日誌載入')} onRetry={() => { timeline.reload(); summary.reload(); }} />
    );
  }

  const status = timeline.data?.parent_read_status;
  return (
    <>
      <DaySummary
        summary={shownSummary}
        loading={!isPreview && summary.loading}
        error={!isPreview && summary.error ? failText(summary.error, '摘要載入') : undefined}
        isToday={isToday}
        isPreview={isPreview}
      />

      <section aria-labelledby="timeline-title" className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pb-2 border-b-2 border-rule">
          <h2 id="timeline-title" className="flex items-baseline gap-3">
            <span className="text-[24px] text-ink font-heavy">{isToday ? '今天發生的事' : '這天發生的事'}</span>
            {items.length > 0 && <span className="text-[16px] text-ink-2">{items.length}筆紀錄</span>}
          </h2>
          {!isPreview && (
            <ReadReceipt asGuardian={asGuardian} viewed={Boolean(status?.viewed)} viewedAt={status?.viewed_at} receipt={receipt} onRetry={sendReceipt} />
          )}
        </div>
        {items.length === 0 ? (
          <EmptyState
            icon="edit_calendar"
            title={isToday ? '今天還沒有已確認的紀錄' : '這天沒有已確認的紀錄'}
            description={canWrite ? '可以手動記一筆，或在 LINE 傳訊息給 CareLink 整理。' : '保母記錄並確認後，會出現在這裡。'}
            action={canWrite ? <Button onClick={onAdd}>記一筆</Button> : undefined}
            className="py-8"
          />
        ) : (
          <EventList
            items={items}
            canWrite={canWrite && !isPreview}
            onHistory={isPreview ? undefined : (it) => setHistoryOf(it)}
            onCorrect={(it) => setEditing({ item: it, action: 'CORRECT' })}
            onVoid={(it) => setEditing({ item: it, action: 'VOID' })}
            canPhoto={!isPreview}
            onPhotosChanged={() => timeline.reload()}
          />
        )}
        {isPreview && <p className="text-[13px] text-ink-3">摘要依上面的合成紀錄計算。</p>}
      </section>

      <CorrectionSheet editing={editing} onClose={() => setEditing(null)} onSaved={onSaved} />
      {!isPreview && <HistorySheet item={historyOf} onClose={() => setHistoryOf(null)} />}
    </>
  );
};
