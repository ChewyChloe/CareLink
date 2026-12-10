import * as crypto from 'crypto';
import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PrivacyService } from './privacy.service';
import { CONSENT_PURPOSE_CHILD_RECORDS, NOTICE_VERSION } from './privacy.constants';

describe('Privacy: agreeing, taking consent back, deleting a child or an account (live PostgreSQL)', () => {
  jest.setTimeout(30000);
  const prisma = new PrismaService();
  const run = crypto.randomUUID().slice(0, 8);
  const removed: string[] = [];
  const storage: any = { kind: 'disk', put: async () => {}, get: async () => null, remove: async (k: string) => { removed.push(k); } };
  const privacy = new PrivacyService(prisma, storage);
  const users: string[] = [];
  const children: string[] = [];

  async function user(name: string) {
    const u = await prisma.user.create({ data: { line_provider_id: 'ci', line_sub: `U${name}${run}`, city: '台北市' } });
    users.push(u.id); return u;
  }
  /** A child with one record of each kind that hangs off it, a photo and a LINE message. */
  async function childWithRecords(caregiverId: string, parentId: string, alias: string) {
    const child = await prisma.child.create({ data: { display_alias: alias, created_by: caregiverId } });
    children.push(child.id);
    const rel = await prisma.careRelationship.create({ data: { child_id: child.id, caregiver_user_id: caregiverId, starts_at: new Date() } });
    await prisma.accessGrant.create({ data: { user_id: caregiverId, child_id: child.id, relationship_id: rel.id, role: 'CAREGIVER', scopes: ['CARE_READ'] } });
    await prisma.accessGrant.create({ data: { user_id: parentId, child_id: child.id, relationship_id: rel.id, role: 'GUARDIAN', scopes: ['CARE_READ'] } });
    await prisma.consent.create({ data: { user_id: parentId, child_id: child.id, purpose: CONSENT_PURPOSE_CHILD_RECORDS, notice_version: NOTICE_VERSION } });
    const msg = await prisma.sourceMessage.create({ data: { channel_id: 'ci', line_message_id: `m-${alias}-${run}`, author_user_id: parentId, body_ciphertext: 'secret' } });
    const batch = await prisma.draftBatch.create({ data: { child_id: child.id, relationship_id: rel.id, source_message_id: msg.id, items: [], expires_at: new Date(Date.now() + 864e5) } });
    const session = await prisma.attendanceSession.create({ data: { relationship_id: rel.id } });
    const ev = await prisma.careEvent.create({ data: { child_id: child.id, relationship_id: rel.id, event_type: 'FEED', created_by: parentId, source_message_id: msg.id, draft_batch_id: batch.id, attendance_session_id: session.id } });
    await prisma.careEventRevision.create({ data: { care_event_id: ev.id, revision_no: 1, occurred_at: new Date(), payload: { amount: 150 }, action: 'RECORD', confirmed_by: caregiverId } });
    await prisma.careEventAttachment.create({ data: { event_id: ev.id, object_key: `photos/${alias}-${run}.jpg`, mime_type: 'image/jpeg', size: 10 } });
    await prisma.careArrangement.create({ data: { child_id: child.id, care_date: new Date('2031-02-03T00:00:00Z'), kind: 'TEMP', requested_by: parentId, requested_role: 'GUARDIAN' } });
    await prisma.childAbsence.create({ data: { child_id: child.id, date: new Date('2031-02-04T00:00:00Z'), kind: 'SICK', created_by: caregiverId } });
    return { child, rel, msg, ev };
  }

  beforeAll(async () => { await prisma.$connect(); });
  afterAll(async () => {
    for (const id of children) {
      if (!(await prisma.child.findUnique({ where: { id } }))) continue;
      await (privacy as any).purgeChild(id);
    }
    await prisma.sourceMessage.deleteMany({ where: { author_user_id: { in: users } } });
    await prisma.consent.deleteMany({ where: { user_id: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  });

  it('asks once per notice version', async () => {
    const u = await user('agree');
    expect(await privacy.needsAgreement(u.id)).toBe(true);
    await privacy.agree(u.id);
    await privacy.agree(u.id);
    expect(await privacy.needsAgreement(u.id)).toBe(false);
    expect(await prisma.consent.count({ where: { user_id: u.id } })).toBe(1);
  });

  it('only the caregiver who added the child can delete it, and everything about it goes', async () => {
    const care = await user('care'); const mom = await user('mom');
    const a = await childWithRecords(care.id, mom.id, '湯圓');
    const b = await childWithRecords(care.id, mom.id, '麻糬');

    await expect(privacy.deleteChild(mom.id, a.child.id)).rejects.toBeInstanceOf(ForbiddenException);
    await privacy.deleteChild(care.id, a.child.id);

    expect(await prisma.child.findUnique({ where: { id: a.child.id } })).toBeNull();
    expect(await prisma.careEvent.count({ where: { child_id: a.child.id } })).toBe(0);
    expect(await prisma.careRelationship.count({ where: { child_id: a.child.id } })).toBe(0);
    expect(await prisma.consent.count({ where: { child_id: a.child.id } })).toBe(0);
    expect(await prisma.sourceMessage.findUnique({ where: { id: a.msg.id } })).toBeNull();
    expect(removed).toContain(`photos/湯圓-${run}.jpg`);
    // The other child is untouched.
    expect(await prisma.careEvent.count({ where: { child_id: b.child.id } })).toBe(1);
    expect(await prisma.sourceMessage.findUnique({ where: { id: b.msg.id } })).not.toBeNull();
  });

  it('an archived child stays on the caregiver page to bring back or delete; parents no longer see it', async () => {
    const care = await user('arc-care'); const mom = await user('arc-mom');
    const { child } = await childWithRecords(care.id, mom.id, `封存${run}`);
    await prisma.child.update({ where: { id: child.id }, data: { archived_at: new Date() } });
    expect((await privacy.summary(care.id)).children).toEqual([expect.objectContaining({ id: child.id, canDelete: true, archivedAt: expect.any(Date) })]);
    expect((await privacy.summary(mom.id)).children).toEqual([]);
    await expect(privacy.restoreChild(mom.id, child.id)).rejects.toBeInstanceOf(ForbiddenException);
    await privacy.restoreChild(care.id, child.id);
    expect((await prisma.child.findUniqueOrThrow({ where: { id: child.id } })).archived_at).toBeNull();
  });

  it('a parent who takes consent back stops seeing the child; the caregiver keeps the records', async () => {
    const care = await user('care2'); const dad = await user('dad');
    const { child } = await childWithRecords(care.id, dad.id, '芋圓');
    await expect(privacy.withdrawChildConsent(care.id, child.id)).rejects.toBeInstanceOf(ForbiddenException);
    await privacy.withdrawChildConsent(dad.id, child.id);
    expect(await prisma.accessGrant.count({ where: { user_id: dad.id, child_id: child.id, revoked_at: null } })).toBe(0);
    expect(await prisma.consent.count({ where: { user_id: dad.id, child_id: child.id, withdrawn_at: null } })).toBe(0);
    expect(await prisma.careEvent.count({ where: { child_id: child.id } })).toBe(1);
    expect((await privacy.summary(dad.id)).children).toEqual([]);
  });

  it('deleting an account takes the children they added, erases their messages and their LINE identity', async () => {
    const care = await user('care3'); const mom = await user('mom3'); const other = await user('care4');
    const mine = await childWithRecords(care.id, mom.id, '布丁');
    const theirs = await childWithRecords(other.id, care.id, '豆花'); // care3 is a parent of another caregiver's child here
    await privacy.agree(care.id);

    await privacy.deleteAccount(care.id);

    expect(await prisma.child.findUnique({ where: { id: mine.child.id } })).toBeNull();
    expect(await prisma.child.findUnique({ where: { id: theirs.child.id } })).not.toBeNull();
    expect(await prisma.accessGrant.count({ where: { user_id: care.id } })).toBe(0);
    const gone = await prisma.user.findUnique({ where: { id: care.id } });
    expect(gone).toMatchObject({ status: 'DELETED', line_sub: `deleted:${care.id}`, city: null });
    expect(await prisma.sourceMessage.count({ where: { author_user_id: care.id, body_ciphertext: { not: null } } })).toBe(0);
    expect(await privacy.needsAgreement(care.id)).toBe(true);
  });
});

describe('Erasing the words of LINE messages a day after they arrive (live PostgreSQL)', () => {
  const prisma = new PrismaService();
  const run = crypto.randomUUID().slice(0, 8);
  afterAll(async () => { await prisma.sourceMessage.deleteMany({ where: { channel_id: `purge-${run}` } }); await prisma.$disconnect(); });

  it('erases expired words and keeps fresh ones', async () => {
    const { MessagePurgeWorker } = await import('../jobs/message-purge.worker');
    const old = await prisma.sourceMessage.create({ data: { channel_id: `purge-${run}`, line_message_id: 'old', body_ciphertext: 'x', expires_at: new Date(Date.now() - 1000) } });
    const fresh = await prisma.sourceMessage.create({ data: { channel_id: `purge-${run}`, line_message_id: 'fresh', body_ciphertext: 'y', expires_at: new Date(Date.now() + 864e5) } });
    await new MessagePurgeWorker(prisma).purgeExpired();
    expect((await prisma.sourceMessage.findUnique({ where: { id: old.id } }))?.body_ciphertext).toBeNull();
    expect((await prisma.sourceMessage.findUnique({ where: { id: fresh.id } }))?.body_ciphertext).toBe('y');
  });
});
