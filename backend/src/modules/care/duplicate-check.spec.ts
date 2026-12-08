import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { ManualEventService } from './manual-event.service';
import { DraftService } from './draft.service';

/** A record already saved is not saved again from a LINE card (live PostgreSQL). */
describe('already recorded', () => {
  jest.setTimeout(30000);
  const prisma = new PrismaService();
  const manual = new ManualEventService(prisma);
  const drafts = new DraftService(prisma);
  const run = crypto.randomUUID().slice(0, 8);
  let caregiver: any, child: any, rel: any;
  const draft = (items: any[]) => prisma.draftBatch.create({ data: { child_id: child.id, relationship_id: rel.id, created_by: caregiver.id, items, status: 'PENDING_CONFIRMATION', expires_at: new Date(Date.now() + 3600_000) } });
  const feed = (i: number, at: string) => ({ item_index: i, event_type: 'FEED', temporal_status: 'ACTUAL', occurred_at: `2026-12-05T${at}:00+08:00`, payload: { amount: 150, amount_unit: 'ml' }, missing_fields: [] });

  beforeAll(async () => {
    await prisma.$connect();
    caregiver = await prisma.user.create({ data: { line_provider_id: 'ci', line_sub: `Udup${run}` } });
    child = await prisma.child.create({ data: { display_alias: '麻糬', created_by: caregiver.id } });
    rel = await prisma.careRelationship.create({ data: { child_id: child.id, caregiver_user_id: caregiver.id, starts_at: new Date(Date.now() - 86400_000) } });
    await prisma.accessGrant.create({ data: { user_id: caregiver.id, child_id: child.id, relationship_id: rel.id, role: 'CAREGIVER', scopes: ['CARE_READ', 'CARE_WRITE'] } });
    await manual.createManualEvent(child.id, caregiver.id, { event_type: 'FEED', occurred_at: '2026-12-05T11:40:00+08:00', payload: { amount: 150, unit: 'ml', milk_type: 'FORMULA' } } as any);
  });

  afterAll(async () => {
    const ev = await prisma.careEvent.findMany({ where: { child_id: child.id }, select: { id: true } });
    await prisma.auditLog.deleteMany({ where: { resource_id: { in: ev.map((e) => e.id) } } });
    await prisma.careEventRevision.deleteMany({ where: { care_event_id: { in: ev.map((e) => e.id) } } });
    await prisma.careEvent.deleteMany({ where: { child_id: child.id } });
    await prisma.draftBatch.deleteMany({ where: { child_id: child.id } });
    await prisma.accessGrant.deleteMany({ where: { child_id: child.id } });
    await prisma.careRelationship.deleteMany({ where: { child_id: child.id } });
    await prisma.child.delete({ where: { id: child.id } });
    await prisma.user.delete({ where: { id: caregiver.id } });
    await prisma.$disconnect();
  });

  it('a card with only saved records saves nothing and says so', async () => {
    const d = await draft([feed(0, '11:40')]);
    const res = await drafts.confirmDraft({ draftId: d.id, userId: caregiver.id, expectedVersion: d.lock_version });
    expect(res.status).toBe('ALREADY_RECORDED');
    expect(res.alreadyRecorded?.map((r) => r.event_type)).toEqual(['FEED']);
    expect(await prisma.careEvent.count({ where: { child_id: child.id } })).toBe(1);
  });

  it('a card with new and saved records saves only the new one', async () => {
    const d = await draft([feed(0, '11:40'), feed(1, '14:00')]);
    const res = await drafts.confirmDraft({ draftId: d.id, userId: caregiver.id, expectedVersion: d.lock_version });
    expect(res.eventCount).toBe(1);
    expect(res.alreadyRecorded).toHaveLength(1);
    expect(await prisma.careEvent.count({ where: { child_id: child.id } })).toBe(2);
  });
});
