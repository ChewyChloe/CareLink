import React, { useEffect, useState } from 'react';
import { BottomSheet, Button, Field, IconBadge, InlineAlert, NumberStepper, TextInput } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { displayTime } from '../../lib/care-display';
import { eventMeta, eventSummary } from './describe';
import type { CareRecord } from './types';

export type Editing = { item: CareRecord; action: 'CORRECT' | 'VOID' } | null;

/** Correct or void one event. Same request body as before: action, expected_revision_no, reason, optional occurred_at / payload. */
export const CorrectionSheet: React.FC<{ editing: Editing; onClose: () => void; onSaved: (action: 'CORRECT' | 'VOID') => void }> = ({ editing, onClose, onSaved }) => {
  const [time, setTime] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!editing) return;
    const p = editing.item.payload as Record<string, any>;
    setTime(displayTime(editing.item.occurred_at));
    setAmount(String(p.amount || p.amount_ml || ''));
    setReason('');
    setError('');
  }, [editing]);

  if (!editing) return null;
  const { item, action } = editing;
  const isCorrect = action === 'CORRECT';
  const meta = eventMeta(item.event_type);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const body: Record<string, unknown> = { action, expected_revision_no: item.revision_no, reason: reason.trim() };
      if (isCorrect) {
        if (time) body.occurred_at = time;
        if (amount && item.event_type === 'FEED') body.payload = { amount: Number(amount), amount_ml: Number(amount) };
      }
      await api(`/api/care-events/${item.event_id}/corrections`, { method: 'POST', body });
      onSaved(action);
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      setError(status === 401 ? '登入已過期，請重新登入' : `${isCorrect ? '更正' : '作廢'}失敗：${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet
      open
      onClose={onClose}
      title={isCorrect ? `更正${meta.label}紀錄` : `作廢${meta.label}紀錄`}
      icon={<IconBadge icon={isCorrect ? 'edit' : 'block'} tone={isCorrect ? meta.tone : 'error'} />}
      footer={
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={onClose}>取消</Button>
          <Button variant={isCorrect ? 'primary' : 'danger'} className="flex-[2]" loading={saving} disabled={!reason.trim()} onClick={save}>
            {isCorrect ? '儲存更正' : '確認作廢'}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-[14px] text-on-surface-variant">
          原紀錄：{displayTime(item.occurred_at)} · {eventSummary(item.event_type, item.payload, item.duration_text) || meta.label}
        </p>
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
        {isCorrect && (
          <Field label="時間" hint="24 小時制，例如 09:30">
            {(id) => <TextInput id={id} inputMode="numeric" value={time} onChange={(e) => setTime(e.target.value)} placeholder="HH:mm" />}
          </Field>
        )}
        {isCorrect && item.event_type === 'FEED' && (
          <Field label="奶量">
            {(id) => <NumberStepper id={id} value={amount} onChange={setAmount} step={10} min={1} max={500} unit="ml" />}
          </Field>
        )}
        {!isCorrect && (
          <InlineAlert tone="warning">作廢後這筆紀錄不會計入摘要，但會保留在修改紀錄裡。</InlineAlert>
        )}
        <Field label={isCorrect ? '更正原因（必填）' : '作廢原因（必填）'}>
          {(id) => (
            <TextInput
              id={id}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={isCorrect ? '例：時間記錯了' : '例：重複記錄'}
            />
          )}
        </Field>
      </div>
    </BottomSheet>
  );
};
