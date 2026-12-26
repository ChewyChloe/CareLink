import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { BottomSheet, Button, useToast } from './ui';
import { discardPending, flushPending, retryPending, usePendingRecords } from '../lib/outbox';

const hm = (iso: string) => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

function useOnline() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

/**
 * The line at the top about the connection: no signal, records kept on the phone and being sent,
 * or records the server would not take (each can be tried again or deleted).
 */
export const ConnectionBar: React.FC = () => {
  const { user } = useAuth();
  const toast = useToast();
  const online = useOnline();
  const all = usePendingRecords();
  const mine = all.filter((p) => p.userId === user?.id);
  const waiting = mine.filter((p) => !p.error);
  const failed = mine.filter((p) => p.error);
  const [sending, setSending] = useState(false);
  const [open, setOpen] = useState(false);

  const flush = useCallback(async () => {
    if (!user?.id) return;
    setSending(true);
    try {
      const r = await flushPending(user.id);
      if (r.sent) toast(`已送出 ${r.sent} 筆沒網路時記錄的內容`);
      if (r.failed) toast(`${r.failed} 筆紀錄沒有送出成功，請看上方說明`, 'error');
    } finally { setSending(false); }
  }, [user?.id, toast]);

  // Send when the app opens, when the connection comes back, when LINE comes to the front, and every
  // 20 seconds while something waits.
  useEffect(() => {
    if (!user?.id) return;
    void flush();
    const visible = () => { if (document.visibilityState === 'visible') void flush(); };
    window.addEventListener('online', flush);
    document.addEventListener('visibilitychange', visible);
    return () => { window.removeEventListener('online', flush); document.removeEventListener('visibilitychange', visible); };
  }, [user?.id, flush]);
  useEffect(() => {
    if (!waiting.length || !online) return;
    const t = window.setInterval(() => void flush(), 20_000);
    return () => window.clearInterval(t);
  }, [waiting.length, online, flush]);

  let text = '';
  if (!online) text = waiting.length ? `沒有網路・${waiting.length} 筆紀錄先儲存在手機，有網路會自動送出` : '沒有網路・畫面是上次載入的內容，新紀錄會先儲存在手機';
  else if (sending && waiting.length) text = `正在送出 ${waiting.length} 筆紀錄…`;
  else if (waiting.length) text = `${waiting.length} 筆紀錄等待送出`;
  else if (failed.length) text = `${failed.length} 筆紀錄沒有送出成功`;

  return (
    <>
      {text && (
        <div role="status" className="fixed top-0 inset-x-0 z-[70] pt-safe bg-sun-soft border-b border-rule text-ink">
          <div className="max-w-2xl mx-auto px-4 py-2 flex items-center gap-3 text-[15px] leading-6">
            <span aria-hidden className={'w-2.5 h-2.5 rounded-full shrink-0 ' + (online ? 'bg-dot-green' : 'bg-dot-orange')} />
            <p className="flex-1">{text}</p>
            {online && waiting.length > 0 && !sending && <Button size="sm" variant="tonal" onClick={() => void flush()}>立即送出</Button>}
            {failed.length > 0 && <Button size="sm" variant="tonal" onClick={() => setOpen(true)}>查看</Button>}
          </div>
        </div>
      )}
      <BottomSheet open={open && failed.length > 0} onClose={() => setOpen(false)} title="沒有送出成功的紀錄">
        <ul className="flex flex-col gap-3">
          {failed.map((p) => (
            <li key={p.id} className="rounded-[20px] bg-paper-raised border border-rule px-4 py-3 flex flex-col gap-2">
              <p className="text-[17px] text-ink">{p.childName}・{p.label}<span className="text-[14px] text-ink-2">（{hm(p.createdAt)} 記的）</span></p>
              <p className="text-[14px] text-error">{p.error}</p>
              <div className="grid grid-cols-2 gap-2">
                <Button size="sm" variant="tonal" onClick={() => user?.id && void retryPending(p.id, user.id)}>再試一次</Button>
                <Button size="sm" variant="tonal" onClick={() => discardPending(p.id)}>刪除這筆</Button>
              </div>
            </li>
          ))}
        </ul>
      </BottomSheet>
    </>
  );
};
