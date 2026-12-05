/** Colour families shared by chips, icon badges and category tiles. */
export type Tone = 'primary' | 'secondary' | 'tertiary' | 'success' | 'error' | 'neutral';

export const toneSoft: Record<Tone, string> = {
  primary: 'bg-primary-fixed text-on-primary-fixed-variant',
  secondary: 'bg-secondary-fixed text-on-secondary-container',
  tertiary: 'bg-tertiary-fixed text-on-tertiary-fixed-variant',
  success: 'bg-success-container text-on-success-container',
  error: 'bg-error-container text-on-error-container',
  neutral: 'bg-surface-container-high text-on-surface-variant',
};

export const toneText: Record<Tone, string> = {
  primary: 'text-primary',
  secondary: 'text-secondary',
  tertiary: 'text-tertiary',
  success: 'text-success',
  error: 'text-error',
  neutral: 'text-on-surface-variant',
};
