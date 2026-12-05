import React, { useState } from 'react';
import { Button, Card, Chip, Icon } from '../../components/ui';
import { SupplyDraft, formatDue, itemTitle } from './types';

const FIELD_LABEL: Record<string, string> = { due_at: '期限', quantity: '數量', size: '尺寸', item_name: '品項', remaining_quantity: '剩餘量' };

/** One AI-extracted supply draft. Only caregivers can turn it into a reminder. */
export const DraftCard: React.FC<{
  draft: SupplyDraft;
  canConfirm: boolean;
  onConfirm: (id: string) => Promise<void>;
  onCancel: (id: string) => Promise<void>;
}> = ({ draft, canConfirm, onConfirm, onCancel }) => {
  const [pending, setPending] = useState<'confirm' | 'cancel' | null>(null);
  const run = async (kind: 'confirm' | 'cancel') => {
    setPending(kind);
    try { await (kind === 'confirm' ? onConfirm : onCancel)(draft.id); } finally { setPending(null); }
  };
  const due = formatDue(draft.due_at);
  const missing = (draft.missing_fields || []).map((f) => FIELD_LABEL[f] || f);

  return (
    <Card className="flex flex-col gap-3 border-secondary-fixed-dim">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[17px] text-on-surface truncate">{itemTitle(draft)}</p>
          <p className="text-[13px] text-on-surface-variant mt-0.5">
            {[draft.quantity && `需要 ${draft.quantity}`, draft.remaining_quantity && `剩 ${draft.remaining_quantity}`].filter(Boolean).join(' · ') || '未寫數量'}
          </p>
        </div>
        {draft.urgency === 'HIGH' ? <Chip tone="error" icon="priority_high">急</Chip> : <Chip tone="secondary">待確認</Chip>}
      </div>
      <dl className="flex flex-col gap-1 text-[13px]">
        <div className="flex items-center gap-1.5 text-on-surface-variant">
          <Icon name="event" size={16} /><dt className="sr-only">期限</dt><dd>{due ? `期限 ${due}` : '未指定期限，確認後預設為明天'}</dd>
        </div>
        {missing.length > 0 && (
          <div className="flex items-center gap-1.5 text-secondary">
            <Icon name="error" size={16} /><dt className="sr-only">缺少</dt><dd>AI 沒讀到：{missing.join('、')}</dd>
          </div>
        )}
      </dl>
      {canConfirm ? (
        <div className="flex gap-2">
          <Button className="flex-1" icon="check" loading={pending === 'confirm'} disabled={pending !== null} onClick={() => run('confirm')}>確認建立提醒</Button>
          <Button variant="outline" loading={pending === 'cancel'} disabled={pending !== null} onClick={() => run('cancel')}>不需要</Button>
        </div>
      ) : (
        <p className="text-[13px] text-on-surface-variant flex items-center gap-1.5"><Icon name="hourglass_top" size={16} />保母確認中</p>
      )}
    </Card>
  );
};
