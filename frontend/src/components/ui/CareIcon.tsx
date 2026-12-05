import React from 'react';
import { cx } from '../../lib/cx';

const files = import.meta.glob('../../assets/icons/*.webp', { eager: true, import: 'default' }) as Record<string, string>;
const ICONS: Record<string, string> = Object.fromEntries(
  Object.entries(files).map(([path, url]) => [path.replace(/^.*\/([^/]+)\.webp$/, '$1'), url]),
);

export type CareIconName =
  | 'mascot' | 'milk' | 'sleep' | 'diaper' | 'baby-food' | 'temperature' | 'pickup' | 'medicine'
  | 'activity' | 'growth' | 'billing' | 'handoff' | 'home' | 'journal' | 'nav-handoff' | 'nav-billing'
  | 'add' | 'calendar' | 'profile' | 'microphone' | 'message' | 'download' | 'back' | 'confirm';

/** Hand-drawn sticker icon from the owner's set. Decorative unless a label is given. */
export const CareIcon: React.FC<{ name: CareIconName; size?: number; className?: string; label?: string }> = ({ name, size = 40, className, label }) => (
  <img
    src={ICONS[name]}
    width={size}
    height={size}
    alt={label || ''}
    aria-hidden={label ? undefined : true}
    draggable={false}
    className={cx('shrink-0 select-none object-contain', className)}
    style={{ width: size, height: size }}
  />
);
