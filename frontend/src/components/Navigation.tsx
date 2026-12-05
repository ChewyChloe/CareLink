import { NavLink, useLocation } from 'react-router-dom';
import { cx } from '../lib/cx';
import { Icon } from './ui';

const items = [
  { to: '/children', label: '首頁', icon: 'home' },
  { to: '/timeline', label: '日誌', icon: 'auto_stories' },
  { to: '/entry', label: '記錄', icon: 'edit_note', primary: true },
  { to: '/handoff', label: '交班', icon: 'inventory_2' },
  { to: '/billing', label: '帳務', icon: 'payments' },
];

/** Mobile: five equal tabs, 記錄 marked only by its accent icon. Desktop: left rail. */
export function Navigation() {
  const { search } = useLocation();
  // Keep only the selected child and preview flags when switching sections.
  const keep = new URLSearchParams(search);
  const carry = new URLSearchParams();
  for (const k of ['child_id', 'demo', 'preview']) { const v = keep.get(k); if (v) carry.set(k, v); }
  const q = carry.toString() ? `?${carry}` : '';

  return (
    <>
      <nav aria-label="主要功能" className="md:hidden fixed bottom-0 inset-x-0 z-40 pb-safe bg-paper/95 backdrop-blur border-t border-rule">
        <ul className="max-w-2xl mx-auto h-[var(--bottom-nav-height)] grid grid-cols-5">
          {items.map((it) => (
            <li key={it.to}>
              <NavLink
                to={it.to + q}
                className={({ isActive }) => cx(
                  'relative h-full flex flex-col items-center justify-center gap-0.5 text-[11px] transition-colors',
                  'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
                  isActive ? 'text-ink' : 'text-ink-3',
                )}
              >
                {({ isActive }) => (
                  <>
                    {isActive && <span className="absolute top-0 inset-x-5 h-0.5 rounded-full bg-accent" aria-hidden />}
                    <Icon name={it.icon} size={22} filled={isActive} className={cx(it.primary && 'text-accent')} />
                    <span>{it.label}</span>
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <nav aria-label="主要功能" className="hidden md:flex fixed left-0 top-0 bottom-0 z-40 w-24 flex-col items-center gap-1 py-6 bg-paper border-r border-rule">
        <span className="mb-6 text-[15px] text-ink">CareLink</span>
        {items.map((it) => (
          <NavLink
            key={it.to}
            to={it.to + q}
            className={({ isActive }) => cx(
              'w-20 py-2.5 flex flex-col items-center gap-1 rounded-control text-[12px] transition-colors',
              'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
              isActive ? 'text-ink bg-well' : 'text-ink-3 hover:text-ink',
            )}
          >
            {({ isActive }) => (
              <>
                <Icon name={it.icon} size={22} filled={isActive} className={cx(it.primary && 'text-accent')} />
                {it.label}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </>
  );
}
