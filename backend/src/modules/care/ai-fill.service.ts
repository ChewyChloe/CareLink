import { BadRequestException, ForbiddenException, Injectable, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AiService, TranscriptionUnavailableError } from '../ai/ai.service';
import { CareAccessBase } from './care-access.base';
import { NumbersApart } from '../ai/spoken-numbers';
import { FilledEntry, toFilledEntries } from './ai-fill';

export interface AiFillResult {
  /** What was typed, or what the voice note said. */
  transcript: string;
  /** Two models heard different numbers in the voice note: what the other one heard is worth a look. */
  numbersApart: NumbersApart | null;
  entries: FilledEntry[];
  /** Kinds of record that were mentioned but must be entered by hand (diaper, temperature…). */
  manual: string[];
}

/**
 * Fills in the entry form from a sentence or a voice note. Nothing is saved here: the person
 * checks each record in the app and saves it through the usual manual entry.
 */
@Injectable()
export class AiFillService extends CareAccessBase {
  constructor(prisma: PrismaService, private readonly ai: AiService) { super(prisma); }

  async fill(childId: string, userId: string, input: { text?: string; audio?: { data: Buffer; mimeType: string } }, now = new Date()): Promise<AiFillResult> {
    const grant = await this.assertChildAccess(childId, userId);
    if (!(grant.role === 'CAREGIVER' || (Array.isArray(grant.scopes) && grant.scopes.includes('CARE_WRITE')))) {
      throw new ForbiddenException('沒有記錄這個孩子的權限');
    }
    let transcript = (input.text || '').trim();
    let numbersApart: NumbersApart | null = null;
    if (!transcript && input.audio) {
      try {
        ({ text: transcript, numbersApart } = await this.ai.transcribeAudio(input.audio.data, input.audio.mimeType));
      } catch (e) {
        if (e instanceof TranscriptionUnavailableError) throw new ServiceUnavailableException('目前還不能聽語音，請先用打字');
        if ((e as Error).message === 'AUDIO_SIZE_INVALID') throw new BadRequestException('錄音太長或是空的，請錄 3 分鐘以內');
        throw new ServiceUnavailableException('語音辨識暫時失敗，請再試一次或改用打字');
      }
      if (!transcript) throw new UnprocessableEntityException('沒聽清楚，請再說一次');
    }
    if (!transcript) throw new BadRequestException('請說一句話或打幾個字');
    if (transcript.length > 1000) throw new BadRequestException('內容太長，請分成幾次');

    const child = await this.prisma.child.findUnique({ where: { id: childId }, select: { display_alias: true } });
    const result = await this.ai.extractCareEvents({
      text: transcript,
      authorizedChildren: [{ id: childId, displayAlias: child?.display_alias || '寶寶' }],
      referenceDate: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(now),
      messageSentAt: now,
    });
    const manual = [...new Set((result.output.unsupported || []).map((u) => u.event_type).filter((t) => t && t !== 'MULTI_CHILD'))];
    return { transcript, numbersApart, entries: toFilledEntries(result.output.events, now), manual };
  }
}
