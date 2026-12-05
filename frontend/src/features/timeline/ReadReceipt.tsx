import React from 'react';
import { Icon } from '../../components/ui';
import { cx } from '../../lib/cx';

export type ReceiptState = 'sending' | 'sent' | 'failed';

const when = (iso?: string | null) =>
  iso ? new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)) : '';

/**
 * The parent "已讀" for this day's log, from real daily_log_views only. One line.
 * Parents: we say 已讀 only after the server accepted the view.
 * Caregivers: whether a parent has opened this day's log, and when.
 */
export const ReadReceipt: React.FC<{
  asGuardian: boolean;
  viewed: boolean;
  viewedAt?: string | null;
  receipt?: ReceiptState;
  onRetry: () => void;
}> = ({ asGuardian, viewed, viewedAt, receipt, onRetry }) => {
  let icon = 'radio_button_unchecked';
  let text: string;
  let tone = 'bg-well-2 text-ink-2';
  if (asGuardian) {
    if (receipt === 'sent') { icon = 'done_all'; tone = 'bg-ok-chip text-ok'; text = '已讀，保母可以看到你看過這天的日誌'; }
    else if (receipt === 'failed') { icon = 'error'; tone = 'bg-accent-soft text-accent'; text = '已讀狀態送出失敗，保母暫時看不到'; }
    else { icon = 'schedule'; text = '正在標記已讀…'; }
  } else if (viewed) {
    icon = 'done_all'; tone = 'bg-ok-chip text-ink';
    text = viewedAt ? `家長已讀 ${when(viewedAt)}` : '家長已讀';
  } else {
    text = '家長還沒看這天的日誌';
  }
  return (
    <p className="flex items-center gap-1" role="status" aria-live="polite">
      <span className={cx('inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1 rounded-full text-[14px] leading-5', tone)}>
        <Icon name={icon} size={17} />
        <span>{text}</span>
      </span>
      {asGuardian && receipt === 'failed' && (
        <button type="button" onClick={onRetry} className="h-11 px-2 text-accent underline underline-offset-4 decoration-accent/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink rounded-full">再試一次</button>
      )}
    </p>
  );
};
