import React, { useState } from 'react';
import { Button, Card, CareIcon } from '../../components/ui';
import { cx } from '../../lib/cx';
import { Role, SupplyReminder, amountText, formatDue, isOverdue, itemTitle } from './types';

export const textLink =
  'min-h-[44px] inline-flex items-center text-[15px] text-accent hover:opacity-80 ' +
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent rounded-control';

/** Item, amount and due date as two plain lines. */
const TaskText: React.FC<{ task: SupplyReminder; role: Role; aside?: React.ReactNode }> = ({ task, role, aside }) => {
  const due = formatDue(task.due_at);
  const late = task.status === 'PENDING' && isOverdue(task.due_at);
  const amount = amountText(task);
  const sent = task.status === 'PENDING' && task.reminder_sent;
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[18px] leading-6 text-ink font-medium-ink min-w-0">{itemTitle(task)}</p>
        {aside}
      </div>
      {amount && <p className="text-[15px] text-ink-2 mt-0.5">{amount}</p>}
      <p className="text-[14px] text-ink-2 mt-0.5">
        <span className={cx(late && 'text-accent')}>{due ? `${late ? '已過期限' : '期限'} ${due}` : '未指定期限'}</span>
        {sent && (role === 'GUARDIAN' ? '，已用 LINE 通知過你' : '，已用 LINE 提醒家長')}
      </p>
    </div>
  );
};

/** 取消提醒, asked twice so a slip does not cancel it. */
const CancelLink: React.FC<{ onCancel: () => Promise<void> }> = ({ onCancel }) => {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!asking) return <button type="button" className={cx(textLink, 'shrink-0 text-ink-2')} onClick={() => setAsking(true)}>取消提醒</button>;
  return (
    <span className="inline-flex items-center gap-3 shrink-0" role="group" aria-label="確定取消這個提醒？">
      <span className="text-[15px] text-ink">確定取消？</span>
      <button type="button" className={cx(textLink)} disabled={busy} onClick={async () => { setBusy(true); try { await onCancel(); } finally { setBusy(false); setAsking(false); } }}>取消提醒</button>
      <button type="button" className={cx(textLink, 'text-ink-2')} onClick={() => setAsking(false)}>保留</button>
    </span>
  );
};

/**
 * A supply task. When the viewer has to act on it, it is a card with that one action;
 * otherwise it is a plain line for a ruled list (render it inside a <ul>).
 */
export const TaskCard: React.FC<{
  task: SupplyReminder;
  role: Role;
  primary?: boolean;
  onPack: (id: string) => Promise<void>;
  onReceive: (id: string) => Promise<void>;
  onShop: (task: SupplyReminder) => void;
  /** The caregiver takes back a reminder made by mistake; the parents are not asked again. */
  onCancel?: (id: string) => Promise<void>;
}> = ({ task, role, primary, onPack, onReceive, onShop, onCancel }) => {
  const [pending, setPending] = useState(false);
  const run = async (fn: (id: string) => Promise<void>) => {
    setPending(true);
    try { await fn(task.id); } finally { setPending(false); }
  };
  const canPack = task.status === 'PENDING' && role === 'GUARDIAN';
  const canReceive = task.status === 'PACKED' && role === 'CAREGIVER';
  const cancel = onCancel && role === 'CAREGIVER' && (task.status === 'PENDING' || task.status === 'PACKED')
    ? <CancelLink onCancel={() => onCancel(task.id)} /> : null;

  if (!canPack && !canReceive) {
    return (
      <li className="py-3">
        <TaskText task={task} role={role} aside={task.status === 'PENDING' && (
          <button type="button" className={cx(textLink, 'shrink-0 -my-2.5')} onClick={() => onShop(task)}>查看購買選項</button>
        )} />
        {cancel && <div className="flex justify-end">{cancel}</div>}
      </li>
    );
  }

  return (
    <Card as="article" tone={canPack ? 'sun' : 'ok'} aria-label={itemTitle(task)} className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <CareIcon name="handoff" size={48} />
        <span className="w-px self-stretch bg-ink/15" aria-hidden />
        <TaskText task={task} role={role} />
      </div>
      <div className="flex items-center gap-5">
        {canPack && <Button variant={primary ? 'primary' : 'tonal'} className="flex-1" loading={pending} onClick={() => run(onPack)}>我已準備</Button>}
        {canReceive && <Button variant={primary ? 'primary' : 'tonal'} className="flex-1" loading={pending} onClick={() => run(onReceive)}>確認收到</Button>}
        {canPack && <button type="button" className={cx(textLink, 'shrink-0')} onClick={() => onShop(task)}>購買選項</button>}
        {cancel}
      </div>
    </Card>
  );
};

/** A finished task in the history list. */
export const DoneRow: React.FC<{ task: SupplyReminder }> = ({ task }) => {
  const when = formatDue(task.received_at);
  const cancelled = task.status === 'CANCELLED';
  return (
    <li className="py-3 flex items-baseline justify-between gap-3">
      <span className={cx('min-w-0 truncate text-[16px]', cancelled ? 'text-ink-3' : 'text-ink')}>
        {itemTitle(task)}{task.quantity ? <span className="text-ink-2 text-[15px]">，{task.quantity}</span> : null}
      </span>
      <span className="text-[14px] text-ink-3 shrink-0">{cancelled ? '已取消' : when ? `${when} 收到` : '已收到'}</span>
    </li>
  );
};
