import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { ManualEventService } from './manual-event.service';

/** A record sent again after a dropped connection is saved once (live PostgreSQL). */
describe('manual record sent twice', () => {
  jest.setTimeout(30000);
  const prisma = new PrismaService();
  const service = new ManualEventService(prisma);
  const run = crypto.randomUUID().slice(0, 8);
  let caregiver: any, mom: any, child: any;
  const body = (ref: string, at = '10:30') => ({ event_type: 'FEED', occurred_at: `2026-12-05T${at}:00+08:00`, payload: { amount: 150, unit: 'ml', milk_type: 'FORMULA' }, client_ref: ref });

  beforeAll(async () => {
    await prisma.$connect();
    caregiver = await prisma.user.create({ data: { line_provider_id: 'ci', line_sub: `Ucare${run}` } });
    mom = await prisma.user.create({ data: { line_provider_id: 'ci', line_sub: `Umom${run}` } });
    child = await prisma.child.create({ data: { display_alias: '湯圓', created_by: caregiver.id } });
    const rel = await prisma.careRelationship.create({ data: { child_id: child.id, caregiver_user_id: caregiver.id, starts_at: new Date() } });
    await prisma.accessGrant.create({ data: { user_id: caregiver.id, child_id: child.id, relationship_id: rel.id, role: 'CAREGIVER', scopes: ['CARE_READ', 'CARE_WRITE'] } });
    await prisma.accessGrant.create({ data: { user_id: mom.id, child_id: child.id, relationship_id: rel.id, role: 'GUARDIAN', scopes: ['CARE_READ', 'CARE_WRITE'] } });
  });

  afterAll(async () => {
    const ev = await prisma.careEvent.findMany({ where: { child_id: child.id }, select: { id: true } });
    await prisma.auditLog.deleteMany({ where: { resource_id: { in: ev.map((e) => e.id) } } });
    await prisma.careEventRevision.deleteMany({ where: { care_event_id: { in: ev.map((e) => e.id) } } });
    await prisma.careEvent.deleteMany({ where: { child_id: child.id } });
    await prisma.accessGrant.deleteMany({ where: { child_id: child.id } });
    await prisma.careRelationship.deleteMany({ where: { child_id: child.id } });
    await prisma.child.delete({ where: { id: child.id } });
    await prisma.user.deleteMany({ where: { id: { in: [caregiver.id, mom.id] } } });
    await prisma.$disconnect();
  });

  it('the same record sent again, or twice at once, is saved once', async () => {
    const ref = crypto.randomUUID();
    const first = await service.createManualEvent(child.id, caregiver.id, body(ref));
    const again = await service.createManualEvent(child.id, caregiver.id, body(ref));
    expect(again.event_id).toBe(first.event_id);
    expect(again.payload.amount).toBe(150);
    const ref2 = crypto.randomUUID();
    const both = await Promise.all([service.createManualEvent(child.id, caregiver.id, body(ref2, '11:00')), service.createManualEvent(child.id, caregiver.id, body(ref2, '11:00'))]);
    expect(both[0].event_id).toBe(both[1].event_id);
    expect(await prisma.careEvent.count({ where: { child_id: child.id } })).toBe(2);
  });

  it("someone else's record number is refused, not returned", async () => {
    const ref = crypto.randomUUID();
    await service.createManualEvent(child.id, caregiver.id, body(ref, '12:00'));
    await expect(service.createManualEvent(child.id, mom.id, body(ref, '12:00'))).rejects.toThrow('編號重複');
  });

  it('the same record entered again, by anyone, is refused as already recorded', async () => {
    const { client_ref, ...plain } = body('', '13:00');
    await service.createManualEvent(child.id, caregiver.id, plain);
    await expect(service.createManualEvent(child.id, mom.id, plain)).rejects.toThrow('紀錄過了：13:00 喝奶，不會再存一次');
    const later = await service.createManualEvent(child.id, caregiver.id, { ...plain, occurred_at: '2026-12-05T13:05:00+08:00' });
    expect(later.event_id).toBeTruthy();
  });
});
