import React, { useState } from 'react';
import { Button, InlineAlert } from '../../components/ui';
import { api } from '../../lib/api';
import { PlanDraft } from './types';

/**
 * 從契約照片帶入: the fee terms read off the photos fill the form below. Nothing is saved until the
 * caregiver has looked through the numbers and pressed save herself.
 */
export const ContractReadCard: React.FC<{ childId: string; hasPlan: boolean; onDraft: (d: PlanDraft) => void }> = ({ childId, hasPlan, onDraft }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<PlanDraft | null>(null);
  /** With numbers already in the form, ask before putting others in their place. */
  const [asking, setAsking] = useState(false);

  async function read() {
    setAsking(false); setBusy(true); setError('');
    try {
      const d = await api<PlanDraft>(`/api/children/${childId}/contract-photos/read`, { method: 'POST', timeoutMs: 90_000 });
      setDraft(d); onDraft(d);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <section className="rounded-[22px] bg-sun-soft px-4 py-4 flex flex-col gap-3">
      <h2 className="text-[19px] text-ink font-heavy">不想自己打？從契約照片帶入</h2>
      <p className="text-[14px] text-ink-2">系統會讀取遮好個資的照片，先填寫月費、延托、臨托和夜托的數字，再由你核對</p>
      {asking ? (
        <div className="rounded-[18px] bg-paper-raised border border-rule px-3 py-3 flex flex-col gap-2">
          <p className="text-[16px] text-ink">下方的數字會替換成照片上的資料，但不會自動儲存</p>
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={read}>替換</Button>
            <Button variant="ghost" onClick={() => setAsking(false)}>先不要</Button>
          </div>
        </div>
      ) : <Button loading={busy} onClick={() => (hasPlan ? setAsking(true) : read())}>{draft ? '重新讀取' : '從照片帶入收費方式'}</Button>}
      {busy && <p role="status" className="text-[14px] text-ink-2">正在讀取契約，大約要半分鐘…</p>}
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      {draft && (
        <div className="flex flex-col gap-2">
          <InlineAlert tone={draft.read.length ? 'success' : 'warning'} title={draft.read.length ? `從 ${draft.pages} 張照片帶入 ${draft.read.length} 項記錄` : '照片上並未讀取到收費數字'}>
            {draft.read.length ? draft.read.join('、') : '下方是範本的數字，請照紙本自己修改'}
          </InlineAlert>
          {draft.unread.length > 0 && draft.read.length > 0 && (
            <InlineAlert tone="warning" title="契約上找不到這幾項，先使用範本的數字">{draft.unread.join('、')}。請照紙本核對</InlineAlert>
          )}
          {draft.notes.length > 0 && (
            <InlineAlert tone="info" title="契約上還有這些條款，表格放不下">
              <ul className="list-disc pl-5">{draft.notes.map((n) => <li key={n}>{n}</li>)}</ul>
            </InlineAlert>
          )}
          <p className="text-[14px] text-ink-2">現在還沒儲存，請逐格核對，確認和紙本一樣，再按最下方的「儲存收費方式」</p>
        </div>
      )}
    </section>
  );
};
