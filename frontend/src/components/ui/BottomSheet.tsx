import React, { useEffect, useRef } from 'react';
import { cx } from '../../lib/cx';
import { IconButton } from './Button';

/** Mobile bottom sheet / desktop dialog. Escape and backdrop close it; focus moves inside. */
export const BottomSheet: React.FC<{
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  icon?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}> = ({ open, onClose, title, icon, footer, children }) => {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => panel.current?.focus());
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; prev?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-inverse-surface/40 backdrop-blur-[2px] animate-[fadeIn_150ms_ease-out]" onClick={onClose} aria-hidden />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className={cx(
          'relative w-full sm:max-w-lg max-h-[92vh] flex flex-col bg-surface-container-lowest outline-none',
          'rounded-t-[28px] sm:rounded-[28px] shadow-raised animate-[sheetUp_220ms_cubic-bezier(0.2,0.8,0.2,1)]',
        )}
      >
        <div className="sm:hidden mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-outline-variant" aria-hidden />
        <div className="flex items-center gap-3 px-5 pt-3 pb-2">
          {icon}
          <h2 className="flex-1 text-[19px] text-on-surface">{title}</h2>
          <IconButton icon="close" label="關閉" tone="soft" onClick={onClose} />
        </div>
        <div className="flex-1 overflow-y-auto px-5 pb-4">{children}</div>
        {footer && <div className="px-5 pt-3 pb-[calc(16px+env(safe-area-inset-bottom))] border-t border-surface-container-high">{footer}</div>}
      </div>
    </div>
  );
};
