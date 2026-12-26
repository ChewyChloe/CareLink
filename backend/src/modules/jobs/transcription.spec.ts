import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AiService } from '../ai/ai.service';
import { MessageEncryptionService } from '../line/crypto/message-encryption.service';
import { TRANSCRIBE_KIND, TranscriptionWorker, VOICE_REPLIES } from './transcription.worker';

describe('TranscriptionWorker (live PostgreSQL)', () => {
  jest.setTimeout(30000);
  const prisma = new PrismaService();
  const run = crypto.randomUUID().slice(0, 8);
  const channel = `voice-test-${run}`;
  const encryption = new MessageEncryptionService({ get: (k: string) => (k === 'MESSAGE_ENCRYPTION_KEY' ? '01234567890123456789012345678901' : undefined) } as any);
  const ai = new AiService({ get: () => undefined } as any);
  const pushed: string[] = [];
  const line: any = { pushTextMessage: async (_to: string, text: string) => { pushed.push(text); return true; } };
  const worker = new TranscriptionWorker(prisma, ai, encryption, line);
  let fetched: string[] = [];
  let receiptId = '';
  let n = 0;

  /** A voice note as the webhook stores it: no text, and a TRANSCRIBE job. */
  async function voiceNote(over: { durationMs?: number; withdrawn?: boolean } = {}) {
    const id = `${run}-${++n}`;
    const msg = await prisma.sourceMessage.create({ data: {
      receipt_id: receiptId, channel_id: channel, line_message_id: id, body_ciphertext: null,
      received_at: new Date(), expires_at: new Date(Date.now() + 864e5), withdrawn_at: over.withdrawn ? new Date() : null,
    } });
    const job = await prisma.job.create({ data: {
      kind: TRANSCRIBE_KIND, dedupe_key: `transcribe:${channel}:${id}`, status: 'READY', attempts: 0,
      payload_refs: { sourceMessageId: msg.id, channelId: channel, lineMessageId: id, lineUserId: 'Uvoice', audioDurationMs: over.durationMs ?? 9000 },
    } });
    return { msg, job };
  }

  beforeAll(async () => {
    process.env.LINE_CHANNEL_ACCESS_TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN || 'test-token';
    await prisma.$connect();
    receiptId = (await prisma.webhookReceipt.create({ data: { channel_id: channel, webhook_event_id: `voice-${run}`, event_type: 'message', event_timestamp: BigInt(Date.now()), received_at: new Date(), status: 'PROCESSED' } })).id;
    worker.fetchContent = async (messageId) => { fetched.push(messageId); return { ok: true, status: 200, type: 'audio/m4a', body: Buffer.from('fake-m4a') }; };
  });
  beforeEach(() => { pushed.length = 0; fetched = []; });

  afterAll(async () => {
    await prisma.job.deleteMany({ where: { dedupe_key: { contains: channel } } });
    await prisma.sourceMessage.deleteMany({ where: { channel_id: channel } });
    await prisma.webhookReceipt.deleteMany({ where: { channel_id: channel } });
    await prisma.$disconnect();
  });

  it('turns the voice note into encrypted text and queues the usual extraction', async () => {
    ai.transcriber = { isConfigured: () => true, transcribe: async () => '11:40喝150，13:10睡著' };
    const { msg, job } = await voiceNote();
    const res = await worker.processJob(job.id);
    expect(res.status).toBe('SUCCEEDED');
    expect(fetched).toEqual([msg.line_message_id]);
    const stored = await prisma.sourceMessage.findUniqueOrThrow({ where: { id: msg.id } });
    expect(stored.body_ciphertext).not.toContain('喝150');
    expect(encryption.decrypt(stored.body_ciphertext!)).toBe('11:40喝150，13:10睡著');
    const extract = await prisma.job.findUniqueOrThrow({ where: { id: res.extractJobId! } });
    expect(extract).toMatchObject({ kind: 'EXTRACT', status: 'READY', dedupe_key: `extract:${channel}:${msg.line_message_id}` });
    expect(extract.payload_refs).toMatchObject({ sourceMessageId: msg.id, fromVoice: true });
    expect(JSON.stringify(extract.payload_refs)).not.toContain('喝150');
    expect(pushed).toEqual([]); // the record card itself answers
    expect((await worker.processJob(job.id)).status).toBe('SKIPPED'); // runs once
  });

  it('marks a voice note whose numbers two models heard differently', async () => {
    let opts: any;
    ai.transcriber = { isConfigured: () => true, transcribe: async () => '', listen: async (_a, _m, o) => { opts = o; return { text: '體溫37度8', numbersApart: { used: ['37.8'], other: ['37.5'] } }; } };
    const { job } = await voiceNote();
    const res = await worker.processJob(job.id);
    const extract = await prisma.job.findUniqueOrThrow({ where: { id: res.extractJobId! } });
    expect(extract.payload_refs).toMatchObject({ checkNumbers: true });
    expect(JSON.stringify(extract.payload_refs)).not.toContain('37');
    expect(opts).toEqual({ patient: true });
  });

  it('an unsent voice note is never listened to', async () => {
    const { job } = await voiceNote({ withdrawn: true });
    expect(await worker.processJob(job.id)).toEqual({ status: 'DEAD', reason: 'MESSAGE_WITHDRAWN_BEFORE_EXTRACTION' });
    expect(fetched).toEqual([]);
  });

  it('a long voice note is turned away with a message', async () => {
    const { job } = await voiceNote({ durationMs: 4 * 60 * 1000 });
    expect(await worker.processJob(job.id)).toEqual({ status: 'DEAD', reason: 'AUDIO_TOO_LONG' });
    expect(fetched).toEqual([]);
    expect(pushed).toEqual([VOICE_REPLIES.tooLong]);
  });

  it('asks again when nothing was heard, and says when voice is not set up', async () => {
    ai.transcriber = { isConfigured: () => true, transcribe: async () => '' };
    const a = await voiceNote();
    expect(await worker.processJob(a.job.id)).toEqual({ status: 'DEAD', reason: 'EMPTY_TRANSCRIPT' });
    ai.transcriber = { isConfigured: () => false, transcribe: async () => 'x' };
    const b = await voiceNote();
    expect(await worker.processJob(b.job.id)).toEqual({ status: 'DEAD', reason: 'TRANSCRIPTION_UNAVAILABLE' });
    expect(pushed).toEqual([VOICE_REPLIES.unclear, VOICE_REPLIES.unavailable]);
  });

  it('retries when the speech model fails for a moment', async () => {
    ai.transcriber = { isConfigured: () => true, transcribe: async () => { throw new Error('503'); } };
    const { job } = await voiceNote();
    expect(await worker.processJob(job.id)).toEqual({ status: 'RETRY', reason: 'TRANSCRIPTION_FAILED' });
    const after = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
    expect(after.next_run_at.getTime()).toBeGreaterThan(Date.now());
  });

  it('says so when the voice note still could not be turned into text after the last try', async () => {
    ai.transcriber = { isConfigured: () => true, transcribe: async () => { throw Object.assign(new Error('invalid key'), { status: 401 }); } };
    const { job } = await voiceNote();
    pushed.length = 0;
    let res: any;
    for (let i = 0; i < 6 && res?.status !== 'DEAD'; i++) {
      await prisma.job.update({ where: { id: job.id }, data: { status: 'READY', next_run_at: new Date(0) } });
      res = await worker.processJob(job.id);
    }
    expect(res).toEqual({ status: 'DEAD', reason: 'TRANSCRIPTION_FAILED' });
    expect(pushed).toEqual([VOICE_REPLIES.failed]);
  });
});
