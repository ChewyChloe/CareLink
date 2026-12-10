import React, { useEffect, useState } from 'react';
import { BottomSheet, Button, Field, InlineAlert, TextInput, useToast } from '../../components/ui';
import { api } from '../../lib/api';
import { getTodayKey } from '../../lib/calendar-utils';

interface ChildDetail { id: string; displayAlias: string; birthDate: string | null }

/** The caregiver changes the child's name or birthday. */
export const EditChildSheet: React.FC<{ childId: string | null; onClose: () => void; onSaved: () => void }> = ({ childId, onClose, onSaved }) => {
  const toast = useToast();
  const [name, setName] = useState('');
  const [birth, setBirth] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!childId) return;
    setLoaded(false); setError('');
    api<ChildDetail>(`/api/children/${childId}`)
      .then((c) => { setName(c.displayAlias); setBirth(c.birthDate ? c.birthDate.slice(0, 10) : ''); setLoaded(true); })
      .catch((e) => setError(`載入失敗：${(e as Error).message}`));
  }, [childId]);

  async function save() {
    if (!name.trim()) { setError('請填寫孩子的稱呼'); return; }
    setBusy(true); setError('');
    try {
      await api(`/api/children/${childId}`, { method: 'PATCH', body: { displayAlias: name.trim(), birthDate: birth || null } });
      toast('已儲存');
      onSaved();
    } catch (e) {
      setError(`儲存失敗：${(e as Error).message}`);
    } finally { setBusy(false); }
  }

  return (
    <BottomSheet
      open={Boolean(childId)}
      onClose={() => { if (!busy) onClose(); }}
      title="寶寶資料"
      footer={<Button size="lg" block onClick={save} loading={busy} disabled={!loaded}>儲存</Button>}
    >
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Field label="稱呼" hint="日誌和 LINE 訊息都用這個名字">
          {(id) => <TextInput id={id} value={name} maxLength={20} disabled={!loaded} onChange={(e) => setName(e.target.value)} autoComplete="off" />}
        </Field>
        <Field label="生日（可不填）" hint="用來顯示月齡，清空就不顯示">
          {(id) => <TextInput id={id} type="date" value={birth} max={getTodayKey()} disabled={!loaded} onChange={(e) => setBirth(e.target.value)} />}
        </Field>
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
      </form>
    </BottomSheet>
  );
};
