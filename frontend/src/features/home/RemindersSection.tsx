import React from 'react';
import type { RemindersData } from './types';

/** Real supply tasks and planned pickups as a ruled list. A quiet line when there are none. */
export const RemindersSection: React.FC<{ reminders: RemindersData; showChildName: boolean }> = ({ reminders, showChildName }) => {
  const total = reminders.supplyTasks.length + reminders.plannedPickups.length;
  if (total === 0) return <p className="text-[15px] text-ink-3">今天沒有備品或接送提醒。</p>;
  const who = (name: string) => (showChildName ? `${name}：` : '');
  return (
    <section aria-labelledby="reminders-heading" className="flex flex-col gap-2">
      <h2 id="reminders-heading" className="text-[17px] text-ink">今日提醒</h2>
      <ul className="divide-y divide-rule border-y border-rule">
        {reminders.plannedPickups.map((p) => (
          <li key={p.id} className="py-3">
            <p className="text-[16px] text-ink">
              {who(p.childName)}{p.pickupTime ? `${p.pickupTime} 接回` : '今天預計接回'}{p.person ? `，${p.person}來接` : ''}
            </p>
            {p.note && <p className="text-[14px] text-ink-2">{p.note}</p>}
          </li>
        ))}
        {reminders.supplyTasks.map((t) => (
          <li key={t.id} className="py-3">
            <p className="text-[16px] text-ink">{who(t.childName)}請準備{t.itemName}{t.quantity ? `，${t.quantity}` : ''}</p>
          </li>
        ))}
      </ul>
    </section>
  );
};
