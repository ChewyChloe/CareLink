import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { Button, Checkbox, InlineAlert } from '../../components/ui';
import { api } from '../../lib/api';

/** Asked once, before anything else, and again when the terms or the privacy notice change. */
export function AgreementScreen() {
  const { refreshMe } = useAuth();
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function agree() {
    setBusy(true); setError('');
    try { await api('/api/privacy/agree', { method: 'POST' }); await refreshMe(); }
    catch { setError('沒有送出，請確認網路後再按一次'); }
    finally { setBusy(false); }
  }

  return (
    <main className="min-h-screen bg-paper flex items-center justify-center px-8">
      <div className="w-full max-w-sm flex flex-col gap-3 text-[16px] leading-7 text-ink-2">
        <p className="text-[26px] leading-9 text-ink">CareLink</p>
        <p className="text-[15px] text-ink-3 pb-4 mb-1 border-b border-rule">托育聯絡簿</p>
        <h1 className="text-[20px] text-ink font-heavy">開始使用前</h1>
        <p>CareLink 會保存你和寶寶的照護紀錄，只給照顧這位寶寶的保母和家長看。請先閱讀：</p>
        <p className="flex gap-4">
          <Link to="/privacy" className="text-accent font-heavy">隱私權政策</Link>
          <Link to="/terms" className="text-accent font-heavy">服務條款</Link>
        </p>
        <Checkbox checked={checked} onChange={setChecked} className="mt-2">我已閱讀並同意隱私權政策與服務條款</Checkbox>
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
        <Button size="lg" block disabled={!checked} loading={busy} onClick={agree} className="mt-2">同意並開始</Button>
      </div>
    </main>
  );
}
