import { ForbiddenException, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { AiService } from '../ai/ai.service';
import { toFilledEntries, resolveTime } from './ai-fill';
import { AiFillService } from './ai-fill.service';

// 2026-12-06 15:00 in Taipei.
const NOW = new Date('2026-12-06T07:00:00Z');

describe('toFilledEntries', () => {
  const ev = (over: any) => ({ event_type: 'FEED', occurred_at: '11:40', payload: {}, missing_fields: [], source_span: '', temporal_status: 'ACTUAL', child_ref: null, ...over });

  it('reads "11:40" as that time today in Taipei', () => {
    expect(resolveTime('11:40', NOW)!.toISOString()).toBe('2026-12-06T03:40:00.000Z');
    expect(resolveTime('nonsense', NOW)).toBeNull();
    expect(resolveTime(null, NOW)).toBeNull();
  });

  it('turns a feed into the manual form shape, in ml', () => {
    const [e] = toFilledEntries([ev({ payload: { amount: 150, amount_unit: 'cc', feed_type: 'BREAST_MILK' }, source_span: '11:40喝150' })] as any, NOW);
    expect(e).toMatchObject({ event_type: 'FEED', occurred_at: '2026-12-06T03:40:00.000Z', payload: { milk_type: 'BREAST_MILK', amount: 150, unit: 'ml' }, needs: [], heard: '11:40喝150' });
  });

  it('never guesses: a missing amount or time is left for the person to fill in', () => {
    const [noAmount, noTime] = toFilledEntries([ev({ payload: { amount_unit: 'oz', amount: 4 } }), ev({ event_type: 'SLEEP_START', occurred_at: null })] as any, NOW);
    expect(noAmount.needs).toEqual(['amount']);
    expect(noAmount.payload.amount).toBeUndefined();
    expect(noTime).toMatchObject({ occurred_at: null, needs: ['time'] });
  });

  it('meals get a meal name from the time and how much was eaten from the words', () => {
    const [m] = toFilledEntries([ev({ event_type: 'MEAL', occurred_at: '12:20', payload: { food_type: '南瓜粥', amount: '吃了一半' } })] as any, NOW);
    expect(m.payload).toEqual({ meal_type: '午餐', description: '南瓜粥', completion: 'PARTIAL' });
    const [noFood] = toFilledEntries([ev({ event_type: 'MEAL', occurred_at: '08:00', payload: {} })] as any, NOW);
    expect(noFood.needs).toEqual(['description']);
    expect(noFood.payload.meal_type).toBe('早餐');
  });

  it('drops what did not happen, keeps a planned pickup as planned, sorts by time', () => {
    const out = toFilledEntries([
      ev({ event_type: 'SLEEP_START', occurred_at: '13:10' }),
      ev({ temporal_status: 'NEGATED' }),
      ev({ event_type: 'FEED', temporal_status: 'PLANNED' }),
      ev({ event_type: 'PLANNED_PICKUP', occurred_at: '17:30', temporal_status: 'PLANNED', payload: { pickup_person: '阿嬤' } }),
      ev({ event_type: 'CHECK_IN', occurred_at: '08:05', payload: { pickup_person: '媽媽' } }),
    ] as any, NOW);
    expect(out.map((e) => e.event_type)).toEqual(['CHECK_IN', 'SLEEP_START', 'PLANNED_PICKUP']);
    expect(out[0].payload).toEqual({ person: '媽媽' });
    expect(out[2]).toMatchObject({ temporal_status: 'PLANNED', payload: { person: '阿嬤', pickup_time: '17:30' } });
  });
});

describe('AiFillService', () => {
  const grants: Record<string, any> = {
    nanny: { role: 'CAREGIVER', scopes: ['CARE_READ', 'CARE_WRITE'] },
    viewer: { role: 'GUARDIAN', scopes: ['CARE_READ'] },
  };
  const prisma: any = {
    accessGrant: { findFirst: async ({ where }: any) => (grants[where.user_id] ? { ...grants[where.user_id], child_id: where.child_id } : null) },
    child: { findUnique: async () => ({ display_alias: '湯圓' }) },
  };
  const ai = new AiService({ get: () => undefined } as any); // no Gemini key: the offline extractor
  const heard: string[] = [];
  const service = new AiFillService(prisma, ai);

  it('fills records from a typed sentence without saving anything', async () => {
    const res = await service.fill('child-1', 'nanny', { text: '11:40喝150，13:10睡著' }, NOW);
    expect(res.transcript).toBe('11:40喝150，13:10睡著');
    expect(res.entries.map((e) => e.event_type)).toEqual(['FEED', 'SLEEP_START']);
    expect(res.entries[0].payload.amount).toBe(150);
  });

  it('a bath is a record too, nothing left to enter by hand', async () => {
    const res = await service.fill('child-1', 'nanny', { text: '10點洗澡' }, NOW);
    expect(res.entries.map((e) => [e.event_type, e.payload])).toEqual([['HYGIENE', { hygiene_type: 'BATH' }]]);
    expect(res.manual).toEqual([]);
  });

  it('listens to a voice note first', async () => {
    ai.transcriber = { isConfigured: () => true, transcribe: async (audio, mime) => { heard.push(`${audio.length}:${mime}`); return '12:30喝120'; } };
    const res = await service.fill('child-1', 'nanny', { audio: { data: Buffer.from('voice'), mimeType: 'audio/webm' } }, NOW);
    expect(heard).toEqual(['5:audio/webm']);
    expect(res.transcript).toBe('12:30喝120');
    expect(res.entries[0]).toMatchObject({ event_type: 'FEED', payload: { amount: 120 } });
  });

  it('says so when nothing was heard or no speech model is set up', async () => {
    ai.transcriber = { isConfigured: () => true, transcribe: async () => '' };
    await expect(service.fill('child-1', 'nanny', { audio: { data: Buffer.from('x'), mimeType: 'audio/webm' } })).rejects.toThrow(UnprocessableEntityException);
    ai.transcriber = { isConfigured: () => false, transcribe: async () => 'x' };
    await expect(service.fill('child-1', 'nanny', { audio: { data: Buffer.from('x'), mimeType: 'audio/webm' } })).rejects.toThrow(ServiceUnavailableException);
  });

  it('only someone who may record for the child can use it', async () => {
    await expect(service.fill('child-1', 'viewer', { text: '喝奶120' })).rejects.toThrow(ForbiddenException);
    await expect(service.fill('child-1', 'stranger', { text: '喝奶120' })).rejects.toThrow();
  });
});
