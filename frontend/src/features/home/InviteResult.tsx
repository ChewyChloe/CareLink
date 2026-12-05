import React from 'react';
import { Icon } from '../../components/ui';
import { cx } from '../../lib/cx';

/** Big centred icon + message used for each outcome of the accept-invite screen. */
export const InviteResult: React.FC<{ icon: string; tone: 'primary' | 'success' | 'error' | 'neutral'; title: string; children?: React.ReactNode; action?: React.ReactNode; role?: string }> = ({ icon, tone, title, children, action, role }) => (
  <div role={role} className="flex flex-col items-center text-center gap-3 px-4 pt-8 pb-4">
    <span className={cx('w-20 h-20 rounded-full flex items-center justify-center', {
      primary: 'bg-primary-fixed text-primary',
      success: 'bg-success-container text-on-success-container',
      error: 'bg-error-container text-on-error-container',
      neutral: 'bg-surface-container-high text-on-surface-variant',
    }[tone])}><Icon name={icon} size={40} /></span>
    <p className="text-[20px] text-on-surface">{title}</p>
    {children && <div className="text-[15px] text-on-surface-variant max-w-sm leading-relaxed">{children}</div>}
    {action && <div className="mt-2 w-full max-w-xs flex flex-col gap-2">{action}</div>}
  </div>
);
