import React from 'react';
import { cx } from '../../lib/cx';
import { Icon } from './Icon';
import { Tone, toneSoft } from './tone';

export const Chip: React.FC<{ tone?: Tone; icon?: string; className?: string; children: React.ReactNode }> = ({ tone = 'neutral', icon, className, children }) => (
  <span className={cx('inline-flex items-center gap-1 h-6 px-2.5 rounded-full text-[12px] leading-none whitespace-nowrap', toneSoft[tone], className)}>
    {icon && <Icon name={icon} size={14} />}
    {children}
  </span>
);

/** Rounded square holding an icon, tinted by tone. */
export const IconBadge: React.FC<{ icon: string; tone?: Tone; size?: 'sm' | 'md' | 'lg'; className?: string }> = ({ icon, tone = 'primary', size = 'md', className }) => {
  const box = size === 'sm' ? 'w-8 h-8 rounded-xl' : size === 'lg' ? 'w-12 h-12 rounded-2xl' : 'w-10 h-10 rounded-2xl';
  return (
    <span className={cx('inline-flex items-center justify-center shrink-0', box, toneSoft[tone], className)}>
      <Icon name={icon} size={size === 'sm' ? 18 : size === 'lg' ? 26 : 22} />
    </span>
  );
};
