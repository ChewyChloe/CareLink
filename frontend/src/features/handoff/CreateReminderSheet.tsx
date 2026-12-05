import React, { useEffect, useState } from 'react';
import { BottomSheet, Button, Field, IconBadge, InlineAlert, TextInput } from '../../components/ui';
import { cx } from '../../lib/cx';
import { ITEM_SUGGESTIONS } from './types';

/** Default due time: two minutes from now, as a Taipei wall-clock value for datetime-local. */
const defaultDue = () => new Date(Date.now() + 2 * 60 * 1000 + 8 * 60 * 60 * 1000).toISOString().slice(0, 16);

export interface NewReminder { itemName: string; quantity: string; dueAt: string }

/** Caregiver form for a manual supply reminder to the parents. */
export const CreateReminderSheet: React.FC<{
  open: boolean;
  childName: string;
  onClose: () => void;
  onSubmit: (r: NewReminder) => Promise<void>;
}> = ({ open, childName, onClose, onSubmit }) => {
  const [itemName, setItemName] = useState('尿布');
  const [quantity, setQuantity] = useState('');
  const [dueAt, setDueAt] = useState(defaultDue);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState('');

  useEffect(() => {
    if (!open) return;
    setItemName('尿布'); setQuantity(''); setDueAt(defaultDue()); setError(null); setNameError('');
  }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!itemName.trim()) { setNameError('請輸入要準備的用品'); return; }
    if (!dueAt || Number.isNaN(new Date(dueAt).getTime())) { setError('請選擇提醒時間'); return; }
    setSaving(true); setError(null);
    try {
      await onSubmit({ itemName: itemName.trim(), quantity: quantity.trim(), dueAt });
    } catch (err) {
      setError((err as Error).message || '建立提醒失敗，請再試一次');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={<>提醒家長準備<span className="text-on-surface-variant text-[14px] ml-2">{childName}</span></>}
      icon={<IconBadge icon="inventory_2" tone="secondary" />}
      footer={<Button type="submit" form="handoff-create-form" size="lg" block loading={saving} icon="send">送出提醒</Button>}
    >
      <form id="handoff-create-form" onSubmit={submit} className="flex flex-col gap-5 pt-2" noValidate>
        <Field label="用品" error={nameError}>
          {(id) => (
            <div className="flex flex-col gap-2">
              <TextInput id={id} value={itemName} maxLength={40} onChange={(e) => { setItemName(e.target.value); setNameError(''); }} placeholder="例如：尿布" aria-invalid={Boolean(nameError)} />
              <div className="flex flex-wrap gap-2" aria-label="常用品項">
                {ITEM_SUGGESTIONS.map((s) => (
                  <button key={s} type="button" aria-pressed={itemName === s} onClick={() => { setItemName(s); setNameError(''); }} className={cx(
                    'h-9 px-3.5 rounded-full text-[14px] border transition',
                    itemName === s ? 'bg-primary-fixed border-primary text-on-primary-fixed-variant' : 'bg-surface-container-low border-transparent text-on-surface hover:bg-surface-container-high',
                  )}>{s}</button>
                ))}
              </div>
            </div>
          )}
        </Field>
        <Field label="數量或尺寸（選填）" hint="例如：M 號一包">
          {(id) => <TextInput id={id} value={quantity} maxLength={40} onChange={(e) => setQuantity(e.target.value)} placeholder="M 號一包" />}
        </Field>
        <Field label="什麼時候提醒家長" hint="到時間會用 LINE 通知家長">
          {(id) => <TextInput id={id} type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />}
        </Field>
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
      </form>
    </BottomSheet>
  );
};
