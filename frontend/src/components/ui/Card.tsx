import React from 'react';
import { cx } from '../../lib/cx';

/** A group on the page: a raised sheet of paper with a hairline edge. Never nest them. */
export const Card: React.FC<React.HTMLAttributes<HTMLDivElement> & { padded?: boolean; as?: 'div' | 'section' | 'article' }> = ({ padded = true, as: Tag = 'div', className, ...rest }) => (
  <Tag {...rest} className={cx('bg-paper-raised rounded-card border border-rule', padded && 'p-4', className)} />
);

/** Section heading row: title, optional one-line note and a trailing action. */
export const SectionTitle: React.FC<{ title: React.ReactNode; subtitle?: React.ReactNode; action?: React.ReactNode; className?: string }> = ({ title, subtitle, action, className }) => (
  <div className={cx('flex items-end justify-between gap-3', className)}>
    <div className="min-w-0">
      <h2 className="text-[17px] leading-6 text-ink">{title}</h2>
      {subtitle && <p className="text-[13px] text-ink-2 mt-0.5">{subtitle}</p>}
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);
