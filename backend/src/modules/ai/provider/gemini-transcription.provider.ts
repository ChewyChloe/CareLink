import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleGenAI } from '@google/genai';
import { DEFAULT_GEMINI_MODEL } from '../prompts/care-extraction.prompt';

/** Turns a short voice note into text, so it can go through the same extraction as a typed message. */
import { NumbersApart } from '../spoken-numbers';

export interface SpeechTranscriber {
  isConfigured(): boolean;
  transcribe(audio: Buffer, mimeType: string): Promise<string>;
  /** The same, with how sure the model is (average log probability) when it says. */
  hear?(audio: Buffer, mimeType: string): Promise<{ text: string; confidence: number | null }>;
  /** The same from more than one model: also says when they heard different numbers. */
  listen?(audio: Buffer, mimeType: string, opts?: ListenOptions): Promise<Heard>;
}

export interface ListenOptions { /** Nobody is looking at a spinner (a LINE voice note), so a sleeping 台語 server may wake up first. */ patient?: boolean }

export interface Heard {
  text: string;
  /** Numbers only one model heard: a person should look before this is saved. */
  numbersApart: NumbersApart | null;
}

export const TRANSCRIPTION_PROMPT = [
  '這是一位保母或家長錄的語音，內容是寶寶今天的照護紀錄（喝奶、睡覺、吃飯、尿布、接送等）。',
  '請把聽到的話逐字寫成繁體中文，時間和數字用阿拉伯數字（例如 11:40、150）。',
  '只輸出聽到的內容，不要加說明、引號或標題。沒有說話或完全聽不清楚時，輸出空白。',
].join('\n');

/** Accepted voice formats: LINE sends m4a; browsers record webm, ogg or mp4. */
export const AUDIO_MIME_TYPES = ['audio/m4a', 'audio/x-m4a', 'audio/mp4', 'audio/aac', 'audio/mpeg', 'audio/webm', 'audio/ogg', 'audio/wav', 'audio/x-wav'];
export const MAX_AUDIO_BYTES = 8 * 1024 * 1024;

/** Gemini listens to the audio directly; no separate speech service is needed. */
@Injectable()
export class GeminiTranscriptionProvider implements SpeechTranscriber {
  private readonly logger = new Logger(GeminiTranscriptionProvider.name);
  private readonly client: GoogleGenAI | null = null;
  private readonly model: string;

  constructor(config: ConfigService) {
    const key = (config.get<string>('GEMINI_API_KEY') || '').trim();
    this.model = (config.get<string>('GEMINI_MODEL') || DEFAULT_GEMINI_MODEL).trim();
    if (key && !key.startsWith('your_')) this.client = new GoogleGenAI({ apiKey: key });
  }

  isConfigured() { return Boolean(this.client); }

  async transcribe(audio: Buffer, mimeType: string): Promise<string> {
    if (!this.client) throw new Error('GEMINI_API_KEY is not configured');
    const started = Date.now();
    const res = await this.client.models.generateContent({
      model: this.model,
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: normalizeAudioMime(mimeType), data: audio.toString('base64') } }, { text: '請轉成文字。' }] }],
      config: { systemInstruction: TRANSCRIPTION_PROMPT, temperature: 0 },
    });
    // Never log the words themselves.
    const text = cleanTranscript(res.text || '');
    this.logger.log(`transcribed ${audio.length} bytes in ${Date.now() - started}ms (${text.length} chars)`);
    return text;
  }
}

/** Gemini knows m4a as audio/mp4 and browser recordings may carry a codec suffix. */
export function normalizeAudioMime(mime: string) {
  const base = (mime || '').split(';')[0].trim().toLowerCase();
  if (base === 'audio/m4a' || base === 'audio/x-m4a') return 'audio/mp4';
  if (base === 'audio/x-wav') return 'audio/wav';
  return base || 'audio/mp4';
}

export function cleanTranscript(raw: string) {
  return raw.trim().replace(/^["「『]+|["」』]+$/g, '').replace(/\s+/g, ' ').trim().slice(0, 2000);
}
