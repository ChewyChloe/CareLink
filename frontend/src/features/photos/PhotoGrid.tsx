import React, { useRef, useState } from 'react';
import { Button, Icon } from '../../components/ui';
import { cx } from '../../lib/cx';
import { photoUrl } from './photos';

/**
 * Square thumbnails; tap one to see it large. With onAdd, the last tile opens the camera or album
 * (one or more photos); with onRemove, the large view can delete.
 */
export const PhotoGrid: React.FC<{
  ids: string[];
  label: string;
  onAdd?: (files: File[]) => void;
  onRemove?: (id: string) => void;
  busy?: boolean;
  max?: number;
  size?: 'sm' | 'md';
}> = ({ ids, label, onAdd, onRemove, busy, max = 12, size = 'md' }) => {
  const input = useRef<HTMLInputElement>(null);
  const [view, setView] = useState<number | null>(null);
  const tile = size === 'sm' ? 'w-[72px] h-[72px] rounded-[14px]' : 'w-full aspect-square rounded-[18px]';
  const shown = view !== null ? ids[view] : null;
  return (
    <>
      <ul aria-label={label} className={cx(size === 'sm' ? 'flex flex-wrap gap-2' : 'grid grid-cols-3 gap-2.5')}>
        {ids.map((id, i) => (
          <li key={id}>
            <button type="button" onClick={() => setView(i)} aria-label={`${label}第 ${i + 1} 張，放大看`}
              className={cx(tile, 'block overflow-hidden bg-well border border-rule focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink')}>
              <img src={photoUrl(id)} alt="" loading="lazy" className="w-full h-full object-cover" />
            </button>
          </li>
        ))}
        {onAdd && ids.length < max && (
          <li>
            <button type="button" disabled={busy} onClick={() => input.current?.click()}
              className={cx(tile, 'flex flex-col items-center justify-center gap-1 bg-paper border-2 border-dashed border-rule text-ink-2 text-[14px] disabled:opacity-50')}>
              <Icon name={busy ? 'hourglass_top' : 'add_a_photo'} size={size === 'sm' ? 24 : 30} />
              {busy ? '上傳中' : '加照片'}
            </button>
            <input ref={input} type="file" accept="image/*" multiple hidden aria-label={`加${label}`}
              onChange={(e) => { const files = Array.from(e.target.files || []).slice(0, max - ids.length); e.target.value = ''; if (files.length) onAdd(files); }} />
          </li>
        )}
      </ul>
      {shown && (
        <div role="dialog" aria-modal="true" aria-label={`${label}第 ${view! + 1} 張`} className="fixed inset-0 z-[70] bg-ink/90 flex flex-col">
          <div className="flex items-center justify-between px-4 pt-[max(env(safe-area-inset-top),12px)] pb-2 text-paper">
            <span className="text-[16px]">{view! + 1} / {ids.length}</span>
            <button type="button" aria-label="關閉" onClick={() => setView(null)} className="w-11 h-11 rounded-full bg-paper/15 inline-flex items-center justify-center"><Icon name="close" size={26} /></button>
          </div>
          <div className="flex-1 min-h-0 flex items-center justify-center px-2" onClick={() => setView(null)}>
            <img src={photoUrl(shown)} alt={`${label}第 ${view! + 1} 張`} className="max-w-full max-h-full object-contain rounded-lg" onClick={(e) => e.stopPropagation()} />
          </div>
          <div className="flex items-center justify-between gap-2 px-4 pb-[max(env(safe-area-inset-bottom),16px)] pt-3">
            <button type="button" aria-label="上一張" disabled={view === 0} onClick={() => setView(view! - 1)} className="w-12 h-12 rounded-full bg-paper/15 text-paper text-[24px] disabled:opacity-30">‹</button>
            {onRemove && <Button variant="danger" size="sm" onClick={() => { const id = shown; setView(null); onRemove(id); }}>刪除這張</Button>}
            <button type="button" aria-label="下一張" disabled={view === ids.length - 1} onClick={() => setView(view! + 1)} className="w-12 h-12 rounded-full bg-paper/15 text-paper text-[24px] disabled:opacity-30">›</button>
          </div>
        </div>
      )}
    </>
  );
};
