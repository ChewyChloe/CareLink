import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';
import { CareExtractionInput, CareExtractionProvider, CareExtractionResult } from './care-extraction-provider.interface';
import { AllowedEventTypes, AllowedSupplyCategories, CareExtractionOutputSchema, TemporalStatuses } from '../schemas/care-extraction.schema';
import { CARE_EVENT_EXTRACTION_PROMPT_METADATA, buildCareEventExtractionSystemPrompt } from '../prompts/care-extraction.prompt';

export const DEFAULT_CLAUDE_MODEL = 'claude-haiku-5-5';

const nullable = (schema: Record<string, unknown>) => ({ anyOf: [schema, { type: 'null' }] });
const str = { type: 'string' };

/**
 * The extraction shape for Claude's structured outputs: every object closed, every field listed.
 * The answer is still checked against CareExtractionOutputSchema afterwards.
 */
export const ClaudeCareExtractionJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['schema_version', 'requires_user_input', 'events', 'supply_needs', 'unsupported'],
  properties: {
    schema_version: str,
    requires_user_input: { type: 'boolean' },
    unsupported: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['reason', 'event_type'],
        properties: { reason: { type: 'string', enum: ['requires_manual_entry'] }, event_type: str },
      },
    },
    events: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['event_type', 'occurred_at', 'payload', 'missing_fields', 'source_span', 'temporal_status', 'child_ref'],
        properties: {
          event_type: { type: 'string', enum: [...AllowedEventTypes] },
          occurred_at: nullable(str),
          payload: {
            type: 'object',
            additionalProperties: false,
            required: ['amount', 'amount_unit', 'feed_type', 'food_type', 'pickup_person', 'notes'],
            properties: {
              amount: nullable({ type: 'number' }),
              amount_unit: nullable(str),
              feed_type: nullable(str),
              food_type: nullable(str),
              pickup_person: nullable(str),
              notes: nullable(str),
            },
          },
          missing_fields: { type: 'array', items: str },
          source_span: str,
          temporal_status: { type: 'string', enum: [...TemporalStatuses] },
          child_ref: nullable(str),
        },
      },
    },
    supply_needs: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['item_name', 'size', 'quantity', 'remaining_quantity', 'due_at', 'urgency', 'missing_fields', 'confidence', 'source_span', 'temporal_status'],
        properties: {
          item_name: { type: 'string', enum: [...AllowedSupplyCategories] },
          size: nullable(str),
          quantity: nullable(str),
          remaining_quantity: nullable(str),
          due_at: nullable(str),
          urgency: { type: 'string', enum: ['LOW', 'NORMAL', 'HIGH'] },
          missing_fields: { type: 'array', items: str },
          confidence: { type: 'number' },
          source_span: str,
          temporal_status: { type: 'string', enum: [...TemporalStatuses] },
        },
      },
    },
  },
};

/** Fields the model had nothing for come back as null; the rest of the app expects them absent. */
function dropNullPayloadFields(raw: any) {
  for (const e of raw?.events || []) {
    if (e?.payload && typeof e.payload === 'object') {
      for (const k of Object.keys(e.payload)) if (e.payload[k] === null) delete e.payload[k];
    }
  }
  return raw;
}

/** Text to care records with Claude. Voice is turned into text elsewhere first (Claude does not take audio). */
@Injectable()
export class ClaudeCareExtractionProvider implements CareExtractionProvider {
  private readonly logger = new Logger(ClaudeCareExtractionProvider.name);
  private readonly client: Anthropic | null = null;
  readonly model: string;

  constructor(config: ConfigService) {
    const key = (config.get<string>('ANTHROPIC_API_KEY') || '').trim();
    this.model = (config.get<string>('CLAUDE_MODEL') || DEFAULT_CLAUDE_MODEL).trim();
    if (key && !key.startsWith('your_')) this.client = new Anthropic({ apiKey: key });
  }

  isConfigured() { return Boolean(this.client); }

  async extract(input: CareExtractionInput): Promise<CareExtractionResult> {
    if (!this.client) throw new Error('ANTHROPIC_API_KEY is not configured');
    const started = Date.now();
    // The SDK retries rate limits and server errors itself (twice by default).
    const res = await this.client.messages.create({
      model: this.model,
      max_tokens: 16000,
      system: buildCareEventExtractionSystemPrompt(input.availableChildrenTokens, input.referenceDate),
      messages: [{ role: 'user', content: `Extract care events from sanitized message:\n"${input.sanitizedText}"` }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema: ClaudeCareExtractionJsonSchema } },
    });
    const latencyMs = Date.now() - started;
    if (res.stop_reason === 'refusal') throw new Error('Claude declined this message');
    if (res.stop_reason === 'max_tokens') throw new Error('Claude answer was cut off');

    const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim();
    let raw: unknown;
    try { raw = JSON.parse(text || '{}'); } catch { throw new Error('Claude response was not valid JSON'); }
    const parsed = CareExtractionOutputSchema.safeParse(dropNullPayloadFields(raw));
    if (!parsed.success) throw new Error(`Claude output schema validation failed: ${parsed.error.message}`);

    // Never log the message or the answer.
    this.logger.log(`Claude extraction: model=${this.model}, latencyMs=${latencyMs}, events=${parsed.data.events.length}, in=${res.usage.input_tokens}, out=${res.usage.output_tokens}`);
    return {
      output: parsed.data,
      promptVersion: CARE_EVENT_EXTRACTION_PROMPT_METADATA.promptVersion,
      schemaVersion: CARE_EVENT_EXTRACTION_PROMPT_METADATA.schemaVersion,
      modelId: this.model,
      latencyMs,
    };
  }
}
