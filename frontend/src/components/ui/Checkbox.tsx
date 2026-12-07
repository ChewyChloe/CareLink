import React from 'react';
import { cx } from '../../lib/cx';

/** A ticked box with its label; the whole row is the target. The tick is red, as on 當天收了現金. */
export const Checkbox: React.FC<{ checked: boolean; onChange: (next: boolean) => void; disabled?: boolean; children: React.ReactNode; className?: string }> = ({ checked, onChange, disabled, children, className }) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={checked}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={cx('min-h-[44px] w-full inline-flex items-start gap-3 text-left text-[16px] leading-7 text-ink disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink rounded-control', className)}
  >
    <span aria-hidden className={cx('mt-0.5 w-6 h-6 shrink-0 rounded-[7px] border-2 inline-flex items-center justify-center', checked ? 'border-accent' : 'border-rule bg-paper')}>
      {checked && <svg viewBox="0 0 24 24" className="w-5 h-5 text-accent" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
    </span>
    <span className="flex-1">{children}</span>
  </button>
);
