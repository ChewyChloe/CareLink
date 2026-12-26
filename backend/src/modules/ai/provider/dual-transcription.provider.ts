import { Logger } from '@nestjs/common';
import { CARE_PHRASES, PhraseType, phraseRegex, TAIGI_HINT } from '../care-phrases';
import { numbersApart } from '../spoken-numbers';
import { Heard, ListenOptions, SpeechTranscriber } from './gemini-transcription.provider';

/** Whisper's own doubt about a clip; below this the words are often made up. */
const UNSURE = -0.7;
/** How long someone watching the app waits for the 台語 model once Whisper has words that look right. */
const GRACE_MS = 12_000;
/** The same when Whisper's words look wrong, or it has none. */
const DOUBTFUL_MS = 45_000;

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
  // Both read as a record. Whisper writes 台語 as a likely 華語 sentence (37.8 度 became 37 度半), and
  // in our test of 台語 clips the 台語 model was right each time only one of them was.
  if (t >= 2) return 'taigi';
  return mandarinUnsure || TAIGI_HINT.test(mandarin) ? 'taigi' : 'mandarin';
}

/**
 * Two models for the way caregivers talk: Whisper for 華語 and a 台語 model beside it.
 * `always` (the default) asks both every time, because a wrong number in a good-looking sentence can
 * only be seen by comparing. `auto` asks the 台語 model only when Whisper's words look wrong (it is
 * unsure, hears 台語 words, or hears nothing about care): cheaper, and it misses those.
 * If one model fails the other one's words are used.
 */
export class DualTranscriptionProvider implements SpeechTranscriber {
  private readonly logger = new Logger(DualTranscriptionProvider.name);

  constructor(private readonly mandarin: SpeechTranscriber, private readonly taigi: SpeechTranscriber, private readonly mode: 'auto' | 'always' = 'always', private readonly graceMs = GRACE_MS) {}

  isConfigured() { return this.mandarin.isConfigured() || this.taigi.isConfigured(); }

  private async hearMandarin(audio: Buffer, mime: string): Promise<{ text: string; confidence: number | null }> {
    if (this.mandarin.hear) return this.mandarin.hear(audio, mime);
    return { text: await this.mandarin.transcribe(audio, mime), confidence: null };
  }

  async transcribe(audio: Buffer, mimeType: string): Promise<string> { return (await this.listen(audio, mimeType)).text; }

  async listen(audio: Buffer, mimeType: string, opts: ListenOptions = {}): Promise<Heard> {
    const only = (text: string): Heard => ({ text, numbersApart: null });
    if (!this.mandarin.isConfigured()) return only(await this.taigi.transcribe(audio, mimeType));
    const second = () => this.taigi.transcribe(audio, mimeType).catch((e: any) => {
      this.logger.warn(`台語 model not used: ${String(e?.message || e).slice(0, 120)}`);
      return '';
    });
    const wait = (words: Promise<string>, ms: number) => (opts.patient ? words : within(words, ms));
    const early = this.mode === 'always' ? second() : null;

    let first: { text: string; confidence: number | null };
    try {
      first = await this.hearMandarin(audio, mimeType);
    } catch (e) {
      const other = await wait(early || second(), DOUBTFUL_MS);
      if (other && !isLooping(other)) return only(other);
      throw e;
    }
    const unsure = first.confidence !== null && first.confidence < UNSURE;
    const doubtful = unsure || isLooping(first.text) || TAIGI_HINT.test(first.text) || careScore(first.text) < 2;
    if (!early && !doubtful) return only(first.text);

    const other = await wait(early || second(), doubtful ? DOUBTFUL_MS : this.graceMs);
    const route = pickTranscript(first.text, other, unsure);
    this.logger.log(`voice route: ${route}`);
    const [used, unused] = route === 'taigi' ? [other, first.text] : [first.text, other];
    // Words with neither care nor a number in them are noise, not a second opinion.
    const comparable = [used, unused].every((t) => careScore(t) > 0 && !isLooping(t));
    return { text: used, numbersApart: comparable ? numbersApart(used, unused) : null };
  }
}

/** The words if they come in time, else none. The request goes on, which also wakes a sleeping server. */
async function within(words: Promise<string>, ms: number): Promise<string> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<string>((done) => { timer = setTimeout(() => done(''), ms); });
  try { return await Promise.race([words, late]); } finally { clearTimeout(timer); }
}
