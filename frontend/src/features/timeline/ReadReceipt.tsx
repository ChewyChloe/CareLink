import React from 'react';
import { Button, Card, IconBadge } from '../../components/ui';

export type ReceiptState = 'sending' | 'sent' | 'failed';

const when = (iso?: string | null) =>
  iso ? new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)) : '';

/**
 * The parent "已讀" for this day's log, from real daily_log_views only.
 * Parents: opening the log records the view; we say so only after the server accepted it.
 * Caregivers: whether a parent has opened this day's log, and when.
 */
export const ReadReceipt: React.FC<{
  asGuardian: boolean;
  viewed: boolean;
  viewedAt?: string | null;
  receipt?: ReceiptState;
  onRetry: () => void;
}> = ({ asGuardian, viewed, viewedAt, receipt, onRetry }) => {
  let icon = 'mark_chat_unread';
  let tone: 'success' | 'neutral' | 'error' = 'neutral';
  let title: string;
  let detail: string;
  let action: React.ReactNode = null;

  if (asGuardian) {
    if (receipt === 'sent') {
      icon = 'mark_chat_read'; tone = 'success';
      title = '已讀';
      detail = '保母可以看到你看過這天的日誌';
    } else if (receipt === 'failed') {
      icon = 'sync_problem'; tone = 'error';
      title = '已讀狀態送出失敗';
      detail = '保母暫時看不到你已讀，可以再試一次';
      action = <Button variant="tonal" size="sm" icon="refresh" onClick={onRetry}>再試一次</Button>;
    } else {
      icon = 'schedule';
      title = '正在標記已讀…';
      detail = '完成後保母就能看到你看過這天的日誌';
    }
  } else if (viewed) {
    icon = 'mark_chat_read'; tone = 'success';
    title = '家長已讀';
    detail = viewedAt ? `${when(viewedAt)} 看過這天的日誌` : '家長看過這天的日誌';
  } else {
    title = '家長還沒看這天的日誌';
    detail = '家長打開日誌後，這裡會顯示已讀';
  }

  return (
    <Card className="flex items-center gap-3 py-3" role="status" aria-live="polite">
      <IconBadge icon={icon} tone={tone} />
      <div className="flex-1 min-w-0">
        <p className="text-[15px] text-on-surface">{title}</p>
        <p className="text-[13px] text-on-surface-variant">{detail}</p>
      </div>
      {action}
    </Card>
  );
};
