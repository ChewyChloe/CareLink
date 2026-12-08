import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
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
  // Callers often pass a new onClose on every render (every keystroke): keep the latest one here
  // so focus is moved into the sheet only when it opens, never away from the field being typed in.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => panel.current?.focus());
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; prev?.focus?.(); };
  }, [open]);
  if (!open) return null;
  // Rendered on <body>: a parent with backdrop-blur (the page header) would otherwise trap a fixed sheet inside it.
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-ink/35 backdrop-blur-[2px] animate-[fadeIn_150ms_ease-out]" onClick={onClose} aria-hidden />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className={cx(
          'relative w-full sm:max-w-lg max-h-[92vh] flex flex-col bg-paper outline-none',
          'rounded-t-[28px] sm:rounded-[28px] [box-shadow:var(--shadow-sheet)] animate-[sheetUp_220ms_var(--ease-out)]',
        )}
      >
        <div className="sm:hidden mx-auto mt-2.5 h-1 w-9 rounded-full bg-rule" aria-hidden />
        <div className="flex items-center gap-3 px-5 pt-3 pb-2">
          {icon}
          <h2 className="flex-1 text-[21px] text-ink font-heavy">{title}</h2>
          <IconButton icon="close" tone="soft" label="關閉" onClick={onClose} />
        </div>
        <div className="flex-1 overflow-y-auto px-5 pb-4">{children}</div>
        {footer && <div className="px-5 pt-3 pb-[calc(16px+env(safe-area-inset-bottom))] border-t border-rule">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
};
