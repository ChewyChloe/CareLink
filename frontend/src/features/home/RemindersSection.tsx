import React from 'react';
import { Card, Icon, IconBadge, SectionTitle } from '../../components/ui';
import type { RemindersData } from './types';

/** Real supply tasks and planned pickups. Renders a quiet line when there are none. */
export const RemindersSection: React.FC<{ reminders: RemindersData; showChildName: boolean }> = ({ reminders, showChildName }) => {
  const total = reminders.supplyTasks.length + reminders.plannedPickups.length;
  if (total === 0) {
    return (
      <p className="flex items-center gap-1.5 px-1 text-[13px] text-on-surface-variant">
        <Icon name="notifications_off" size={16} />今天沒有備品或接送提醒
      </p>
    );
  }
  const who = (name: string) => (showChildName ? `${name}・` : '');
  return (
    <Card as="section" aria-labelledby="reminders-heading" className="flex flex-col gap-3">
      <SectionTitle title={<span id="reminders-heading">今日提醒</span>} subtitle={`${total} 項備品或接送`} />
      <ul className="flex flex-col divide-y divide-surface-container-high/70">
        {reminders.plannedPickups.map((p) => (
          <li key={p.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
            <IconBadge icon="directions_walk" tone="secondary" size="sm" />
            <div className="min-w-0 flex-1">
              <p className="text-[15px] text-on-surface truncate">
                {who(p.childName)}{p.pickupTime ? `${p.pickupTime} 接送` : '今日預計接送'}{p.person ? `，由${p.person}接` : ''}
              </p>
              {p.note && <p className="text-[13px] text-on-surface-variant truncate">{p.note}</p>}
            </div>
          </li>
        ))}
        {reminders.supplyTasks.map((t) => (
          <li key={t.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
            <IconBadge icon="shopping_bag" tone="tertiary" size="sm" />
            <div className="min-w-0 flex-1">
              <p className="text-[15px] text-on-surface truncate">{who(t.childName)}請準備{t.itemName}</p>
              {t.quantity && <p className="text-[13px] text-on-surface-variant">數量 {t.quantity}</p>}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
};
