import { phraseRegex } from './care-phrases';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CareExtractionProvider, CareExtractionResult } from './provider/care-extraction-provider.interface';
import { GeminiCareExtractionProvider } from './provider/gemini-care-extraction.provider';
import { ClaudeCareExtractionProvider } from './provider/claude-care-extraction.provider';
import { GroqTranscriptionProvider } from './provider/groq-transcription.provider';
import { TaigiTranscriptionProvider } from './provider/taigi-transcription.provider';
import { DualTranscriptionProvider } from './provider/dual-transcription.provider';
import { MockCareExtractionProvider } from './provider/mock-care-extraction.provider';
import { AiInputSanitizer, AuthorizedChildCandidate } from './sanitizer/ai-input-sanitizer';
import { DEFAULT_GEMINI_MODEL } from './prompts/care-extraction.prompt';
import { Heard, ListenOptions, GeminiTranscriptionProvider, MAX_AUDIO_BYTES, SpeechTranscriber } from './provider/gemini-transcription.provider';

/** Voice notes need a speech model; without one only typed messages work. */
export class TranscriptionUnavailableError extends Error {
  constructor() { super('TRANSCRIPTION_UNAVAILABLE'); }
}

export interface ExtractOptions {
  text: string;
  authorizedChildren?: AuthorizedChildCandidate[];
  referenceDate?: string;
  messageSentAt?: Date;
  forceProvider?: AiProviderName;
}

export type AiProviderName = 'claude' | 'gemini' | 'mock';

export interface ExtractResultWithSanitization extends CareExtractionResult {
  tokenToChildIdMap: Record<string, string>;
  childIdToTokenMap: Record<string, string>;
  availableTokens: string[];
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private readonly geminiProvider: GeminiCareExtractionProvider;
  private readonly claudeProvider: ClaudeCareExtractionProvider;
  private readonly mockProvider: MockCareExtractionProvider;
  private readonly hasGeminiKey: boolean;
  /** Which model turns text into records when nothing forces one. */
  readonly textProvider: AiProviderName;
  /** Tests swap in a fake here. */
  transcriber: SpeechTranscriber;
  private readonly voiceName: string;

  constructor(private readonly configService: ConfigService) {
    this.geminiProvider = new GeminiCareExtractionProvider(configService);
    this.claudeProvider = new ClaudeCareExtractionProvider(configService);
    this.mockProvider = new MockCareExtractionProvider();

    const apiKey = this.configService.get<string>('GEMINI_API_KEY') || '';
    this.hasGeminiKey = Boolean(apiKey.trim() && !apiKey.startsWith('your_'));
    this.textProvider = pickTextProvider(this.configService.get<string>('AI_PROVIDER'), this.claudeProvider.isConfigured(), this.hasGeminiKey);
    // Claude does not take audio: voice goes to Whisper on Groq when it has a key, else Gemini.
    const groq = new GroqTranscriptionProvider(configService);
    const mandarin: SpeechTranscriber = groq.isConfigured() ? groq : new GeminiTranscriptionProvider(configService);
    const taigi = new TaigiTranscriptionProvider(configService);
    const mode = (this.configService.get<string>('TAIGI_ASR_ROUTING') || '').trim().toLowerCase() === 'auto' ? 'auto' : 'always';
    this.transcriber = taigi.isConfigured() ? new DualTranscriptionProvider(mandarin, taigi, mode) : mandarin;
    this.voiceName = [mandarin.isConfigured() ? (groq.isConfigured() ? 'groq' : 'gemini') : '', taigi.isConfigured() ? 'taigi' : ''].filter(Boolean).join('+') || 'none';
  }

