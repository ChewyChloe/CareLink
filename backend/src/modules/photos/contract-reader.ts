import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';
import sharp = require('sharp');
import { DEFAULT_CLAUDE_MODEL } from '../ai/provider/claude-care-extraction.provider';
import { ContractReading, READ_PROMPT, READING_SCHEMA, toReading } from '../billing/contract-plan';

/** What the AI looks at: Claude reads images best at about this size. */
const LOOK_LONG_EDGE = 1568;
/** Pages read in one go: the fee terms are on a few pages, and each page costs time. */
export const MAX_PAGES_READ = 8;

/**
 * Reads the fee terms off the stored contract photos. Those are the copies with personal data
 * already covered, so nothing is sent that the mosaic did not leave. The answer is a draft for the
 * caregiver to check: it is never saved from here.
 */
@Injectable()
export class ContractReader {
  private readonly logger = new Logger(ContractReader.name);
  private readonly client: Anthropic | null = null;
  private readonly model: string;

  constructor(config: ConfigService) {
    const key = (config.get<string>('ANTHROPIC_API_KEY') || '').trim();
    this.model = (config.get<string>('CLAUDE_VISION_MODEL') || config.get<string>('CLAUDE_MODEL') || DEFAULT_CLAUDE_MODEL).trim();
    if (key && !key.startsWith('your_')) this.client = new Anthropic({ apiKey: key });
  }

  get ready() { return Boolean(this.client); }

  async read(pages: Buffer[]): Promise<ContractReading> {
    if (!this.client) throw new Error('ANTHROPIC_API_KEY is not configured');
    const images = await Promise.all(pages.slice(0, MAX_PAGES_READ).map((p) =>
      sharp(p).rotate().resize(LOOK_LONG_EDGE, LOOK_LONG_EDGE, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer()));
    const res = await this.client.messages.create({
      model: this.model,
      max_tokens: 3000,
      messages: [{ role: 'user', content: [
        ...images.map((b) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b.toString('base64') } })),
        { type: 'text', text: READ_PROMPT },
      ] }],
      output_config: { format: { type: 'json_schema', schema: READING_SCHEMA } },
    } as any);
    if (res.stop_reason === 'max_tokens' || res.stop_reason === 'refusal') throw new Error(`no usable answer (${res.stop_reason})`);
    const text = (res.content as any[]).filter((b) => b.type === 'text').map((b) => b.text).join('');
    this.logger.log(`contract read: ${images.length} pages`);
    return toReading(JSON.parse(text));
  }
}
