import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SpeechTranscriber, cleanTranscript, normalizeAudioMime } from './gemini-transcription.provider';
import { mp4Faststart } from './mp4-faststart';

export const DEFAULT_TAIGI_MODEL = 'MediaTek-Research/Breeze-ASR-26';
/** Long enough for a sleeping server to start; whoever is waiting in the app gives up sooner (see DualTranscriptionProvider). */
const TIMEOUT_MS = 90_000;
/** A server that is still waking up answers 503 at once: ask again after this. */
const WAKING_MS = 3_000;

/**
 * 台語 to text with a model such as Breeze-ASR-26, which writes what it hears in Mandarin characters.
 * No company offers it ready to call, so TAIGI_ASR_URL points at wherever it is hosted:
 * - a Hugging Face Inference Endpoint: the sound is the request body, the answer is { text };
 * - an address ending in /audio/transcriptions: the same form Whisper servers take (asr-service/modal_app.py is one).
 */
export class TaigiTranscriptionProvider implements SpeechTranscriber {
  private readonly logger = new Logger(TaigiTranscriptionProvider.name);
  private readonly url: string;
  private readonly token: string;
  private readonly model: string;

  constructor(config: ConfigService, private readonly fetchImpl: typeof fetch = fetch, private readonly wakingMs = WAKING_MS) {
    const url = (config.get<string>('TAIGI_ASR_URL') || '').trim();
    // Voices of children's homes never go over an open connection.
    this.url = /^https:\/\//.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(url) ? url : '';
    if (url && !this.url) this.logger.error('TAIGI_ASR_URL must start with https://, so 台語 is off');
    this.token = (config.get<string>('TAIGI_ASR_TOKEN') || '').trim();
    this.model = (config.get<string>('TAIGI_ASR_MODEL') || DEFAULT_TAIGI_MODEL).trim();
  }

  isConfigured() { return Boolean(this.url); }

  async transcribe(audio: Buffer, mimeType: string): Promise<string> {
    if (!this.url) throw new Error('TAIGI_ASR_URL is not configured');
    const mime = normalizeAudioMime(mimeType);
    const sound = mime === 'audio/mp4' ? mp4Faststart(audio) : audio;
    const headers: Record<string, string> = { Accept: 'application/json', ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}) };
    let body: any;
    if (/\/audio\/transcriptions\/?$/.test(new URL(this.url).pathname)) {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(sound)], { type: mime }), mime === 'audio/mp4' ? 'voice.m4a' : `voice.${mime.split('/')[1] || 'wav'}`);
      form.append('model', this.model);
      form.append('response_format', 'json');
      body = form;
    } else {
      headers['Content-Type'] = mime === 'audio/mp4' ? 'audio/m4a' : mime;
      body = new Uint8Array(sound);
    }
    const started = Date.now();
    const ask = () => this.fetchImpl(this.url, { method: 'POST', headers, body, signal: AbortSignal.timeout(Math.max(1, started + TIMEOUT_MS - Date.now())) });
    let res = await ask();
    while (res.status === 503 && Date.now() - started + this.wakingMs < TIMEOUT_MS) {
      await new Promise((r) => setTimeout(r, this.wakingMs));
      res = await ask();
    }
    if (!res.ok) throw new Error(`Taigi transcription failed: HTTP ${res.status}`);
    const raw = (await res.json()) as any;
    // Never log the words themselves.
    const text = cleanTranscript(String((Array.isArray(raw) ? raw[0]?.text : raw?.text) || ''));
    this.logger.log(`transcribed ${audio.length} bytes in ${Date.now() - started}ms (${text.length} chars)`);
    return text;
  }
}
