import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AiService, TranscriptionUnavailableError, describeAiError } from '../ai/ai.service';
import { MAX_AUDIO_BYTES } from '../ai/provider/gemini-transcription.provider';
import { MessageEncryptionService } from '../line/crypto/message-encryption.service';
import { LineMessagingService } from '../line/line-messaging.service';
import { ExtractionWorker } from './extraction.worker';

export const TRANSCRIBE_KIND = 'TRANSCRIBE';
/** Voice notes longer than this are not transcribed: the record should be a few sentences. */
export const MAX_VOICE_MS = 3 * 60 * 1000;
const MAX_ATTEMPTS = 4;

/** Fetches the audio a LINE user sent. Tests swap in a fake. */
export type LineContentFetcher = (messageId: string, token: string) => Promise<{ ok: boolean; status: number; type: string; body: Buffer }>;

const fetchLineContent: LineContentFetcher = async (messageId, token) => {
  const res = await fetch(`https://api-data.line.me/v2/bot/message/${encodeURIComponent(messageId)}/content`, { headers: { Authorization: `Bearer ${token}` } });
  const body = res.ok ? Buffer.from(await res.arrayBuffer()) : Buffer.alloc(0);
  return { ok: res.ok, status: res.status, type: res.headers.get('content-type') || 'audio/m4a', body };
};

export const VOICE_REPLIES = {
  tooLong: '語音太長了，請分成 3 分鐘以內的幾段，或直接打字',
  unclear: '這段語音沒聽清楚，請再說一次，或直接打字',
  unavailable: '目前還不能聽語音，請先用打字記錄',
  failed: '這段語音這次沒有轉成文字。可以過幾分鐘再傳一次，或直接打字',
};

/**
 * TRANSCRIBE jobs: download a LINE voice note, turn it into text, store it encrypted on the
 * source message and queue the usual EXTRACT job. The audio itself is never stored.
 */
