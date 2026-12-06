import React, { useEffect, useState } from 'react';
import { BottomSheet, Button, Field, InlineAlert, TextInput, useToast } from '../../components/ui';
import { api } from '../../lib/api';
import { getTodayKey } from '../../lib/calendar-utils';

/** The caregiver adds a child they look after: a name to call them by and, if known, a birthday. */
export const AddChildSheet: React.FC<{ open: boolean; onClose: () => void; onAdded: (childId: string) => void }> = ({ open, onClose, onAdded }) => {
  const toast = useToast();
  const [name, setName] = useState('');
  const [birth, setBirth] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { if (open) { setName(''); setBirth(''); setError(''); } }, [open]);

  async function save() {
    if (!name.trim()) { setError('請填寫孩子的稱呼'); return; }
    setBusy(true); setError('');
    try {
      const child = await api<{ id: string }>('/api/children', { method: 'POST', body: { displayAlias: name.trim(), ...(birth ? { birthDate: birth } : {}) } });
      toast(`已新增${name.trim()}，接著可以邀請家長`);
      onAdded(child.id);
    } catch (e) {
      setError(`新增失敗：${(e as Error).message}`);
    } finally { setBusy(false); }
  }

  return (
    <BottomSheet
      open={open}
      onClose={() => { if (!busy) onClose(); }}
      title="新增寶寶"
      footer={<Button size="lg" block onClick={save} loading={busy}>新增</Button>}
    >
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Field label="稱呼" hint="日誌和 LINE 訊息都用這個名字，例如小名。">
          {(id) => <TextInput id={id} value={name} maxLength={20} onChange={(e) => setName(e.target.value)} placeholder="例如：湯圓" autoComplete="off" />}
        </Field>
        <Field label="生日（可不填）" hint="用來顯示月齡。">
          {(id) => <TextInput id={id} type="date" value={birth} max={getTodayKey()} onChange={(e) => setBirth(e.target.value)} />}
        </Field>
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
      </form>
    </BottomSheet>
  );
};
