import React from 'react';
import { cx } from '../../lib/cx';
import { Icon } from './Icon';
import { Tone, toneText } from './tone';

export const StatTile: React.FC<{ icon: string; label: string; value: React.ReactNode; unit?: string; tone?: Tone; className?: string }> = ({ icon, label, value, unit, tone = 'primary', className }) => (
  <div className={cx('rounded-2xl bg-surface-container-low p-3 flex flex-col gap-1 min-w-0', className)}>
    <span className={cx('flex items-center gap-1 text-[12px] text-on-surface-variant')}><Icon name={icon} size={16} className={toneText[tone]} />{label}</span>
    <span className="text-[20px] leading-7 text-on-surface truncate">{value}{unit && <span className="text-[13px] text-on-surface-variant ml-0.5">{unit}</span>}</span>
  </div>
);
