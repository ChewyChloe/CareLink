/**
 * Tones used to be a rainbow of category colours. They now collapse to three
 * meanings: accent (act on this), alert (health or overdue), ok (done) and
 * neutral. The extra names stay so callers keep compiling; they read as neutral.
 */
export type Tone = 'primary' | 'secondary' | 'tertiary' | 'success' | 'error' | 'neutral';

export const toneSoft: Record<Tone, string> = {
  primary: 'bg-accent-soft text-accent',
  secondary: 'bg-well text-ink-2',
  tertiary: 'bg-well text-ink-2',
  success: 'bg-ok-soft text-ok',
  error: 'bg-accent-soft text-accent',
  neutral: 'bg-well text-ink-2',
};

export const toneText: Record<Tone, string> = {
  primary: 'text-accent',
  secondary: 'text-ink-2',
  tertiary: 'text-ink-2',
  success: 'text-ok',
  error: 'text-accent',
  neutral: 'text-ink-2',
};
