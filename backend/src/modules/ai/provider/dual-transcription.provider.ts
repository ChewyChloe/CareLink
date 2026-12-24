import { Logger } from '@nestjs/common';
import { CARE_PHRASES, PhraseType, phraseRegex, TAIGI_HINT } from '../care-phrases';
import { SpeechTranscriber } from './gemini-transcription.provider';

/** Whisper's own doubt about a clip; below this the words are often made up. */
const UNSURE = -0.7;

/** How much of a transcript reads as care: kinds of record named, and whether it has a number. */
export function careScore(text: string): number {
  const kinds = (Object.keys(CARE_PHRASES) as PhraseType[]).filter((t) => phraseRegex(t).test(text)).length;
  return kinds * 2 + (/[\d一二三四五六七八九十兩百半]/.test(text) ? 1 : 0);
}

/** A model that lost the thread says one thing over and over. */
export const isLooping = (text: string) => /(.{2,12}?)\1{4,}/.test(text.replace(/[\s，。,.]/g, ''));

export type VoiceRoute = 'mandarin' | 'taigi';

/** Which of the two transcripts to go on with. Pure, so the choice has a test. */
export function pickTranscript(mandarin: string, taigi: string, mandarinUnsure: boolean): VoiceRoute {
  if (!taigi || isLooping(taigi)) return 'mandarin';
  if (!mandarin || isLooping(mandarin)) return 'taigi';
  const m = careScore(mandarin);
  const t = careScore(taigi);
  if (t !== m) return t > m ? 'taigi' : 'mandarin';
  return mandarinUnsure || TAIGI_HINT.test(mandarin) ? 'taigi' : 'mandarin';
}

/**
 * Two models for the way caregivers talk: Whisper for 華語 and a 台語 model beside it.
 * `auto` asks the 台語 model only when Whisper's words look wrong (it is unsure, hears 台語 words, or
 * hears nothing about care), so plain 華語 stays as quick as before. `always` asks both every time.
 * If one model fails the other one's words are used.
 */
export class DualTranscriptionProvider implements SpeechTranscriber {
  private readonly logger = new Logger(DualTranscriptionProvider.name);

  constructor(private readonly mandarin: SpeechTranscriber, private readonly taigi: SpeechTranscriber, private readonly mode: 'auto' | 'always' = 'auto') {}

  isConfigured() { return this.mandarin.isConfigured() || this.taigi.isConfigured(); }

  private async hearMandarin(audio: Buffer, mime: string): Promise<{ text: string; confidence: number | null }> {
    if (this.mandarin.hear) return this.mandarin.hear(audio, mime);
    return { text: await this.mandarin.transcribe(audio, mime), confidence: null };
  }

  async transcribe(audio: Buffer, mimeType: string): Promise<string> {
    if (!this.mandarin.isConfigured()) return this.taigi.transcribe(audio, mimeType);
    const second = () => this.taigi.transcribe(audio, mimeType).catch((e: any) => {
      this.logger.warn(`台語 model not used: ${String(e?.message || e).slice(0, 120)}`);
      return '';
    });
    const early = this.mode === 'always' ? second() : null;

    let first: { text: string; confidence: number | null };
    try {
      first = await this.hearMandarin(audio, mimeType);
    } catch (e) {
      const other = await (early || second());
      if (other && !isLooping(other)) return other;
      throw e;
    }
    const unsure = first.confidence !== null && first.confidence < UNSURE;
    const doubtful = unsure || isLooping(first.text) || TAIGI_HINT.test(first.text) || careScore(first.text) < 2;
    if (!early && !doubtful) return first.text;

    const other = await (early || second());
    const route = pickTranscript(first.text, other, unsure);
    this.logger.log(`voice route: ${route}`);
    return route === 'taigi' ? other : first.text;
  }
}
