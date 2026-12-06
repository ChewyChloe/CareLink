import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CareExtractionProvider, CareExtractionResult } from './provider/care-extraction-provider.interface';
import { GeminiCareExtractionProvider } from './provider/gemini-care-extraction.provider';
import { ClaudeCareExtractionProvider } from './provider/claude-care-extraction.provider';
import { GroqTranscriptionProvider } from './provider/groq-transcription.provider';
import { MockCareExtractionProvider } from './provider/mock-care-extraction.provider';
import { AiInputSanitizer, AuthorizedChildCandidate } from './sanitizer/ai-input-sanitizer';
import { DEFAULT_GEMINI_MODEL } from './prompts/care-extraction.prompt';
import { GeminiTranscriptionProvider, MAX_AUDIO_BYTES, SpeechTranscriber } from './provider/gemini-transcription.provider';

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

  constructor(private readonly configService: ConfigService) {
    this.geminiProvider = new GeminiCareExtractionProvider(configService);
    this.claudeProvider = new ClaudeCareExtractionProvider(configService);
    this.mockProvider = new MockCareExtractionProvider();

    const apiKey = this.configService.get<string>('GEMINI_API_KEY') || '';
    this.hasGeminiKey = Boolean(apiKey.trim() && !apiKey.startsWith('your_'));
    this.textProvider = pickTextProvider(this.configService.get<string>('AI_PROVIDER'), this.claudeProvider.isConfigured(), this.hasGeminiKey);
    // Claude does not take audio: voice goes to Whisper on Groq when it has a key, else Gemini.
    const groq = new GroqTranscriptionProvider(configService);
    this.transcriber = groq.isConfigured() ? groq : new GeminiTranscriptionProvider(configService);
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
    const extractionResult = await provider.extract({
      sanitizedText: sanitized.sanitizedText,
      availableChildrenTokens: sanitized.availableTokens,
      referenceDate,
      messageSentAt,
    });

    const unsupported = extractionResult.output.unsupported || [];
    for (const [pattern, type] of [
      [/換.*尿布|尿布.*(?:換|濕|便)|尿濕/, 'DIAPER'], [/體溫|耳溫|額溫|溫度|度C|°C/i, 'TEMPERATURE'],
      [/藥|糖漿|medicine/i, 'MEDICATION'], [/洗澡|清潔|換衣/, 'HYGIENE'],
      [/身高|體重|頭圍/, 'GROWTH'], [/大便|排便|便便/, 'BOWEL_MOVEMENT'],
      [/遊戲|繪本|散步|活動|共讀/, 'ACTIVITY'], [/備註|備忘|叮嚀|留言/, 'NOTE'],
      [/感冒|咳嗽|流鼻水|鼻塞|發燒|生病|不舒服|嘔吐|吐了|受傷|跌倒|撞到|擦傷|流血/, 'HEALTH'],
    ] as Array<[RegExp, string]>) {
      if (pattern.test(options.text) && !unsupported.some(item => item.event_type === type)) unsupported.push({ reason: 'requires_manual_entry', event_type: type });
    }
    if (unsupported.length) { extractionResult.output.unsupported = unsupported; extractionResult.output.requires_user_input = true; }
    if (!extractionResult.output.events.length && !extractionResult.output.supply_needs?.length) {
      extractionResult.output.unsupported = unsupported.length ? unsupported : [{ reason: 'requires_manual_entry', event_type: 'UNRECOGNIZED' }];
      extractionResult.output.requires_user_input = true;
    }
    if (unsupported.some(item => item.event_type === 'MEDICATION')) {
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
  async transcribeAudio(audio: Buffer, mimeType: string): Promise<string> {
    if (!this.transcriber.isConfigured()) throw new TranscriptionUnavailableError();
    if (!audio.length || audio.length > MAX_AUDIO_BYTES) throw new Error('AUDIO_SIZE_INVALID');
    return this.transcriber.transcribe(audio, mimeType);
  }

  getGeminiStatus(): { configured: boolean; model: string; verificationStatus: string; textProvider: AiProviderName; claudeModel: string; voice: string } {
    const configuredModel = this.configService.get<string>('GEMINI_MODEL') || DEFAULT_GEMINI_MODEL;
    return {
      textProvider: this.textProvider,
      claudeModel: this.claudeProvider.model,
      voice: this.transcriber instanceof GroqTranscriptionProvider ? 'groq' : this.transcriber.isConfigured() ? 'gemini' : 'none',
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
