import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SpeechTranscriber, cleanTranscript, normalizeAudioMime } from './gemini-transcription.provider';
import { mp4Faststart } from './mp4-faststart';

export const DEFAULT_TAIGI_MODEL = 'MediaTek-Research/Breeze-ASR-26';
/** Someone is waiting for the answer: past this the Mandarin model's words are used instead. */
const TIMEOUT_MS = 45_000;

/**
 * 台語 to text with a model such as Breeze-ASR-26, which writes what it hears in Mandarin characters.
 * No company offers it ready to call, so TAIGI_ASR_URL points at wherever it is hosted:
 * - a Hugging Face Inference Endpoint: the sound is the request body, the answer is { text };
 * - an address ending in /audio/transcriptions: the same form Whisper servers take.
 */
export class TaigiTranscriptionProvider implements SpeechTranscriber {
  private readonly logger = new Logger(TaigiTranscriptionProvider.name);
  private readonly url: string;
  private readonly token: string;
  private readonly model: string;

  constructor(config: ConfigService, private readonly fetchImpl: typeof fetch = fetch) {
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
    const res = await this.fetchImpl(this.url, { method: 'POST', headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`Taigi transcription failed: HTTP ${res.status}`);
    const raw = (await res.json()) as any;
    // Never log the words themselves.
    const text = cleanTranscript(String((Array.isArray(raw) ? raw[0]?.text : raw?.text) || ''));
    this.logger.log(`transcribed ${audio.length} bytes in ${Date.now() - started}ms (${text.length} chars)`);
    return text;
  }
}
