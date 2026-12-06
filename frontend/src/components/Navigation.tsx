import { NavLink, useLocation } from 'react-router-dom';
import { cx } from '../lib/cx';
import { CareIcon, CareIconName } from './ui';

const items: Array<{ to: string; label: string; icon: CareIconName }> = [
  { to: '/children', label: '首頁', icon: 'home' },
  { to: '/timeline', label: '日誌', icon: 'journal' },
  { to: '/handoff', label: '交班', icon: 'nav-handoff' },
  { to: '/billing', label: '帳單', icon: 'nav-billing' },
];

/** Mobile: four sticker tabs and the yellow ＋ that opens 記錄. Desktop: the same as a left rail. */
export function Navigation() {
  const { search, pathname } = useLocation();
  // 月曆 and 月報 belong to 日誌; the contract belongs to 帳單.
  const alsoActive = (to: string) =>
    (to === '/timeline' && /^\/(calendar|reports)/.test(pathname)) || (to === '/billing' && /^\/(contracts?|billing\/plan)$/.test(pathname));
  // Keep only the selected child and preview flags when switching sections.
  const keep = new URLSearchParams(search);
  const carry = new URLSearchParams();
  for (const k of ['child_id', 'demo', 'preview']) { const v = keep.get(k); if (v) carry.set(k, v); }
  const q = carry.toString() ? `?${carry}` : '';

  const tab = (it: (typeof items)[number], rail = false) => (
    <NavLink
      key={it.to}
      to={it.to + q}
      className={({ isActive }) => cx(
        'flex flex-col items-center justify-center gap-0.5 rounded-[18px] text-[13px] transition-colors',
        'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink',
        rail ? 'w-20 py-2' : 'h-[calc(var(--bottom-nav-height)-10px)] mx-1',
        isActive || alsoActive(it.to) ? 'bg-sun-mid text-ink font-medium-ink' : 'text-ink-2 hover:bg-well',
      )}
    >
      <CareIcon name={it.icon} size={34} />
      <span>{it.label}</span>
    </NavLink>
  );

  const add = (rail = false) => (
    <NavLink
      to={'/entry' + q}
      aria-label="記錄"
      title="記錄"
      className={({ isActive }) => cx(
        'flex flex-col items-center justify-center rounded-[18px] transition-transform active:scale-95',
        'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink',
        rail ? 'w-20 py-2 gap-0.5 text-[13px] text-ink-2' : 'h-full',
        isActive && rail && 'bg-sun-mid text-ink',
      )}
    >
      <CareIcon name="add" size={rail ? 34 : 50} />
      {rail && <span>記錄</span>}
    </NavLink>
  );

  return (
    <>
      <nav aria-label="主要功能" className="md:hidden fixed bottom-0 inset-x-0 z-40 pb-safe bg-paper/95 backdrop-blur border-t border-rule">
        <ul className="max-w-2xl mx-auto h-[var(--bottom-nav-height)] grid grid-cols-5 items-center px-1">
          {items.map((it) => <li key={it.to}>{tab(it)}</li>)}
          <li className="h-full flex items-center justify-center">{add()}</li>
        </ul>
      </nav>

      <nav aria-label="主要功能" className="hidden md:flex fixed left-0 top-0 bottom-0 z-40 w-24 flex-col items-center gap-1.5 py-6 bg-paper border-r border-rule">
        <CareIcon name="mascot" size={44} className="mb-5" />
        {items.map((it) => tab(it, true))}
        {add(true)}
      </nav>
    </>
  );
}
