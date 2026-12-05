import React from 'react';
import { cx } from '../../lib/cx';
import { Tone } from './tone';

/**
 * A figure set straight on the page: number, unit, then what it counts.
 * Put several in a <Figures> row; they are separated by hairlines, not boxes.
 */
export const StatTile: React.FC<{ icon?: string; label: string; value: React.ReactNode; unit?: string; tone?: Tone; className?: string }> = ({ label, value, unit, tone, className }) => (
  <div className={cx('min-w-0 py-1', className)}>
    <p className={cx('text-[26px] leading-8 truncate font-heavy', tone === 'error' ? 'text-accent' : 'text-ink')}>
      {value}{unit && <span className="text-[14px] text-ink-2 ml-1">{unit}</span>}
    </p>
    <p className="text-[13px] text-ink-2 truncate">{label}</p>
  </div>
);

export const Figures: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <div className={cx('grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-3', className)}>{children}</div>
);
