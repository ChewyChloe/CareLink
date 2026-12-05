import React from 'react';
import { cx } from '../../lib/cx';
import { Icon } from './Icon';

type Variant = 'primary' | 'tonal' | 'outline' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

const variants: Record<Variant, string> = {
  primary: 'bg-accent text-accent-ink hover:bg-on-primary-fixed-variant',
  tonal: 'border border-rule bg-paper-raised text-ink hover:bg-well',
  outline: 'border border-rule bg-paper-raised text-ink hover:bg-well',
  ghost: 'text-accent hover:bg-well',
  danger: 'border border-accent/40 text-accent bg-paper-raised hover:bg-accent-soft',
};
const sizes: Record<Size, string> = {
  sm: 'h-9 px-3 text-[14px] gap-1.5',
  md: 'h-11 px-4 text-[15px] gap-2',
  lg: 'min-h-[48px] px-5 text-[16px] gap-2',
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
      'inline-flex items-center justify-center rounded-control whitespace-nowrap transition-colors duration-150 select-none',
      'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
      'disabled:opacity-50 disabled:cursor-not-allowed',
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
      'w-11 h-11 rounded-control inline-flex items-center justify-center transition-colors text-ink',
      'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
      tone === 'soft' ? 'border border-rule hover:bg-well' : 'hover:bg-well',
      className,
    )}
  >
    <Icon name={icon} size={22} />
  </button>
);
