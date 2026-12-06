import React from 'react';
import { cx } from '../../lib/cx';
import { CareIcon, CareIconName } from './CareIcon';

export type StatTone = 'sun' | 'ok' | 'sky' | 'peach' | 'raised';
const tones: Record<StatTone, string> = {
  sun: 'bg-sun-soft',
  ok: 'bg-ok-soft',
  sky: 'bg-sky-soft',
  peach: 'bg-accent-soft',
  raised: 'bg-paper-raised border border-rule',
};

/** A tinted sticker card: icon | big figure with its unit, and what it counts underneath. */
export const StatCard: React.FC<{ icon: CareIconName; value: React.ReactNode; unit?: string; label: React.ReactNode; tone?: StatTone; className?: string }> = ({ icon, value, unit, label, tone = 'raised', className }) => (
  <div className={cx('flex items-center gap-2.5 rounded-[20px] px-3 py-3.5 min-w-0', tones[tone], className)}>
    <CareIcon name={icon} size={50} />
    <span className="w-px self-stretch my-1.5 bg-ink/15" aria-hidden />
    <span className="min-w-0">
      <span className="block text-[23px] leading-8 text-ink font-heavy whitespace-nowrap">{value}{unit && <span className="text-[19px]">{unit}</span>}</span>
      <span className="block text-[14px] leading-5 text-ink-2">{label}</span>
    </span>
  </div>
);

export const StatGrid: React.FC<{ children: React.ReactNode; className?: string; label?: string }> = ({ children, className, label }) => (
  <section aria-label={label} className={cx('grid grid-cols-2 gap-2.5', className)}>{children}</section>
);