  /**
   * Sanitizes input, pseudonymizes child identities, and executes care event extraction.
   *
   * @audit Strict Privacy Rule:
   *        Never logs raw user messages, prompt contents, or model outputs containing user content.
   */
  async extractCareEvents(options: ExtractOptions): Promise<ExtractResultWithSanitization> {
    const referenceDate = options.referenceDate || new Date().toISOString().split('T')[0];
    const messageSentAt = options.messageSentAt || new Date();

    // 1. Sanitize & Minimization
    const sanitized = AiInputSanitizer.sanitize({
      text: options.text,
      authorizedChildren: options.authorizedChildren,
    });

    // 2. Select Provider
    let provider: CareExtractionProvider;
    const which = options.forceProvider || this.textProvider;
    provider = which === 'claude' ? this.claudeProvider : which === 'gemini' ? this.geminiProvider : this.mockProvider;

    // 3. Execute Extraction
    const input = {
      sanitizedText: sanitized.sanitizedText,
      availableChildrenTokens: sanitized.availableTokens,
      referenceDate,
      messageSentAt,
    };
    let extractionResult: CareExtractionResult;
    try {
      extractionResult = await provider.extract(input);
    } catch (err: any) {
      // A wrong key, an account without credit or a request the model refuses will not get better
      // on retry: say so in the logs and fall back to the offline rules, so the caregiver still
      // gets a card to check. Busy or broken servers are retried by the job instead.
      if (provider === this.mockProvider || !isPermanentAiError(err)) throw err;
      this.logger.error(`${which} extraction failed, using the offline rules instead: ${describeAiError(err)}`);
      extractionResult = await this.mockProvider.extract(input);
    }

    const unsupported = extractionResult.output.unsupported || [];
    for (const [pattern, type] of [
      [phraseRegex('DIAPER'), 'DIAPER'], [phraseRegex('TEMPERATURE'), 'TEMPERATURE'], [phraseRegex('MEDICATION'), 'MEDICATION'],
      [phraseRegex('HYGIENE'), 'HYGIENE'], [phraseRegex('GROWTH_MEASUREMENT'), 'GROWTH_MEASUREMENT'], [phraseRegex('BOWEL_MOVEMENT'), 'BOWEL_MOVEMENT'],
      [phraseRegex('HEALTH'), 'HEALTH'],
    ] as Array<[RegExp, string]>) {
      // A type the AI already turned into a record card is not also asked for by hand.
      if (extractionResult.output.events.some(e => e.event_type === type || (type === 'BOWEL_MOVEMENT' && e.event_type === 'DIAPER'))) continue;
      if (pattern.test(options.text) && !unsupported.some(item => item.event_type === type)) unsupported.push({ reason: 'requires_manual_entry', event_type: type });
    }
    if (unsupported.length) { extractionResult.output.unsupported = unsupported; extractionResult.output.requires_user_input = true; }
    if (!extractionResult.output.events.length && !extractionResult.output.supply_needs?.length) {
      extractionResult.output.unsupported = unsupported.length ? unsupported : [{ reason: 'requires_manual_entry', event_type: 'UNRECOGNIZED' }];
      extractionResult.output.requires_user_input = true;
    }
    if (unsupported.some(item => item.event_type === 'MEDICATION') || extractionResult.output.events.some(e => e.event_type === 'MEDICATION')) {
      extractionResult.output.events = extractionResult.output.events.filter(e => !(e.event_type === 'FEED' && (e.payload.feed_type === 'MEDICINE' || /藥|糖漿|medicine/i.test(e.source_span))));
    }
    // 4. Safe Logging (Compliant with Privacy Rule)
    this.logger.log({
      msg: 'Care extraction completed',
      modelId: extractionResult.modelId,
      promptVersion: extractionResult.promptVersion,
      schemaVersion: extractionResult.schemaVersion,
      latencyMs: extractionResult.latencyMs,
      eventCount: extractionResult.output.events.length,
      supplyNeedCount: extractionResult.output.supply_needs?.length || 0,
      requiresUserInput: extractionResult.output.requires_user_input,
    });

    return {
      ...extractionResult,
      tokenToChildIdMap: sanitized.tokenToChildIdMap,
      childIdToTokenMap: sanitized.childIdToTokenMap,
      availableTokens: sanitized.availableTokens,
    };
  }

  canTranscribe() { return this.transcriber.isConfigured(); }

  /** A voice note as text. Throws TranscriptionUnavailableError when no speech model is set up. */
  async transcribeAudio(audio: Buffer, mimeType: string, opts: ListenOptions = {}): Promise<Heard> {
    if (!this.transcriber.isConfigured()) throw new TranscriptionUnavailableError();
    if (!audio.length || audio.length > MAX_AUDIO_BYTES) throw new Error('AUDIO_SIZE_INVALID');
    if (this.transcriber.listen) return this.transcriber.listen(audio, mimeType, opts);
    return { text: await this.transcriber.transcribe(audio, mimeType), numbersApart: null };
  }

  getGeminiStatus(): { configured: boolean; model: string; verificationStatus: string; textProvider: AiProviderName; claudeModel: string; voice: string } {
    const configuredModel = this.configService.get<string>('GEMINI_MODEL') || DEFAULT_GEMINI_MODEL;
    return {
      textProvider: this.textProvider,
      claudeModel: this.claudeProvider.model,
      voice: this.voiceName,
      configured: this.hasGeminiKey,
      model: configuredModel.trim(),
      verificationStatus: this.hasGeminiKey
        ? 'LIVE_GEMINI_VERIFICATION_PENDING'
        : 'LIVE_GEMINI_VERIFICATION_PENDING',
    };
  }
}

/** AI_PROVIDER wins when its key is there; otherwise Claude, then Gemini, then the offline rules. */
export function pickTextProvider(wanted: string | undefined, hasClaude: boolean, hasGemini: boolean): AiProviderName {
  const w = (wanted || '').trim().toLowerCase();
  if (w === 'mock') return 'mock';
  if (w === 'claude' && hasClaude) return 'claude';
  if (w === 'gemini' && hasGemini) return 'gemini';
  return hasClaude ? 'claude' : hasGemini ? 'gemini' : 'mock';
}

/** HTTP status of an SDK error, if any. */
function aiErrorStatus(err: any): number | undefined {
  const st = err?.status ?? err?.response?.status;
  return typeof st === 'number' ? st : undefined;
}

/** Errors that a retry will not fix: bad requests, keys, billing, unknown model, or an unusable answer. */
export function isPermanentAiError(err: any): boolean {
  const st = aiErrorStatus(err);
  if (st !== undefined) return st >= 400 && st < 500 && st !== 408 && st !== 409 && st !== 429;
  return /not configured|declined|not valid JSON|schema validation|cut off/i.test(String(err?.message || ''));
}

/** A short, content-free description of an AI error for the logs (API errors never echo the message). */
export function describeAiError(err: any): string {
  const st = aiErrorStatus(err);
  const type = err?.error?.error?.type || err?.error?.type || err?.name || 'Error';
  const msg = String(err?.error?.error?.message || err?.message || '').replace(/\s+/g, ' ').slice(0, 200);
  return `${st ? `HTTP ${st} ` : ''}${type}: ${msg}`;
}
