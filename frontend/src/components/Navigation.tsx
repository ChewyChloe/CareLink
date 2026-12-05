import { NavLink, useLocation } from 'react-router-dom';
import { cx } from '../lib/cx';
import { Icon } from './ui';

const items = [
  { to: '/children', label: '首頁', icon: 'home' },
  { to: '/timeline', label: '日誌', icon: 'auto_stories' },
  { to: '/entry', label: '記錄', icon: 'add', primary: true },
  { to: '/handoff', label: '交班', icon: 'inventory_2' },
  { to: '/billing', label: '帳務', icon: 'payments' },
];

/** Mobile: bottom tab bar with a raised record button. Desktop: left rail. */
export function Navigation() {
  const { search } = useLocation();
  // Keep only the selected child and preview flags when switching sections.
  const keep = new URLSearchParams(search);
  const carry = new URLSearchParams();
  for (const k of ['child_id', 'demo', 'preview']) { const v = keep.get(k); if (v) carry.set(k, v); }
  const q = carry.toString() ? `?${carry}` : '';

  return (
    <>
      <nav aria-label="主要功能" className="md:hidden fixed bottom-0 inset-x-0 z-40 pb-safe bg-surface-container-lowest/95 backdrop-blur-xl border-t border-surface-container-high">
        <ul className="max-w-2xl mx-auto h-[var(--bottom-nav-height)] grid grid-cols-5 items-center">
          {items.map((it) => (
            <li key={it.to} className="flex justify-center">
              <NavLink
                to={it.to + q}
                className={({ isActive }) => cx(
                  'flex flex-col items-center justify-center gap-0.5 min-w-[56px] min-h-[48px] text-[11px] rounded-2xl transition-colors',
                  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
                  it.primary ? 'text-primary' : isActive ? 'text-primary' : 'text-on-surface-variant',
                )}
              >
                {({ isActive }) => it.primary ? (
                  <>
                    <span className={cx('-mt-6 w-14 h-14 rounded-full flex items-center justify-center shadow-raised ring-4 ring-surface transition-transform active:scale-95', isActive ? 'bg-on-primary-fixed-variant text-on-primary' : 'bg-primary text-on-primary')}>
                      <Icon name="add" size={30} />
                    </span>
                    <span>{it.label}</span>
                  </>
                ) : (
                  <>
                    <span className={cx('h-7 w-14 rounded-full flex items-center justify-center transition-colors', isActive && 'bg-primary-fixed')}>
                      <Icon name={it.icon} size={22} filled={isActive} />
                    </span>
                    <span>{it.label}</span>
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <nav aria-label="主要功能" className="hidden md:flex fixed left-0 top-0 bottom-0 z-40 w-24 flex-col items-center gap-2 py-6 bg-surface-container-lowest border-r border-surface-container-high">
        <span className="w-11 h-11 mb-4 rounded-2xl bg-primary-fixed text-primary flex items-center justify-center" aria-hidden><Icon name="child_care" size={26} /></span>
        {items.map((it) => (
          <NavLink
            key={it.to}
            to={it.to + q}
            className={({ isActive }) => cx(
              'w-20 py-2 flex flex-col items-center gap-1 rounded-2xl text-[12px] transition-colors',
              isActive ? 'text-primary' : 'text-on-surface-variant hover:text-on-surface',
            )}
          >
            {({ isActive }) => (
              <>
                <span className={cx('h-8 w-14 rounded-full flex items-center justify-center', it.primary ? 'bg-primary text-on-primary' : isActive && 'bg-primary-fixed')}>
                  <Icon name={it.icon} size={22} filled={isActive} />
                </span>
                {it.label}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </>
  );
}
