import React, { useState } from 'react';
import { Button, Chip, Icon, IconBadge } from '../../components/ui';
import { displayTime } from '../../lib/care-display';
import { cx } from '../../lib/cx';
import { eventMeta, eventSummary } from './describe';
import type { CareRecord } from './types';

const SOURCE: Record<string, string> = { LINE_AI: '由 LINE 訊息整理', MANUAL: '手動記錄', SYSTEM: '系統建立' };

/** Vertical timeline of the day's confirmed events; tap a row for details and actions. */
export const EventList: React.FC<{
  items: CareRecord[];
  canWrite: boolean;
  onHistory?: (item: CareRecord) => void;
  onCorrect: (item: CareRecord) => void;
  onVoid: (item: CareRecord) => void;
}> = ({ items, canWrite, onHistory, onCorrect, onVoid }) => {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ol className="relative">
      {items.map((item, idx) => {
        const meta = eventMeta(item.event_type);
        const summary = eventSummary(item.event_type, item.payload, item.duration_text);
        const isVoid = item.status === 'VOID' || item.action === 'VOID';
        const corrected = !isVoid && item.revision_no > 1;
        const expanded = open === item.event_id;
        const note = item.event_type !== 'NOTE' ? String(item.payload?.note || '').trim() : '';
        const last = idx === items.length - 1;
        const detailsId = `ev-${item.event_id}`;
        return (
          <li key={item.event_id} className="relative grid grid-cols-[48px_40px_1fr] gap-x-3">
            {!last && <span aria-hidden className="absolute left-[79px] top-12 bottom-0 w-0.5 rounded-full bg-surface-container-high" />}
            <time className="pt-2.5 text-[15px] leading-5 text-on-surface tabular-nums text-right">
              {displayTime(item.occurred_at)}
            </time>
            <IconBadge icon={meta.icon} tone={isVoid ? 'neutral' : meta.tone} className="relative mt-0.5" />
            <div className={cx('min-w-0', expanded ? 'pb-1' : last ? 'pb-1' : 'pb-4')}>
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={detailsId}
                onClick={() => setOpen(expanded ? null : item.event_id)}
                className="w-full min-h-[44px] -mx-2 px-2 py-1 rounded-2xl text-left flex items-start gap-2 hover:bg-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                <span className="flex-1 min-w-0">
                  <span className="flex items-center gap-1.5 flex-wrap">
                    {summary
                      ? <span className="text-[13px] leading-5 text-on-surface-variant">{meta.label}</span>
                      : <span className={cx('text-[15px] leading-6', isVoid ? 'text-outline line-through' : 'text-on-surface')}>{meta.label}</span>}
                    {isVoid && <Chip tone="error">已作廢</Chip>}
                    {corrected && <Chip tone="secondary">已更正</Chip>}
                  </span>
                  {summary && (
                    <span className={cx('block text-[15px] leading-6 truncate', isVoid ? 'text-outline line-through' : 'text-on-surface')}>{summary}</span>
                  )}
                  {note && !expanded && <span className="block text-[13px] text-on-surface-variant truncate">{note}</span>}
                </span>
                <Icon name={expanded ? 'expand_less' : 'expand_more'} className="mt-2.5 text-outline" />
              </button>
            </div>
            {expanded && (
              <div id={detailsId} className={cx('col-span-3 relative rounded-2xl bg-surface-container-low p-3 flex flex-col gap-2 text-[14px]', last ? 'mb-1' : 'mb-4')}>
                {summary && summary.length > 18 && <p className="text-on-surface leading-relaxed">{summary}</p>}
                {note && <p className="text-on-surface leading-relaxed"><span className="text-on-surface-variant">備註：</span>{note}</p>}
                {isVoid && item.reason && <p className="text-on-surface-variant">作廢原因：{item.reason}</p>}
                {corrected && item.reason && <p className="text-on-surface-variant">更正原因：{item.reason}</p>}
                <p className="text-[13px] text-on-surface-variant">
                  {[item.provenance_text || SOURCE[item.source_type || ''], item.revision_no > 1 ? `第 ${item.revision_no} 版` : ''].filter(Boolean).join(' · ') || '已確認的紀錄'}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {onHistory && <Button variant="outline" size="sm" icon="history" onClick={() => onHistory(item)}>修改紀錄</Button>}
                  {canWrite && !isVoid && (
                    <>
                      <Button variant="outline" size="sm" icon="edit" onClick={() => onCorrect(item)}>更正</Button>
                      <Button variant="ghost" size="sm" icon="block" className="text-error hover:bg-error-container/60" onClick={() => onVoid(item)}>作廢</Button>
                    </>
                  )}
                </div>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
};
