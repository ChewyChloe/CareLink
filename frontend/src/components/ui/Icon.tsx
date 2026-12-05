import React from 'react';
import { cx } from '../../lib/cx';

/** Material Symbols Outlined icon. Decorative unless a label is given. */
export const Icon: React.FC<{ name: string; size?: number; filled?: boolean; className?: string; label?: string }> = ({ name, size = 20, filled, className, label }) => (
  <span
    className={cx('material-symbols-outlined shrink-0 select-none', className)}
    style={{ fontSize: size, fontVariationSettings: filled ? "'FILL' 1" : undefined }}
    aria-hidden={label ? undefined : true}
    aria-label={label}
    role={label ? 'img' : undefined}
  >
    {name}
  </span>
);
