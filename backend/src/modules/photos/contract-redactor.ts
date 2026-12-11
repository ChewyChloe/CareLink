import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';
import sharp = require('sharp');
import { DEFAULT_CLAUDE_MODEL } from '../ai/provider/claude-care-extraction.provider';

/** A spot to cover, in thousandths of the picture's width and height (0–1000). */
export interface Region { kind: string; x0: number; y0: number; x1: number; y1: number }

/** The stored copy is at most this many pixels on its long side. */
const KEEP_LONG_EDGE = 2400;
/** What the AI looks at: Claude reads images best at about this size. */
const LOOK_LONG_EDGE = 1568;
/** Blocks across the picture's width: big enough that no character can be read. */
const BLOCKS_ACROSS = 90;

export const REDACT_PROMPT = `這是台灣居家托育（保母）契約的照片。找出照片上所有個人資料，讓我們打上馬賽克。
要找的：
- 姓名（保母、家長、孩子、緊急聯絡人、見證人的全名）
- 身分證字號、居留證號、護照號碼、健保卡號
- 出生年月日
- 電話、手機號碼
- 住址、戶籍地址
- Email、LINE ID
- 銀行名稱與帳號、戶名
- 保母證照號碼、登記證號
- 簽名、印章、指印
每一處給一個框，框住整段資料（例如整串號碼、整行地址），寧可框大一點也不要漏。
欄位名稱本身（例如「身分證字號：」）不用框，只框填寫的內容。收費金額、日期時間、條文內容不是個資，不要框。
座標用 0 到 1000 表示：x0,y0 是左上角，x1,y1 是右下角，以整張照片的寬和高為 1000。
照片上沒有個資就回傳空的 regions。`;

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['regions'],
  properties: {
    regions: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['kind', 'x0', 'y0', 'x1', 'y1'],
        properties: { kind: { type: 'string' }, x0: { type: 'number' }, y0: { type: 'number' }, x1: { type: 'number' }, y1: { type: 'number' } },
      },
    },
  },
};

/** Box edges in pixels, padded so a slightly-off box still covers the writing, and kept inside the picture. */
export function toPixels(r: Region, width: number, height: number) {
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
  let x0 = (Math.min(r.x0, r.x1) / 1000) * width;
  let x1 = (Math.max(r.x0, r.x1) / 1000) * width;
  let y0 = (Math.min(r.y0, r.y1) / 1000) * height;
  let y1 = (Math.max(r.y0, r.y1) / 1000) * height;
  const padX = width * 0.03;
  const padY = Math.max((y1 - y0) * 0.6, height * 0.012);
  x0 = clamp(Math.floor(x0 - padX), width); x1 = clamp(Math.ceil(x1 + padX), width);
  y0 = clamp(Math.floor(y0 - padY), height); y1 = clamp(Math.ceil(y1 + padY), height);
  if (x1 - x0 < 2 || y1 - y0 < 2) return null;
  return { left: x0, top: y0, width: x1 - x0, height: y1 - y0 };
}

/** Covers each region with big square blocks. Returns a JPEG with no EXIF (no GPS, no phone model). */
export async function mosaic(image: Buffer, regions: Region[]): Promise<Buffer> {
  const base = sharp(image);
  const { width = 0, height = 0 } = await base.metadata();
  const block = Math.max(8, Math.round(width / BLOCKS_ACROSS));
  const tiles: sharp.OverlayOptions[] = [];
  for (const r of regions) {
    const box = toPixels(r, width, height);
    if (!box) continue;
    const small = await sharp(image).extract(box)
      .resize(Math.max(1, Math.round(box.width / block)), Math.max(1, Math.round(box.height / block)), { fit: 'fill', kernel: 'cubic' })
      .toBuffer();
    const big = await sharp(small).resize(box.width, box.height, { fit: 'fill', kernel: 'nearest' }).toBuffer();
    tiles.push({ input: big, left: box.left, top: box.top });
  }
  return sharp(image).composite(tiles).jpeg({ quality: 85, mozjpeg: true }).toBuffer();
}

/**
 * Contract photos: the AI finds the personal data, the server mosaics it, and only the covered copy
 * is kept. Without a working AI the photo is not kept at all, so an uncovered contract is never stored.
 */
@Injectable()
export class ContractRedactor {
  private readonly logger = new Logger(ContractRedactor.name);
  private readonly client: Anthropic | null = null;
  private readonly model: string;

  constructor(config: ConfigService) {
    const key = (config.get<string>('ANTHROPIC_API_KEY') || '').trim();
    this.model = (config.get<string>('CLAUDE_VISION_MODEL') || config.get<string>('CLAUDE_MODEL') || DEFAULT_CLAUDE_MODEL).trim();
    if (key && !key.startsWith('your_')) this.client = new Anthropic({ apiKey: key });
  }

  get ready() { return Boolean(this.client); }

  /** Where the personal data is on the picture. Throws when it cannot tell. */
  async detect(jpeg: Buffer): Promise<Region[]> {
    if (!this.client) throw new Error('ANTHROPIC_API_KEY is not configured');
    const res = await this.client.messages.create({
      model: this.model,
      max_tokens: 4000,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } },
        { type: 'text', text: REDACT_PROMPT },
      ] }],
      output_config: { format: { type: 'json_schema', schema: SCHEMA } },
    } as any);
    if (res.stop_reason === 'max_tokens' || res.stop_reason === 'refusal') throw new Error(`no usable answer (${res.stop_reason})`);
    const text = (res.content as any[]).filter((b) => b.type === 'text').map((b) => b.text).join('');
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed?.regions)) throw new Error('answer has no regions');
    return parsed.regions.filter((r: any) => [r.x0, r.y0, r.x1, r.y1].every((v) => Number.isFinite(v)));
  }

  /** Upright, at most KEEP_LONG_EDGE, personal data covered, metadata gone. */
  async redact(input: Buffer): Promise<{ buffer: Buffer; regions: number }> {
    const upright = await sharp(input).rotate()
      .resize(KEEP_LONG_EDGE, KEEP_LONG_EDGE, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 92 }).toBuffer();
    const look = await sharp(upright).resize(LOOK_LONG_EDGE, LOOK_LONG_EDGE, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
    // Coordinates are in thousandths, so the smaller copy the AI saw maps straight onto this one.
    const regions = await this.detect(look);
    this.logger.log(`contract photo: ${regions.length} spots covered`);
    return { buffer: await mosaic(upright, regions), regions: regions.length };
  }
}
