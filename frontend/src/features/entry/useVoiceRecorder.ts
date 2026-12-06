import { useCallback, useEffect, useRef, useState } from 'react';

/** Longest voice note: the backend refuses longer ones. */
export const MAX_RECORDING_MS = 3 * 60 * 1000;
const TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'];

export type RecorderState = 'idle' | 'starting' | 'recording' | 'unsupported' | 'denied';

/**
 * Hold-to-talk recording with MediaRecorder. `stop()` resolves with the recording, or null when
 * it was too short to hold anything (a tap instead of a hold).
 */
export function useVoiceRecorder() {
  const [state, setState] = useState<RecorderState>(() => (canRecord() ? 'idle' : 'unsupported'));
  const [elapsed, setElapsed] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const started = useRef(0);
  const ticker = useRef<number | undefined>();
  const done = useRef<((b: Blob | null) => void) | null>(null);
  const cut = useRef<number | undefined>();

  const release = useCallback(() => {
    window.clearInterval(ticker.current);
    window.clearTimeout(cut.current);
    rec.current?.stream.getTracks().forEach((t) => t.stop());
    rec.current = null;
  }, []);

  useEffect(() => release, [release]);

  const start = useCallback(async () => {
    if (state === 'unsupported' || rec.current) return;
    setState('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported?.(t));
      const r = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
      r.onstop = () => {
        const ms = Date.now() - started.current;
        const blob = new Blob(chunks.current, { type: r.mimeType || mimeType || 'audio/webm' });
        release();
        setState('idle');
        setElapsed(0);
        done.current?.(ms < 600 || !blob.size ? null : blob);
        done.current = null;
      };
      rec.current = r;
      started.current = Date.now();
      r.start(250);
      setState('recording');
      ticker.current = window.setInterval(() => setElapsed(Date.now() - started.current), 250);
      cut.current = window.setTimeout(() => { if (r.state === 'recording') r.stop(); }, MAX_RECORDING_MS);
    } catch (e) {
      release();
      setState((e as DOMException)?.name === 'NotAllowedError' ? 'denied' : 'unsupported');
    }
  }, [state, release]);

  /** Ends the recording; resolves with it once the last chunk is in. */
  const stop = useCallback(() => new Promise<Blob | null>((resolve) => {
    const r = rec.current;
    if (!r || r.state !== 'recording') { resolve(null); return; }
    done.current = resolve;
    r.stop();
  }), []);

  return { state, elapsed, start, stop };
}

function canRecord() {
  return typeof window !== 'undefined' && typeof window.MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
}

export const fileNameFor = (blob: Blob) => (blob.type.includes('mp4') ? 'voice.m4a' : blob.type.includes('ogg') ? 'voice.ogg' : 'voice.webm');
