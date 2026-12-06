import React from 'react';
import { useNavigate } from 'react-router-dom';
import { cx } from '../../lib/cx';
import { IconButton } from './Button';
import { CareIcon } from './CareIcon';
import { ProfileButton } from './ProfileButton';

/**
 * Standard page frame: header with optional back button and actions, a centred
 * content column, and room for the bottom navigation. `center` puts the title
 * in the middle, as on the journal and entry screens.
 */
export const Page: React.FC<{
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  back?: string | boolean;
  /** Close (×) instead of back, for full-screen tasks. */
  closeTo?: string;
  actions?: React.ReactNode;
  headerExtra?: React.ReactNode;
  center?: boolean;
  /** A quiet title, when the page sets its own headline below. */
  quietTitle?: boolean;
  /** Top-level page: big title with the profile sticker on the right, and a rule under the header. */
  profile?: boolean;
  /** A plain arrow instead of the back sticker, as on 費用帳務. */
  plainBack?: boolean;
  /** A short vertical rule after the back sticker, as on 托育服務契約. */
  backRule?: boolean;
  /** Keep the header in place while scrolling (default). Tall headers turn this off. */
  sticky?: boolean;
  children: React.ReactNode;
  className?: string;
}> = ({ title, subtitle, back, closeTo, actions, headerExtra, center, quietTitle, profile, plainBack, backRule, sticky = true, children, className }) => {
  const navigate = useNavigate();
  const goBack = () => (typeof back === 'string' ? navigate(back) : navigate(-1));
  const lead = closeTo
    ? <IconButton icon="close" label="關閉" onClick={() => navigate(closeTo)} className="-ml-1.5" />
    : back
      ? plainBack
        ? <IconButton icon="arrow_back" label="返回" onClick={goBack} className="-ml-1.5" />
        : backRule
          ? <span className="flex items-center gap-2.5 shrink-0"><IconButton sticker={<CareIcon name="back" size={40} />} label="返回" onClick={goBack} className="-ml-1.5" /><span aria-hidden className="h-8 border-l-2 border-rule" /></span>
          : <IconButton sticker={<CareIcon name="back" size={34} />} label="返回" onClick={goBack} className="-ml-1.5" />
      : null;
  return (
    <div className="min-h-screen pb-[calc(var(--bottom-nav-height)+env(safe-area-inset-bottom)+28px)] md:pb-12">
      <header className={cx('top-0 z-30 pt-safe bg-paper/95 backdrop-blur', sticky && 'sticky')}>
        <div className={cx('max-w-2xl mx-auto px-4 min-h-[64px] flex items-center gap-2', profile && 'pt-3', center && 'grid grid-cols-[44px_1fr_auto]')}>
          {center ? (lead || <span />) : lead}
          <div className={cx('min-w-0 flex-1 py-2', center && 'text-center')}>
            <h1 className={cx('text-ink truncate', quietTitle ? 'text-[19px] leading-7 font-medium-ink' : profile ? 'text-[32px] leading-10 font-heavy' : 'text-[25px] leading-8 font-heavy')}>{title}</h1>
            {subtitle && <p className={cx('text-ink-2 truncate', profile ? 'text-[17px] font-medium-ink' : 'text-[14px]')}>{subtitle}</p>}
          </div>
          {actions || profile ? <div className="flex items-center gap-1 shrink-0 justify-end">{actions}{profile && <ProfileButton />}</div> : center ? <span className="w-11" /> : null}
        </div>
        {profile && <div className="max-w-2xl mx-auto px-4"><div className="border-b border-rule" /></div>}
        {headerExtra && <div className="max-w-2xl mx-auto px-4 pb-3">{headerExtra}</div>}
      </header>
      <main className={cx('max-w-2xl mx-auto px-4 pt-3 flex flex-col gap-6', className)}>{children}</main>
    </div>
  );
};
