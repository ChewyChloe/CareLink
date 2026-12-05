import React from 'react';
import { cx } from '../../lib/cx';

const palette = ['bg-primary-fixed text-on-primary-fixed-variant', 'bg-secondary-fixed text-on-secondary-container', 'bg-tertiary-fixed text-on-tertiary-fixed-variant', 'bg-success-container text-on-success-container'];

/** Child avatar: photo if available, otherwise the first character on a stable pastel. */
export const ChildAvatar: React.FC<{ name: string; src?: string | null; size?: number; className?: string; ring?: boolean }> = ({ name, src, size = 48, className, ring }) => {
  const idx = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % palette.length;
  return (
    <span className={cx('inline-flex items-center justify-center rounded-full overflow-hidden shrink-0', !src && palette[idx], ring && 'ring-4 ring-surface-container-lowest shadow-card', className)} style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {src ? <img src={src} alt="" className="w-full h-full object-cover" /> : [...name][0] || '寶'}
    </span>
  );
};
