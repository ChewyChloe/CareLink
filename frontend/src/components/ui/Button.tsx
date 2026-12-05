import React from 'react';
import { cx } from '../../lib/cx';
import { Icon } from './Icon';

type Variant = 'primary' | 'tonal' | 'outline' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

const variants: Record<Variant, string> = {
  primary: 'bg-primary text-on-primary shadow-card hover:bg-on-primary-fixed-variant active:scale-[0.98]',
  tonal: 'bg-primary-fixed text-on-primary-fixed-variant hover:bg-primary-fixed/70 active:scale-[0.98]',
  outline: 'border border-outline-variant text-on-surface bg-surface-container-lowest hover:bg-surface-container-low',
  ghost: 'text-primary hover:bg-primary-fixed/40',
  danger: 'bg-error text-on-error hover:bg-on-error-container',
};
const sizes: Record<Size, string> = {
  sm: 'h-9 px-3.5 text-sm gap-1.5',
  md: 'h-11 px-5 text-[15px] gap-2',
  lg: 'h-13 min-h-[52px] px-6 text-base gap-2',
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: string;
  loading?: boolean;
  block?: boolean;
}

export const Button: React.FC<ButtonProps> = ({ variant = 'primary', size = 'md', icon, loading, block, className, children, disabled, ...rest }) => (
  <button
    type="button"
    {...rest}
    disabled={disabled || loading}
    aria-busy={loading || undefined}
    className={cx(
      'inline-flex items-center justify-center rounded-full font-medium transition-all duration-150 select-none',
      'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
      'disabled:opacity-50 disabled:pointer-events-none',
      variants[variant], sizes[size], block && 'w-full', className,
    )}
  >
    {loading ? <span className="w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden /> : icon && <Icon name={icon} size={size === 'sm' ? 18 : 20} />}
    {children}
  </button>
);

/** Round icon-only button with a required accessible label. */
export const IconButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { icon: string; label: string; tone?: 'plain' | 'soft' }> = ({ icon, label, tone = 'plain', className, ...rest }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    {...rest}
    className={cx(
      'w-10 h-10 rounded-full inline-flex items-center justify-center transition-colors text-on-surface',
      'focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
      tone === 'soft' ? 'bg-surface-container-low hover:bg-surface-container-high' : 'hover:bg-surface-container-high',
      className,
    )}
  >
    <Icon name={icon} size={22} />
  </button>
);
