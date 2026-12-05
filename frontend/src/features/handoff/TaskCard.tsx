import React, { useState } from 'react';
import { Button, Card, Chip, Icon, IconBadge } from '../../components/ui';
import { cx } from '../../lib/cx';
import { Role, SupplyReminder, formatDue, isOverdue, itemTitle, statusMeta } from './types';

/** A supply task with its status, who acts next and at most one primary action for the viewer. */
export const TaskCard: React.FC<{
  task: SupplyReminder;
  role: Role;
  onPack: (id: string) => Promise<void>;
  onReceive: (id: string) => Promise<void>;
  onShop: (task: SupplyReminder) => void;
}> = ({ task, role, onPack, onReceive, onShop }) => {
  const [pending, setPending] = useState(false);
  const meta = statusMeta(task.status, role);
  const due = formatDue(task.due_at);
  const late = task.status === 'PENDING' && isOverdue(task.due_at);
  const run = async (fn: (id: string) => Promise<void>) => {
    setPending(true);
    try { await fn(task.id); } finally { setPending(false); }
  };
  const myTurn = (task.status === 'PENDING' && role === 'GUARDIAN') || (task.status === 'PACKED' && role === 'CAREGIVER');

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <IconBadge icon={meta.icon} tone={meta.tone} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="text-[17px] leading-6 text-on-surface truncate">{itemTitle(task)}</p>
            <Chip tone={meta.tone}>{meta.label}</Chip>
          </div>
          <p className="text-[13px] text-on-surface-variant mt-0.5">
            {[task.quantity && `需要 ${task.quantity}`, task.remaining_quantity && `現有 ${task.remaining_quantity}`].filter(Boolean).join(' · ') || '未寫數量'}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
        <span className={cx('flex items-center gap-1', late ? 'text-error' : 'text-on-surface-variant')}>
          <Icon name="event" size={16} />{due ? `${late ? '已過期限' : '期限'} ${due}` : '未指定期限'}
        </span>
        {task.status === 'PENDING' && task.reminder_sent && (
          <span className="flex items-center gap-1 text-on-surface-variant"><Icon name="notifications_active" size={16} />已用 LINE 提醒家長</span>
        )}
      </div>

      {meta.next && (
        <p className={cx('flex items-center gap-1.5 rounded-2xl px-3 py-2 text-[14px]', myTurn ? 'bg-primary-fixed/60 text-on-primary-fixed-variant' : 'bg-surface-container-low text-on-surface-variant')}>
          <Icon name={myTurn ? 'touch_app' : 'hourglass_top'} size={18} />{meta.next}
        </p>
      )}

      {(myTurn || task.status === 'PENDING') && (
        <div className="flex gap-2">
          {task.status === 'PENDING' && role === 'GUARDIAN' && (
            <Button className="flex-1" icon="check" loading={pending} onClick={() => run(onPack)}>我已準備</Button>
          )}
          {task.status === 'PACKED' && role === 'CAREGIVER' && (
            <Button className="flex-1" icon="how_to_reg" loading={pending} onClick={() => run(onReceive)}>確認收到</Button>
          )}
          {task.status === 'PENDING' && (
            <Button variant={role === 'GUARDIAN' ? 'outline' : 'ghost'} size={role === 'GUARDIAN' ? 'md' : 'sm'} icon="shopping_bag" className={role === 'GUARDIAN' ? '' : '-ml-2 min-h-[44px]'} onClick={() => onShop(task)}>{role === 'GUARDIAN' ? '購買選項' : '看購買選項'}</Button>
          )}
        </div>
      )}
    </Card>
  );
};

/** Compact row for finished tasks in the collapsed history. */
export const DoneRow: React.FC<{ task: SupplyReminder }> = ({ task }) => {
  const when = formatDue(task.received_at);
  const cancelled = task.status === 'CANCELLED';
  return (
    <li className="flex items-center gap-3 py-2.5">
      <Icon name={cancelled ? 'block' : 'check_circle'} size={20} className={cancelled ? 'text-outline' : 'text-success'} />
      <span className="flex-1 min-w-0 truncate text-[15px] text-on-surface">{itemTitle(task)}{task.quantity ? <span className="text-on-surface-variant"> · {task.quantity}</span> : null}</span>
      <span className="text-[12px] text-on-surface-variant shrink-0">{cancelled ? '已取消' : when ? `${when} 收到` : '已收到'}</span>
    </li>
  );
};
