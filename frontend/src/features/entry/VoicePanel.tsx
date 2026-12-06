import React, { useState } from 'react';
import { Button, CareIcon, InlineAlert, TextInput } from '../../components/ui';
import { api } from '../../lib/api';
import { cx } from '../../lib/cx';
import type { AiFillResult } from './AiFillSheet';
import { fileNameFor, useVoiceRecorder } from './useVoiceRecorder';

const secs = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

/**
 * 用說的也可以: hold the button and talk, or type a sentence. Either goes to the AI, which fills
 * in records for the caregiver to check (nothing is saved without them).
 */
export const VoicePanel: React.FC<{ childId: string; onResult: (r: AiFillResult) => void }> = ({ childId, onResult }) => {
  const voice = useVoiceRecorder();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [hint, setHint] = useState('');

  async function send(body: FormData | { text: string }) {
    setBusy(true); setError('');
    try {
      const res = await api<AiFillResult>(`/api/children/${childId}/ai-fill`, { method: 'POST', body });
      onResult({ ...res, fromVoice: body instanceof FormData });
      setText('');
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(false); }
  }

  const begin = (e: React.PointerEvent) => {
    if (busy) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    setHint(''); setError('');
    voice.start();
  };
  const end = async () => {
    if (voice.state !== 'recording' && voice.state !== 'starting') return;
    const blob = await voice.stop();
    if (!blob) { setHint('要按住不放，說完再放開'); return; }
    const form = new FormData();
    form.append('audio', blob, fileNameFor(blob));
    send(form);
  };

  const recording = voice.state === 'recording';
  const cannot = voice.state === 'unsupported' || voice.state === 'denied';
  return (
    <section aria-labelledby="voice-heading" className="rounded-card bg-ok-soft px-5 py-4 flex flex-col gap-3">
      <h2 id="voice-heading" className="text-[20px] text-ink font-heavy">用說的也可以</h2>
      <p className="self-start bg-paper-raised rounded-[20px] px-4 py-2.5 text-[16px] text-ink">「十點半喝奶 150，十一點睡著」</p>

      {!cannot && (
        <button
          type="button"
          onPointerDown={begin}
          onPointerUp={end}
          onPointerCancel={end}
          onContextMenu={(e) => e.preventDefault()}
          disabled={busy}
          aria-label={recording ? '放開就送出' : '按住說話'}
          className={cx(
            'h-16 rounded-full font-heavy text-[20px] inline-flex items-center justify-center gap-2 select-none touch-none',
            'focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink transition-colors',
            recording ? 'bg-dot-orange text-paper-raised' : 'bg-sun text-ink active:bg-sun-mid',
            busy && 'opacity-70',
          )}
        >
          <CareIcon name="microphone" size={44} />
          {busy ? '整理中…' : recording ? `放開就送出・${secs(voice.elapsed)}` : voice.state === 'starting' ? '準備錄音…' : '按住說話'}
        </button>
      )}
      {cannot && (
        <p className="text-[15px] leading-6 text-ink-2">
          {voice.state === 'denied' ? '沒有麥克風權限，請到手機設定允許 LINE 使用麥克風，或先用打字。' : '這裡不能錄音，可以打字，或在 LINE 聊天室直接傳語音給 CareLink。'}
        </p>
      )}
      {hint && <p role="status" className="text-[15px] text-ink-2 text-center">{hint}</p>}

      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send({ text: text.trim() }); }}>
        <TextInput
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={500}
          placeholder="或打字：十點喝奶120"
          aria-label="用打字記錄"
          className="flex-1 bg-paper-raised"
        />
        <Button type="submit" variant="tonal" disabled={busy || !text.trim()} className="shrink-0 h-12">整理</Button>
      </form>
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      <p className="text-[13px] leading-5 text-ink-2">也可以在 LINE 傳文字或語音給 CareLink。AI 只會幫你填好，存檔前都會讓你確認。</p>
    </section>
  );
};
