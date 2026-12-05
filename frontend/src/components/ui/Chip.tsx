import React from 'react';
import { cx } from '../../lib/cx';
import { Icon } from './Icon';
import { Tone, toneText } from './tone';

/** Small status label: tinted text in a hairline outline, no fill. */
export const Chip: React.FC<{ tone?: Tone; icon?: string; className?: string; children: React.ReactNode }> = ({ tone = 'neutral', icon, className, children }) => (
  <span className={cx('inline-flex items-center gap-1 h-6 px-2 rounded-md border border-current/30 text-[12px] leading-none whitespace-nowrap', toneText[tone], className)}
    style={{ borderColor: 'color-mix(in srgb, currentColor 35%, transparent)' }}>
    {icon && <Icon name={icon} size={14} />}
    {children}
  </span>
);

/** An icon at text size, in ink. No tinted tile behind it. */
export const IconBadge: React.FC<{ icon: string; tone?: Tone; size?: 'sm' | 'md' | 'lg'; className?: string }> = ({ icon, tone = 'neutral', size = 'md', className }) => (
  <Icon name={icon} size={size === 'sm' ? 18 : size === 'lg' ? 24 : 20} className={cx('shrink-0', tone === 'error' || tone === 'primary' ? 'text-accent' : 'text-ink-2', className)} />
);
