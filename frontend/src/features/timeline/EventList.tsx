import React, { useState } from 'react';
import { Button } from '../../components/ui';
import { displayTime } from '../../lib/care-display';
import { cx } from '../../lib/cx';
import { eventMeta, eventSummary } from './describe';
import type { CareRecord } from './types';

const SOURCE: Record<string, string> = { LINE_AI: '由 LINE 訊息整理', MANUAL: '手動記錄', SYSTEM: '系統建立' };

/**
 * The day's confirmed events as a ruled log: time, what, details.
 * Tap a line to see the note, where it came from, and to correct or void it.
 */
export const EventList: React.FC<{
  items: CareRecord[];
  canWrite: boolean;
  onHistory?: (item: CareRecord) => void;
  onCorrect: (item: CareRecord) => void;
  onVoid: (item: CareRecord) => void;
}> = ({ items, canWrite, onHistory, onCorrect, onVoid }) => {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ol className="divide-y divide-rule border-y border-rule">
      {items.map((item) => {
        const meta = eventMeta(item.event_type);
        const summary = eventSummary(item.event_type, item.payload, item.duration_text);
        const isVoid = item.status === 'VOID' || item.action === 'VOID';
        const corrected = !isVoid && item.revision_no > 1;
        const expanded = open === item.event_id;
        const note = item.event_type !== 'NOTE' ? String(item.payload?.note || '').trim() : '';
        const detailsId = `ev-${item.event_id}`;
        const flag = isVoid ? '已作廢' : corrected ? '已更正' : '';
        return (
          <li key={item.event_id}>
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={detailsId}
              onClick={() => setOpen(expanded ? null : item.event_id)}
              className={cx(
                'w-full min-h-[52px] py-3 text-left grid grid-cols-[3.25rem_4.5rem_1fr] items-baseline gap-x-2',
                'hover:bg-well/60 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
                expanded && 'bg-well/60',
              )}
            >
              <time className="pl-1 text-[15px] text-ink-2">{displayTime(item.occurred_at)}</time>
              <span className={cx('text-[15px]', item.event_type === 'TEMPERATURE' || item.event_type === 'MEDICATION' ? 'text-accent' : 'text-ink-2')}>{meta.label}</span>
              <span className="min-w-0 pr-1">
                <span className={cx('text-[16px] leading-6', isVoid ? 'text-ink-3 line-through' : 'text-ink')}>{summary || meta.label}</span>
                {flag && <span className="ml-2 text-[13px] text-ink-3">{flag}</span>}
                {note && !expanded && <span className="block text-[14px] text-ink-2 truncate">{note}</span>}
              </span>
            </button>
            {expanded && (
              <div id={detailsId} className="bg-well/60 pb-3 pl-[7.75rem] pr-1 -mt-1 flex flex-col gap-2 text-[14px]">
                {note && <p className="text-ink leading-relaxed">備註：{note}</p>}
                {isVoid && item.reason && <p className="text-ink-2">作廢原因：{item.reason}</p>}
                {corrected && item.reason && <p className="text-ink-2">更正原因：{item.reason}</p>}
                <p className="text-[13px] text-ink-3">
                  {[item.provenance_text || SOURCE[item.source_type || ''], item.revision_no > 1 ? `第 ${item.revision_no} 版` : ''].filter(Boolean).join('，') || '已確認的紀錄'}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {onHistory && <Button variant="outline" size="sm" onClick={() => onHistory(item)}>修改紀錄</Button>}
                  {canWrite && !isVoid && (
                    <>
                      <Button variant="outline" size="sm" onClick={() => onCorrect(item)}>更正</Button>
                      <Button variant="danger" size="sm" onClick={() => onVoid(item)}>作廢</Button>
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
