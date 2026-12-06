import React, { useState } from 'react';
import { Button, Icon } from '../../components/ui';
import { EventPhotos } from '../photos/EventPhotos';
import { displayTime } from '../../lib/care-display';
import { DOT_CLASS, eventSticker } from '../../lib/care-sticker';
import { cx } from '../../lib/cx';
import { eventMeta, eventSummary } from './describe';
import type { CareRecord } from './types';

const SOURCE: Record<string, string> = { LINE_AI: '由 LINE 訊息整理', MANUAL: '手動記錄', SYSTEM: '系統建立' };

/**
 * The day's confirmed events as a dotted timeline: colour dot, time, what, details.
 * Tap a line to see the note, where it came from, and to correct or void it.
 */
export const EventList: React.FC<{
  items: CareRecord[];
  canWrite: boolean;
  onHistory?: (item: CareRecord) => void;
  onCorrect: (item: CareRecord) => void;
  onVoid: (item: CareRecord) => void;
  /** Adding photos needs the live record, so not in the preview. */
  canPhoto?: boolean;
  onPhotosChanged?: () => void;
}> = ({ items, canWrite, onHistory, onCorrect, onVoid, canPhoto = false, onPhotosChanged }) => {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ol className="flex flex-col">
      {items.map((item, i) => {
        const meta = eventMeta(item.event_type);
        const dot = DOT_CLASS[eventSticker(item.event_type).dot];
        const summary = eventSummary(item.event_type, item.payload, item.duration_text);
        const isVoid = item.status === 'VOID' || item.action === 'VOID';
        const corrected = !isVoid && item.revision_no > 1;
        const expanded = open === item.event_id;
        const note = item.event_type !== 'NOTE' ? String(item.payload?.note || '').trim() : '';
        const detailsId = `ev-${item.event_id}`;
        const flag = isVoid ? '已作廢' : corrected ? '已更正' : '';
        const last = i === items.length - 1;
        return (
          <li key={item.event_id} className="relative pl-8">
            {/* the thread joining the dots */}
            {!last && <span className="absolute left-[9px] top-[34px] bottom-[-10px] w-[3px] rounded-full bg-rule" aria-hidden />}
            <span className={cx('absolute left-[2px] top-[19px] w-[17px] h-[17px] rounded-full', dot, isVoid && 'opacity-40')} aria-hidden />
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={detailsId}
              onClick={() => setOpen(expanded ? null : item.event_id)}
              className={cx(
                'w-full min-h-[56px] py-3 text-left grid grid-cols-[3.4rem_auto_1fr] items-center gap-x-3 border-b border-rule',
                'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink rounded-sm',
                expanded && 'bg-well/70 border-transparent',
              )}
            >
              <time className="text-[17px] text-ink font-heavy">{displayTime(item.occurred_at)}</time>
              <span className={cx('text-[17px] pl-3 border-l-2 border-rule font-heavy', isVoid ? 'text-ink-3' : 'text-ink')}>{meta.label}</span>
              <span className="min-w-0">
                <span className={cx('text-[16px] leading-6', isVoid ? 'text-ink-3 line-through' : 'text-ink-2')}>{summary}</span>
                {flag && <span className="ml-2 text-[13px] text-ink-3">{flag}</span>}
                {(item.photos?.length ?? 0) > 0 && (
                  <span className="ml-2 inline-flex items-center gap-0.5 text-[13px] text-ink-2 align-middle"><Icon name="photo_camera" size={16} /><span aria-hidden>{item.photos!.length}</span><span className="sr-only">，{item.photos!.length} 張照片</span></span>
                )}
                {note && !expanded && <span className="block text-[14px] text-ink-3 truncate">{note}</span>}
              </span>
            </button>
            {expanded && (
              <div id={detailsId} className="bg-well/70 rounded-b-2xl -mt-1 pb-3 pt-1 px-3 flex flex-col gap-2 text-[14px] border-b border-rule">
                {note && <p className="text-ink leading-relaxed">備註：{note}</p>}
                {isVoid && item.reason && <p className="text-ink-2">作廢原因：{item.reason}</p>}
                <EventPhotos eventId={item.event_id} ids={item.photos || []} canAdd={canPhoto && !isVoid} onChanged={() => onPhotosChanged?.()} />
                {corrected && item.reason && <p className="text-ink-2">更正原因：{item.reason}</p>}
                <p className="text-[13px] text-ink-3">
                  {[item.provenance_text || SOURCE[item.source_type || ''], item.revision_no > 1 ? `第 ${item.revision_no} 版` : ''].filter(Boolean).join('，') || '已確認的紀錄'}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {onHistory && <Button variant="tonal" size="sm" onClick={() => onHistory(item)}>修改紀錄</Button>}
                  {canWrite && !isVoid && (
                    <>
                      <Button variant="tonal" size="sm" onClick={() => onCorrect(item)}>更正</Button>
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
