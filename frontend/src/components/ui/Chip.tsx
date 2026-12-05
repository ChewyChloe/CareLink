import React from 'react';
import { cx } from '../../lib/cx';
import { Icon } from './Icon';
import { Tone } from './tone';

const fills: Record<Tone, string> = {
  primary: 'bg-sun-mid text-ink',
  secondary: 'bg-well-2 text-ink-2',
  tertiary: 'bg-well-2 text-ink-2',
  success: 'bg-ok-chip text-ok',
  error: 'bg-accent-soft text-accent',
  neutral: 'bg-well-2 text-ink-2',
};

/** Small filled pill: 待確認 in yellow, 已付現 / 已讀 in green, alerts in peach. */
export const Chip: React.FC<{ tone?: Tone; icon?: string; className?: string; children: React.ReactNode }> = ({ tone = 'neutral', icon, className, children }) => (
  <span className={cx('inline-flex items-center gap-1 h-7 px-3 rounded-full text-[13px] leading-none whitespace-nowrap', fills[tone], className)}>
    {icon && <Icon name={icon} size={15} />}
    {children}
  </span>
);

/** An icon at text size. */
export const IconBadge: React.FC<{ icon: string; tone?: Tone; size?: 'sm' | 'md' | 'lg'; className?: string }> = ({ icon, tone = 'neutral', size = 'md', className }) => (
  <Icon name={icon} size={size === 'sm' ? 18 : size === 'lg' ? 24 : 20} className={cx('shrink-0', tone === 'error' ? 'text-accent' : 'text-ink-2', className)} />
);
