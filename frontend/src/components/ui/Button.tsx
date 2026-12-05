import React from 'react';
import { cx } from '../../lib/cx';
import { Icon } from './Icon';

type Variant = 'primary' | 'tonal' | 'outline' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

const variants: Record<Variant, string> = {
  primary: 'bg-sun text-ink font-heavy hover:brightness-[0.97] active:brightness-95',
  tonal: 'bg-well-2 text-ink hover:brightness-[0.98]',
  outline: 'border-2 border-ink/50 bg-transparent text-ink hover:bg-well',
  ghost: 'text-accent hover:bg-well',
  danger: 'border-2 border-accent/50 text-accent bg-transparent hover:bg-accent-soft',
};
const sizes: Record<Size, string> = {
  sm: 'h-10 px-4 text-[15px] gap-1.5',
  md: 'h-12 px-5 text-[16px] gap-2',
  lg: 'min-h-[56px] px-6 text-[19px] gap-2',
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: string;
  /** A sticker icon shown before the text, instead of `icon`. */
  sticker?: React.ReactNode;
  loading?: boolean;
  block?: boolean;
}

export const Button: React.FC<ButtonProps> = ({ variant = 'primary', size = 'md', icon, sticker, loading, block, className, children, disabled, ...rest }) => (
  <button
    type="button"
    {...rest}
    disabled={disabled || loading}
    aria-busy={loading || undefined}
    className={cx(
      'inline-flex items-center justify-center rounded-full whitespace-nowrap transition-[filter,background-color] duration-150 select-none',
      'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
      'disabled:opacity-50 disabled:cursor-not-allowed',
      variants[variant], sizes[size], block && 'w-full', className,
    )}
  >
    {loading ? <span className="w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden /> : sticker || (icon && <Icon name={icon} size={size === 'sm' ? 18 : 20} />)}
    {children}
  </button>
);

/** Round icon-only button with a required accessible label. `soft` sits on a beige disc. */
export const IconButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { icon?: string; sticker?: React.ReactNode; label: string; tone?: 'plain' | 'soft' }> = ({ icon, sticker, label, tone = 'plain', className, children, ...rest }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    {...rest}
    className={cx(
      'w-11 h-11 rounded-full inline-flex items-center justify-center transition-colors text-ink',
      'focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink',
      tone === 'soft' ? 'bg-well-2 hover:brightness-[0.97]' : 'hover:bg-well',
      className,
    )}
  >
    {sticker || (icon && <Icon name={icon} size={22} />)}
    {children}
  </button>
);
