import * as crypto from 'crypto';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ChildrenService } from './children.service';
import { PartnersService } from './partners.service';
import { CalendarService } from '../calendar/calendar.service';

describe('two caregivers work together (live PostgreSQL)', () => {
  jest.setTimeout(30000);
  const prisma = new PrismaService();
  const partners = new PartnersService(prisma);
  const children = new ChildrenService(prisma, partners);
  const run = crypto.randomUUID().slice(0, 8);
  const users: string[] = [];
  const kids: string[] = [];
  let a: string, b: string, mom: string, outsider: string;

  const caregiverOn = (user: string, child: string) =>
    prisma.accessGrant.count({ where: { user_id: user, child_id: child, role: 'CAREGIVER', revoked_at: null } });

  beforeAll(async () => {
    await prisma.$connect();
    for (const n of ['a', 'b', 'mom', 'out']) users.push((await prisma.user.create({ data: { line_provider_id: 'ci', line_sub: `Upt${n}${run}` } })).id);
    [a, b, mom, outsider] = users;
    kids.push((await children.createChild(a, '湯圓')).id);
    kids.push((await children.createChild(b, '布丁')).id);
  });
  afterAll(async () => {
    await prisma.caregiverPartnership.deleteMany({ where: { inviter_id: { in: users } } });
    await prisma.holidayOverride.deleteMany({ where: { caregiver_user_id: { in: users } } });
    await prisma.job.deleteMany({ where: { dedupe_key: { startsWith: 'DAY_OFF:' }, OR: users.map((u) => ({ dedupe_key: { contains: u } })) } });
    await prisma.accessGrant.deleteMany({ where: { child_id: { in: kids } } });
    await prisma.careRelationship.deleteMany({ where: { child_id: { in: kids } } });
    await prisma.child.deleteMany({ where: { id: { in: kids } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  });

  it('shares nothing until the inviter checks the code, then every child both ways', async () => {
    await expect(partners.invite(mom)).rejects.toThrow('只有保母');
    const inv = await partners.invite(a);
    expect(await partners.peek(b, inv.token)).toMatchObject({ status: 'PENDING', inviter: a.slice(-6), children: 1 });
    await expect(partners.accept(a, inv.token)).rejects.toBeInstanceOf(BadRequestException);
    expect(await partners.accept(b, inv.token)).toEqual({ status: 'ACCEPTED', code: b.slice(-6) });
    // a used link is gone for anyone else
    await expect(partners.peek(outsider, inv.token)).rejects.toBeInstanceOf(NotFoundException);
    await expect(partners.accept(outsider, inv.token)).rejects.toBeInstanceOf(BadRequestException);
    expect(await caregiverOn(b, kids[0])).toBe(0);
    expect((await partners.status(a)).invite).toMatchObject({ status: 'ACCEPTED', code: b.slice(-6) });

    await expect(partners.confirm(b, inv.id)).rejects.toBeInstanceOf(NotFoundException);
    expect(await partners.confirm(a, inv.id)).toEqual({ status: 'ACTIVE', shared_children: 2 });
    expect(await caregiverOn(b, kids[0])).toBe(1);
    expect(await caregiverOn(a, kids[1])).toBe(1);
    expect((await partners.status(b)).partner).toMatchObject({ code: a.slice(-6), shared_children: 2 });
    await expect(partners.invite(a)).rejects.toThrow('已經有夥伴保母');
  });

  it('a child either one adds later is shared at once', async () => {
    const c = await children.createChild(b, '麻糬');
    kids.push(c.id);
    expect(await caregiverOn(a, c.id)).toBe(1);
  });

  it('the partner works under the same care relationship, so records and corrections line up', async () => {
    const g = await prisma.accessGrant.findFirstOrThrow({ where: { user_id: b, child_id: kids[0], revoked_at: null } });
    const rel = await prisma.careRelationship.findFirstOrThrow({ where: { child_id: kids[0] } });
    expect(g.relationship_id).toBe(rel.id);
    expect(rel.caregiver_user_id).toBe(a);
  });

  it('days off and the city are the same for both', async () => {
    const calendar = new CalendarService(prisma);
    const date = '2027-03-03';
    await calendar.setOverride(b, date, true, '進修');
    expect((await calendar.days(a, date, date))[0]).toMatchObject({ holiday: true, source: 'OVERRIDE' });
    await calendar.setOverride(a, date, null);
    expect((await calendar.days(b, date, date))[0].source).not.toBe('OVERRIDE');
    await calendar.setCity(a, '臺北市');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: b } })).city).toBe('臺北市');
  });

  it('either one ends it: each keeps only their own children', async () => {
    const p = (await partners.status(b)).partner!;
    await expect(partners.end(outsider, p.id)).rejects.toBeInstanceOf(NotFoundException);
    expect((await partners.end(b, p.id)).partner).toBeNull();
    expect(await caregiverOn(b, kids[0])).toBe(0);
    expect(await caregiverOn(a, kids[1])).toBe(0);
    expect(await caregiverOn(a, kids[0])).toBe(1);
    expect(await caregiverOn(b, kids[1])).toBe(1);
    const later = await children.createChild(a, '芋圓');
    kids.push(later.id);
    expect(await caregiverOn(b, later.id)).toBe(0);
  });

  it('an unused link can be taken back', async () => {
    const inv = await partners.invite(a);
    expect((await partners.cancelInvite(a, inv.id)).invite).toBeNull();
    await expect(partners.accept(b, inv.token)).rejects.toBeInstanceOf(BadRequestException);
  });
});
