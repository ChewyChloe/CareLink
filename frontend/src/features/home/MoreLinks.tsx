import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../../components/ui';

interface Item { to: string; label: string; hint: string }

/** Destinations that are not in the bottom navigation, as a ruled list. */
export const MoreLinks: React.FC<{ showInvitations: boolean }> = ({ showInvitations }) => {
  const navigate = useNavigate();
  const items: Item[] = [
    ...(showInvitations ? [{ to: '/invitations', label: '照護邀請', hint: '傳連結給保母，核對後啟用' }] : []),
    { to: '/contract', label: '托育契約', hint: '紙本契約的照片與收費項目' },
  ];
  return (
    <nav aria-label="其他功能" className="divide-y divide-rule border-y border-rule">
      {items.map((it) => (
        <button
          key={it.to}
          type="button"
          onClick={() => navigate(it.to)}
          className="w-full min-h-[60px] flex items-center gap-3 py-2.5 text-left hover:bg-well/60 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
        >
          <span className="flex-1 min-w-0">
            <span className="block text-[16px] text-ink">{it.label}</span>
            <span className="block text-[14px] text-ink-2 truncate">{it.hint}</span>
          </span>
          <Icon name="chevron_right" size={20} className="text-ink-3" />
        </button>
      ))}
    </nav>
  );
};
