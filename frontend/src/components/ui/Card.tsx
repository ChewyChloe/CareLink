import React from 'react';
import { cx } from '../../lib/cx';

export type CardTone = 'well' | 'raised' | 'sun' | 'ok' | 'peach';
const tones: Record<CardTone, string> = {
  well: 'bg-well',
  raised: 'bg-paper-raised',
  sun: 'bg-sun-soft',
  ok: 'bg-ok-soft',
  peach: 'bg-accent-soft',
};

/** A soft rounded sticker card. No border, no shadow: the tint separates it from the page. */
export const Card: React.FC<React.HTMLAttributes<HTMLDivElement> & { padded?: boolean; tone?: CardTone; as?: 'div' | 'section' | 'article' }> = ({ padded = true, tone = 'well', as: Tag = 'div', className, ...rest }) => (
  <Tag {...rest} className={cx(tones[tone], 'rounded-card', padded && 'p-4', className)} />
);

/** Section heading row: title, optional count or note, and a trailing action. */
export const SectionTitle: React.FC<{ title: React.ReactNode; subtitle?: React.ReactNode; action?: React.ReactNode; className?: string; id?: string }> = ({ title, subtitle, action, className, id }) => (
  <div className={cx('flex items-center justify-between gap-3', className)}>
    <div className="min-w-0 flex items-baseline gap-3">
      <h2 id={id} className="text-[21px] leading-7 text-ink font-heavy">{title}</h2>
      {subtitle && <p className="text-[14px] text-ink-2">{subtitle}</p>}
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);
