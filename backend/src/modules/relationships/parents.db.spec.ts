import * as crypto from 'crypto';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { InvitationsService } from './invitations.service';

describe('the caregiver manages who sees the child (live PostgreSQL)', () => {
  jest.setTimeout(30000);
  const prisma = new PrismaService();
  const invitations = new InvitationsService(prisma);
  const run = crypto.randomUUID().slice(0, 8);
  const users: string[] = [];
  let care: any, mom: any, other: any, child: any;

  beforeAll(async () => {
    await prisma.$connect();
    for (const n of ['care', 'mom', 'other']) users.push((await prisma.user.create({ data: { line_provider_id: 'ci', line_sub: `U${n}${run}` } })).id);
    [care, mom, other] = users.map((id) => ({ id }));
    child = await prisma.child.create({ data: { display_alias: '湯圓', created_by: care.id } });
    const rel = await prisma.careRelationship.create({ data: { child_id: child.id, caregiver_user_id: care.id, starts_at: new Date() } });
    await prisma.accessGrant.create({ data: { user_id: care.id, child_id: child.id, relationship_id: rel.id, role: 'CAREGIVER', scopes: ['CARE_READ'] } });
    await prisma.accessGrant.create({ data: { user_id: mom.id, child_id: child.id, relationship_id: rel.id, role: 'GUARDIAN', scopes: ['CARE_READ'] } });
  });
  afterAll(async () => {
    await prisma.invitation.deleteMany({ where: { child_id: child.id } });
    await prisma.accessGrant.deleteMany({ where: { child_id: child.id } });
    await prisma.careRelationship.deleteMany({ where: { child_id: child.id } });
    await prisma.child.delete({ where: { id: child.id } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  });

  it('lists the parents by their code and removes one; only the caregiver may', async () => {
    const list = await invitations.listParents(care.id, child.id);
    expect(list).toEqual([expect.objectContaining({ code: mom.id.slice(-6), role: 'GUARDIAN' })]);
    await expect(invitations.listParents(mom.id, child.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(invitations.removeParent(other.id, child.id, list[0].id)).rejects.toBeInstanceOf(NotFoundException);
    expect(await invitations.removeParent(care.id, child.id, list[0].id)).toEqual({ removed: true });
    expect(await invitations.listParents(care.id, child.id)).toEqual([]);
    expect(await prisma.accessGrant.count({ where: { user_id: mom.id, child_id: child.id, revoked_at: null } })).toBe(0);
  });

  it('cancels a link before it is used; a cancelled link cannot be accepted', async () => {
    const inv = await invitations.createInvitation(care.id, { childId: child.id });
    await expect(invitations.cancelInvitation(mom.id, inv.invitationId)).rejects.toBeInstanceOf(NotFoundException);
    expect(await invitations.cancelInvitation(care.id, inv.invitationId)).toEqual({ status: 'REVOKED' });
    await expect(invitations.cancelInvitation(care.id, inv.invitationId)).rejects.toBeInstanceOf(BadRequestException);
    await expect(invitations.acceptInvitation(other.id, inv.token, true)).rejects.toBeTruthy();
  });
});

describe('the caregiver edits the child (live PostgreSQL)', () => {
  jest.setTimeout(30000);
  const { ChildrenService } = require('./children.service');
  const prisma = new PrismaService();
  const children = new ChildrenService(prisma);
  const run = crypto.randomUUID().slice(0, 8);
  const users: string[] = [];
  let care: any, mom: any, child: any;

  beforeAll(async () => {
    await prisma.$connect();
    for (const n of ['care', 'mom']) users.push((await prisma.user.create({ data: { line_provider_id: 'ci', line_sub: `Ued${n}${run}` } })).id);
    [care, mom] = users.map((id) => ({ id }));
    child = await children.createChild(care.id, '湯圓');
    const rel = await prisma.careRelationship.findFirstOrThrow({ where: { child_id: child.id } });
    await prisma.accessGrant.create({ data: { user_id: mom.id, child_id: child.id, relationship_id: rel.id, role: 'GUARDIAN', scopes: ['CARE_READ'] } });
  });
  afterAll(async () => {
    await prisma.accessGrant.deleteMany({ where: { child_id: child.id } });
    await prisma.careRelationship.deleteMany({ where: { child_id: child.id } });
    await prisma.child.delete({ where: { id: child.id } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  });

  it('changes the name and birthday, keeps the day as written, and lets only the caregiver', async () => {
    const res = await children.updateChild(care.id, child.id, { displayAlias: ' 小湯圓 ', birthDate: '2025-03-01' });
    expect(res.displayAlias).toBe('小湯圓');
    expect((res.birthDate as Date).toISOString().slice(0, 10)).toBe('2025-03-01');
    await expect(children.updateChild(mom.id, child.id, { displayAlias: 'x' })).rejects.toBeInstanceOf(NotFoundException);
    await expect(children.updateChild(care.id, child.id, { birthDate: '2099-01-01' })).rejects.toBeInstanceOf(BadRequestException);
    expect((await children.updateChild(care.id, child.id, { birthDate: null })).birthDate).toBeNull();
  });
});
