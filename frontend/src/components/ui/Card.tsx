import React from 'react';
import { cx } from '../../lib/cx';

export const Card: React.FC<React.HTMLAttributes<HTMLDivElement> & { padded?: boolean; as?: 'div' | 'section' | 'article' }> = ({ padded = true, as: Tag = 'div', className, ...rest }) => (
  <Tag {...rest} className={cx('bg-surface-container-lowest rounded-card shadow-card border border-surface-container-high/70', padded && 'p-4', className)} />
);

/** Card heading row: title, optional subtitle and a trailing action. */
export const SectionTitle: React.FC<{ title: React.ReactNode; subtitle?: React.ReactNode; action?: React.ReactNode; className?: string }> = ({ title, subtitle, action, className }) => (
  <div className={cx('flex items-end justify-between gap-3', className)}>
    <div className="min-w-0">
      <h2 className="text-[17px] leading-6 text-on-surface">{title}</h2>
      {subtitle && <p className="text-[13px] text-on-surface-variant mt-0.5">{subtitle}</p>}
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);
