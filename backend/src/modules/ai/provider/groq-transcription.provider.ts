import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SpeechTranscriber, cleanTranscript, normalizeAudioMime } from './gemini-transcription.provider';

export const DEFAULT_GROQ_TRANSCRIBE_MODEL = 'whisper-large-v3';
const GROQ_TRANSCRIBE_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';

/**
 * Whisper reads this as earlier speech: it steers the script (繁體) and the vocabulary. It holds no times
 * or amounts, because on a silent clip Whisper can repeat its prompt, and that must not read as a record.
 */
export const WHISPER_PROMPT = '以下是保母和家長說的寶寶照護紀錄，用繁體中文。';
/** What Whisper says when it hears only its prompt or nothing: treated as silence. */
const ECHOES = [WHISPER_PROMPT.replace(/[，。]/g, ''), '字幕由amaraorg社群提供', '請不吝點贊訂閱轉發打賞支持明鏡與點點欄目'];

const EXT: Record<string, string> = { 'audio/mp4': 'm4a', 'audio/aac': 'm4a', 'audio/mpeg': 'mp3', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/wav': 'wav' };

/** Voice notes to text with Whisper on Groq. */
export class GroqTranscriptionProvider implements SpeechTranscriber {
  private readonly logger = new Logger(GroqTranscriptionProvider.name);
  private readonly key: string;
  private readonly model: string;

  constructor(config: ConfigService, private readonly fetchImpl: typeof fetch = fetch) {
    const key = (config.get<string>('GROQ_API_KEY') || '').trim();
    this.key = key.startsWith('your_') ? '' : key;
    this.model = (config.get<string>('GROQ_TRANSCRIBE_MODEL') || DEFAULT_GROQ_TRANSCRIBE_MODEL).trim();
  }

  isConfigured() { return Boolean(this.key); }

  async transcribe(audio: Buffer, mimeType: string): Promise<string> {
    return (await this.hear(audio, mimeType)).text;
  }

  async hear(audio: Buffer, mimeType: string): Promise<{ text: string; confidence: number | null }> {
    if (!this.key) throw new Error('GROQ_API_KEY is not configured');
    const mime = normalizeAudioMime(mimeType);
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(audio)], { type: mime }), `voice.${EXT[mime] || 'm4a'}`);
    form.append('model', this.model);
    form.append('language', 'zh');
    form.append('prompt', WHISPER_PROMPT);
    form.append('response_format', 'verbose_json');
    form.append('temperature', '0');
    const started = Date.now();
    let res: Response | null = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      res = await this.fetchImpl(GROQ_TRANSCRIBE_URL, { method: 'POST', headers: { Authorization: `Bearer ${this.key}` }, body: form, signal: AbortSignal.timeout(60_000) });
      if (res.status !== 429 && res.status < 500) break;
      if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 1000));
    }
    if (!res!.ok) throw new Error(`Groq transcription failed: HTTP ${res!.status}`);
    const body = (await res!.json()) as { text?: string; segments?: Array<{ avg_logprob?: number }> };
    // Never log the words themselves.
    let text = cleanTranscript(body.text || '');
    const bare = text.replace(/[\s，。,.!！?？「」]/g, '').toLowerCase();
    if (ECHOES.some((e) => bare === e.toLowerCase().replace(/[.\s]/g, ''))) text = '';
    this.logger.log(`transcribed ${audio.length} bytes in ${Date.now() - started}ms (${text.length} chars)`);
    const doubts = (body.segments || []).map((g) => g.avg_logprob).filter((n): n is number => typeof n === 'number');
    return { text, confidence: doubts.length ? doubts.reduce((a, n) => a + n, 0) / doubts.length : null };
  }
}
