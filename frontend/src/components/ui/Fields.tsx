import React, { useId } from 'react';
import { cx } from '../../lib/cx';
import { Icon } from './Icon';

const inputBase =
  'w-full rounded-2xl bg-paper-raised border border-rule px-3.5 h-12 text-ink placeholder:text-ink-3 ' +
  'focus:outline focus:outline-2 focus:outline-offset-0 focus:outline-ink/40 focus:border-transparent';

export const Field: React.FC<{ label: string; hint?: string; error?: string; children: (id: string) => React.ReactNode; className?: string }> = ({ label, hint, error, children, className }) => {
  const id = useId();
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-[15px] text-ink font-medium-ink">{label}</label>
      {children(id)}
      {error ? <p className="text-[13px] text-error" role="alert">{error}</p> : hint ? <p className="text-[13px] text-outline">{hint}</p> : null}
    </div>
  );
};

export const TextInput: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({ className, ...rest }) => (
  <input {...rest} className={cx(inputBase, className)} />
);

export const TextArea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({ className, ...rest }) => (
  <textarea rows={3} {...rest} className={cx(inputBase, 'h-auto py-3 resize-none leading-relaxed', className)} />
);

/** Large tap targets for picking one option; behaves as a radio group. */
export function ChoiceChips<T extends string>({ value, options, onChange, label, columns }: {
  value: T;
  options: Array<{ value: T; label: string; icon?: string }>;
  onChange: (v: T) => void;
  label: string;
  columns?: 2 | 3 | 4;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cx('grid gap-2', columns === 2 ? 'grid-cols-2' : columns === 4 ? 'grid-cols-4' : 'grid-cols-3')}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cx(
              'min-h-[48px] px-2 rounded-2xl border-2 text-[15px] flex items-center justify-center gap-1.5 transition-colors',
              'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
              on ? 'bg-sun-soft border-sun text-ink font-medium-ink' : 'bg-paper-raised border-rule text-ink hover:bg-well',
            )}
          >
            {o.icon && <Icon name={o.icon} size={18} />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Number input with − / + steppers and a unit suffix. */
export const NumberStepper: React.FC<{ id?: string; value: string; onChange: (v: string) => void; step?: number; min?: number; max?: number; unit?: string; decimals?: number }> = ({ id, value, onChange, step = 1, min = 0, max, unit, decimals = 0 }) => {
  const n = Number(value);
  const set = (x: number) => {
    let v = Math.max(min, x);
    if (max !== undefined) v = Math.min(max, v);
    onChange(v.toFixed(decimals));
  };
  return (
    <div className="flex items-center gap-2">
      <button type="button" aria-label="減少" onClick={() => set((Number.isFinite(n) ? n : 0) - step)} className="w-12 h-12 rounded-full bg-well-2 text-ink hover:brightness-[0.97] flex items-center justify-center"><Icon name="remove" /></button>
      <div className="relative flex-1">
        <input id={id} inputMode={decimals ? 'decimal' : 'numeric'} value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ''))} className={cx(inputBase, 'text-center text-[20px] pr-12')} />
        {unit && <span className="absolute right-4 top-1/2 -translate-y-1/2 text-on-surface-variant text-[14px] pointer-events-none">{unit}</span>}
      </div>
      <button type="button" aria-label="增加" onClick={() => set((Number.isFinite(n) ? n : 0) + step)} className="w-12 h-12 rounded-full bg-well-2 text-ink hover:brightness-[0.97] flex items-center justify-center"><Icon name="add" /></button>
    </div>
  );
};
