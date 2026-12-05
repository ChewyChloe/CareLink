import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, Icon, IconBadge, Tone } from '../../components/ui';

interface Item { to: string; icon: string; tone: Tone; label: string; hint: string }

/** Secondary destinations that are not in the bottom navigation. */
export const MoreLinks: React.FC<{ showInvitations: boolean }> = ({ showInvitations }) => {
  const navigate = useNavigate();
  const items: Item[] = [
    ...(showInvitations ? [{ to: '/invitations', icon: 'person_add', tone: 'primary' as Tone, label: '照護邀請', hint: '邀請保母一起照顧孩子' }] : []),
    { to: '/contract', icon: 'description', tone: 'neutral', label: '托育契約', hint: '查看契約內容與收費方式' },
  ];
  return (
    <section aria-labelledby="more-heading" className="flex flex-col gap-2">
      <h2 id="more-heading" className="px-1 text-[13px] text-on-surface-variant">更多</h2>
      <Card padded={false} className="overflow-hidden divide-y divide-surface-container-high/70">
        {items.map((it) => (
          <button
            key={it.to}
            type="button"
            onClick={() => navigate(it.to)}
            className="w-full min-h-[60px] flex items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
          >
            <IconBadge icon={it.icon} tone={it.tone} size="sm" />
            <span className="flex-1 min-w-0">
              <span className="block text-[15px] text-on-surface">{it.label}</span>
              <span className="block text-[12px] text-on-surface-variant truncate">{it.hint}</span>
            </span>
            <Icon name="chevron_right" size={20} className="text-on-surface-variant" />
          </button>
        ))}
      </Card>
    </section>
  );
};
