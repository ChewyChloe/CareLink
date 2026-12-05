import React from 'react';
import { cx } from '../../lib/cx';

/** One outcome of the accept-invite screen: a heading, a few sentences and at most a couple of actions. */
export const InviteResult: React.FC<{ tone?: 'neutral' | 'error'; title: string; children?: React.ReactNode; action?: React.ReactNode; role?: string }> = ({ tone = 'neutral', title, children, action, role }) => (
  <section role={role} className="flex flex-col gap-3 pt-4">
    <h2 className={cx('text-[22px] leading-8', tone === 'error' ? 'text-accent' : 'text-ink')}>{title}</h2>
    {children && <div className="text-[16px] leading-7 text-ink-2">{children}</div>}
    {action && <div className="mt-3 flex flex-col gap-2">{action}</div>}
  </section>
);
