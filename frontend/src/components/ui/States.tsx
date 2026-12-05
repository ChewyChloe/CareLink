import React from 'react';
import { cx } from '../../lib/cx';
import { Button } from './Button';
import { CareIcon } from './CareIcon';
import { Icon } from './Icon';

export const Skeleton: React.FC<{ className?: string }> = ({ className }) => (
  <div className={cx('animate-pulse rounded-card bg-well', className)} aria-hidden />
);

/** Page-level loading placeholder shaped like cards, announced to screen readers. */
export const LoadingState: React.FC<{ label?: string; rows?: number }> = ({ label = '載入中', rows = 3 }) => (
  <div role="status" aria-live="polite" className="flex flex-col gap-3">
    <span className="sr-only">{label}…</span>
    <Skeleton className="h-24" />
    {Array.from({ length: rows }).map((_, i) => <Skeleton key={i} className="h-16" />)}
  </div>
);

export const EmptyState: React.FC<{ icon?: string; title: string; description?: React.ReactNode; action?: React.ReactNode; className?: string }> = ({ icon = 'sentiment_satisfied', title, description, action, className }) => (
  <div className={cx('flex flex-col items-center text-center px-6 py-10 gap-2', className)}>
    {icon === 'sentiment_satisfied' || icon === 'child_care' ? <CareIcon name="mascot" size={72} className="mb-1" /> : <Icon name={icon} size={30} className="text-ink-3 mb-1" />}
    <p className="text-[18px] text-ink font-medium-ink">{title}</p>
    {description && <p className="text-[14px] text-on-surface-variant max-w-xs leading-relaxed">{description}</p>}
    {action && <div className="mt-3">{action}</div>}
  </div>
);

export const ErrorState: React.FC<{ message: string; onRetry?: () => void; className?: string }> = ({ message, onRetry, className }) => (
  <div role="alert" className={cx('flex flex-col items-center text-center px-6 py-10 gap-2', className)}>
    <Icon name="cloud_off" size={28} className="text-ink-3 mb-1" />
    <p className="text-[18px] text-ink font-medium-ink">暫時無法載入</p>
    <p className="text-[14px] text-on-surface-variant max-w-xs leading-relaxed">{message}</p>
    {onRetry && <Button variant="tonal" icon="refresh" className="mt-3" onClick={onRetry}>重新載入</Button>}
  </div>
);

export const InlineAlert: React.FC<{ tone?: 'info' | 'warning' | 'error' | 'success'; title?: string; children: React.ReactNode; className?: string }> = ({ tone = 'info', title, children, className }) => {
  const styles = {
    info: ['bg-well text-ink-2', 'info'],
    warning: ['bg-well text-ink', 'error'],
    error: ['bg-accent-soft text-on-error-container', 'report'],
    success: ['bg-ok-soft text-ok', 'check_circle'],
  }[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'note'} className={cx('flex gap-2.5 rounded-card px-3.5 py-3', styles[0], className)}>
      <Icon name={styles[1]} size={18} className="mt-0.5 shrink-0" />
      <div className="text-[14px] leading-relaxed min-w-0">
        {title && <p className="text-[15px] mb-0.5">{title}</p>}
        {children}
      </div>
    </div>
  );
};