@Injectable()
export class TranscriptionWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TranscriptionWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  fetchContent: LineContentFetcher = fetchLineContent;

  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiService,
    private readonly encryption: MessageEncryptionService,
    @Optional() private readonly line?: LineMessagingService,
    @Optional() private readonly extraction?: ExtractionWorker,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(async () => {
      if (this.busy) return;
      this.busy = true;
      try { await this.pollAndProcess(); } catch (e: any) { this.logger.error(`transcription loop: ${e.message}`); } finally { this.busy = false; }
    }, 2000);
    this.timer.unref?.();
  }

  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async pollAndProcess() {
    const now = new Date();
    const jobs = await this.prisma.job.findMany({
      where: { kind: TRANSCRIBE_KIND, OR: [{ status: { in: ['READY', 'RETRY'] }, next_run_at: { lte: now } }, { status: 'RUNNING', lease_until: { lt: now } }] },
      take: 5, orderBy: { created_at: 'asc' },
    });
    for (const j of jobs) await this.processJob(j.id).catch((e) => this.logger.error(`job ${j.id}: ${e.message}`));
  }

  async processJob(jobId: string): Promise<{ status: string; reason?: string; extractJobId?: string }> {
    const now = new Date();
    const leased = await this.prisma.job.updateMany({
      where: { id: jobId, kind: TRANSCRIBE_KIND, OR: [{ status: { in: ['READY', 'RETRY'] } }, { status: 'RUNNING', lease_until: { lt: now } }] },
      data: { status: 'RUNNING', attempts: { increment: 1 }, lease_until: new Date(now.getTime() + 120_000) },
    });
    if (leased.count !== 1) return { status: 'SKIPPED', reason: 'not claimable' };
    const job = await this.prisma.job.findUniqueOrThrow({ where: { id: jobId } });
    const refs = (job.payload_refs || {}) as Record<string, any>;
    const lineUserId: string | undefined = refs.lineUserId;
    // In a group nothing is posted back: everyone heard the voice note already.
    const tell = (text: string) => (lineUserId && this.line && !refs.groupId ? this.line.pushTextMessage(lineUserId, text, uuidFor(`${jobId}:${text.length}`)) : Promise.resolve(false));

    const source = refs.sourceMessageId ? await this.prisma.sourceMessage.findUnique({ where: { id: refs.sourceMessageId } }) : null;
    if (!source) return this.finish(jobId, 'DEAD', 'SOURCE_MESSAGE_NOT_FOUND');
    if (source.withdrawn_at) return this.finish(jobId, 'DEAD', 'MESSAGE_WITHDRAWN_BEFORE_EXTRACTION');
    if (typeof refs.audioDurationMs === 'number' && refs.audioDurationMs > MAX_VOICE_MS) {
      await tell(VOICE_REPLIES.tooLong);
      return this.finish(jobId, 'DEAD', 'AUDIO_TOO_LONG');
    }
    if (!this.ai.canTranscribe()) {
      await tell(VOICE_REPLIES.unavailable);
      return this.finish(jobId, 'DEAD', 'TRANSCRIPTION_UNAVAILABLE');
    }
    const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
    if (!token) return this.finish(jobId, 'DEAD', 'LINE_TOKEN_MISSING');

    let text: string;
    let checkNumbers = false;
    try {
      const content = await this.fetchContent(source.line_message_id, token);
      if (!content.ok) {
        // LINE keeps message content only for a while: a 404 will not come back.
        if (content.status === 404 || content.status === 410) return this.finish(jobId, 'DEAD', `LINE_CONTENT_${content.status}`);
        this.logger.warn(`voice note could not be downloaded from LINE (HTTP ${content.status}, attempt ${job.attempts})`);
        return this.retry(job, `LINE_CONTENT_${content.status}`, tell);
      }
      if (content.body.length > MAX_AUDIO_BYTES) {
        await tell(VOICE_REPLIES.tooLong);
        return this.finish(jobId, 'DEAD', 'AUDIO_TOO_LONG');
      }
      const heard = await this.ai.transcribeAudio(content.body, content.type, { patient: true });
      text = heard.text;
      checkNumbers = Boolean(heard.numbersApart);
    } catch (e: any) {
      if (e instanceof TranscriptionUnavailableError) {
        await tell(VOICE_REPLIES.unavailable);
        return this.finish(jobId, 'DEAD', 'TRANSCRIPTION_UNAVAILABLE');
      }
      // Never the audio or its words: only what kind of error it was.
      this.logger.warn(`voice note could not be turned into text (attempt ${job.attempts}): ${describeAiError(e)}`);
      return this.retry(job, 'TRANSCRIPTION_FAILED', tell);
    }

    if (!text) {
      await tell(VOICE_REPLIES.unclear);
      return this.finish(jobId, 'DEAD', 'EMPTY_TRANSCRIPT');
    }

    // The unsend may have arrived while we listened: the text must not outlive the message.
    const stored = await this.prisma.sourceMessage.updateMany({
      where: { id: source.id, withdrawn_at: null },
      data: { body_ciphertext: this.encryption.encrypt(text) },
    });
    if (stored.count !== 1) return this.finish(jobId, 'DEAD', 'MESSAGE_WITHDRAWN_BEFORE_EXTRACTION');

    const dedupe = `extract:${refs.channelId}:${source.line_message_id}`;
    await this.prisma.job.createMany({
      data: [{ kind: 'EXTRACT', dedupe_key: dedupe, status: 'READY', attempts: 0, payload_refs: { ...refs, fromVoice: true, ...(checkNumbers ? { checkNumbers: true } : {}) } }],
      skipDuplicates: true,
    });
    const extract = await this.prisma.job.findUnique({ where: { kind_dedupe_key: { kind: 'EXTRACT', dedupe_key: dedupe } } });
    await this.finish(jobId, 'SUCCEEDED');
    if (extract && this.extraction) this.extraction.processExtractJob(extract.id).catch((e) => this.logger.error(`extract after voice: ${e.message}`));
    return { status: 'SUCCEEDED', extractJobId: extract?.id };
  }

  private async retry(job: { id: string; attempts: number }, code: string, tell?: (text: string) => Promise<boolean>) {
    if (job.attempts >= MAX_ATTEMPTS) {
      // Out of tries: say so rather than leave the voice note read and unanswered.
      await tell?.(VOICE_REPLIES.failed);
      return this.finish(job.id, 'DEAD', code);
    }
    await this.prisma.job.update({
      where: { id: job.id },
      data: { status: 'RETRY', lease_until: null, last_error_code: code, next_run_at: new Date(Date.now() + 2 ** job.attempts * 5_000) },
    });
    return { status: 'RETRY', reason: code };
  }

  private async finish(jobId: string, status: 'SUCCEEDED' | 'DEAD', reason?: string) {
    await this.prisma.job.update({ where: { id: jobId }, data: { status, lease_until: null, last_error_code: status === 'DEAD' ? reason : null } });
    return { status, reason };
  }
}

/** LINE's retry key must be a UUID; derive a stable one so a retried push is not sent twice. */
function uuidFor(seed: string) {
  const h = crypto.createHash('sha256').update(seed).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
