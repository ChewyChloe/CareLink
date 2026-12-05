import React from 'react';
import { useNavigate } from 'react-router-dom';
import { cx } from '../../lib/cx';
import { IconButton } from './Button';

/**
 * Standard page frame: sticky header with optional back button and actions,
 * a centred content column, and room for the bottom navigation.
 */
export const Page: React.FC<{
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  back?: string | boolean;
  actions?: React.ReactNode;
  headerExtra?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ title, subtitle, back, actions, headerExtra, children, className }) => {
  const navigate = useNavigate();
  const goBack = () => (typeof back === 'string' ? navigate(back) : navigate(-1));
  return (
    <div className="min-h-screen pb-[calc(var(--bottom-nav-height)+env(safe-area-inset-bottom)+24px)] md:pb-12">
      <header className="sticky top-0 z-30 pt-safe bg-surface/90 backdrop-blur-xl border-b border-surface-container-high/80">
        <div className="max-w-2xl mx-auto px-4 min-h-[60px] flex items-center gap-1.5">
          {back && <IconButton icon="arrow_back_ios_new" label="返回" onClick={goBack} className="-ml-2" />}
          <div className="min-w-0 flex-1 py-2">
            <h1 className="text-[20px] leading-7 text-on-surface truncate">{title}</h1>
            {subtitle && <p className="text-[13px] text-on-surface-variant truncate">{subtitle}</p>}
          </div>
          {actions && <div className="flex items-center gap-1 shrink-0">{actions}</div>}
        </div>
        {headerExtra && <div className="max-w-2xl mx-auto px-4 pb-3">{headerExtra}</div>}
      </header>
      <main className={cx('max-w-2xl mx-auto px-4 pt-4 flex flex-col gap-4', className)}>{children}</main>
    </div>
  );
};
