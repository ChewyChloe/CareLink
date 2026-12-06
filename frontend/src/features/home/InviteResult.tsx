import React from 'react';
import { CareIcon, CareIconName } from '../../components/ui';
import { cx } from '../../lib/cx';

/**
 * One outcome of the accept-invite screen, as a sticker card: a heading beside a picture, a few
 * sentences, then at most a couple of actions under the card.
 */
export const InviteResult: React.FC<{ tone?: 'neutral' | 'error' | 'done'; title: string; icon?: CareIconName; children?: React.ReactNode; action?: React.ReactNode; role?: string }> = ({ tone = 'neutral', title, icon, children, action, role }) => (
  <section role={role} className="flex flex-col gap-4 pt-2">
    <div className={cx('rounded-[24px] px-5 py-5 flex flex-col gap-3', tone === 'error' ? 'bg-accent-soft' : tone === 'done' ? 'bg-ok-soft' : 'bg-sun-soft')}>
      <div className="flex items-start gap-3">
        <h2 className={cx('flex-1 text-[24px] leading-9 font-heavy', tone === 'error' ? 'text-accent-ink' : 'text-ink')}>{title}</h2>
        <CareIcon name={icon || (tone === 'done' ? 'confirm' : 'message')} size={72} />
      </div>
      {children && <div className="text-[16px] leading-7 text-ink-2">{children}</div>}
    </div>
    {action && <div className="flex flex-col gap-2">{action}</div>}
  </section>
);
