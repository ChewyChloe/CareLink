import React, { useState } from 'react';
import { Button } from '../../components/ui';
import { cx } from '../../lib/cx';
import { textLink } from './TaskCard';
import { SupplyDraft, amountText, formatDue, itemTitle } from './types';

const FIELD_LABEL: Record<string, string> = { due_at: '期限', quantity: '數量', size: '尺寸', item_name: '品項', remaining_quantity: '剩餘量' };

/**
 * One supply need read from the chat, as a line in a ruled list (render it inside a <ul>).
 * Only caregivers can turn it into a reminder.
 */
export const DraftCard: React.FC<{
  draft: SupplyDraft;
  canConfirm: boolean;
  primary?: boolean;
  onConfirm: (id: string) => Promise<void>;
  onCancel: (id: string) => Promise<void>;
}> = ({ draft, canConfirm, primary, onConfirm, onCancel }) => {
  const [pending, setPending] = useState<'confirm' | 'cancel' | null>(null);
  const run = async (kind: 'confirm' | 'cancel') => {
    setPending(kind);
    try { await (kind === 'confirm' ? onConfirm : onCancel)(draft.id); } finally { setPending(null); }
  };
  const due = formatDue(draft.due_at);
  const amount = amountText(draft, '剩');
  // A missing due date or amount is already said on its own line.
  const covered = (f: string) => f === 'due_at' || (!amount && f === 'quantity');
  const missing = (draft.missing_fields || []).filter((f) => !covered(f)).map((f) => FIELD_LABEL[f] || f);
  const urgent = draft.urgency === 'HIGH';

  return (
    <li className="py-3 flex flex-col gap-2">
      <div>
        <p className="text-[17px] leading-6 text-ink">
          {itemTitle(draft)}{urgent && <span className="ml-2 text-[14px] text-accent">急</span>}
        </p>
        <p className="text-[15px] text-ink-2 mt-0.5">{amount || '訊息裡沒寫數量'}</p>
        <p className="text-[14px] text-ink-2 mt-0.5">{due ? `期限 ${due}` : '訊息裡沒寫期限，確認後預設為明天'}</p>
        {missing.length > 0 && <p className="text-[14px] text-ink-2 mt-0.5">訊息裡沒寫{missing.join('、')}</p>}
      </div>
      {canConfirm ? (
        <div className="flex items-center gap-5">
          <Button variant={primary ? 'primary' : 'outline'} className="flex-1" loading={pending === 'confirm'} disabled={pending !== null} onClick={() => run('confirm')}>確認建立提醒</Button>
          <button type="button" className={cx(textLink, 'shrink-0 disabled:opacity-50')} disabled={pending !== null} aria-busy={pending === 'cancel' || undefined} onClick={() => run('cancel')}>
            {pending === 'cancel' ? '略過中' : '不需要'}
          </button>
        </div>
      ) : (
        <p className="text-[14px] text-ink-3">保母確認後才會變成提醒。</p>
      )}
    </li>
  );
};
