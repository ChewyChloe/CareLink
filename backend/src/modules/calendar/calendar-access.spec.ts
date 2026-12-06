import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { CalendarService } from './calendar.service';

describe('CalendarService.assertCanSee (live PostgreSQL)', () => {
  const prisma = new PrismaService();
  const calendar = new CalendarService(prisma);
  const run = crypto.randomUUID().slice(0, 8);
  const ids = { caregiver: crypto.randomUUID(), mom: crypto.randomUUID(), stranger: crypto.randomUUID(), child: crypto.randomUUID() };

  beforeAll(async () => {
    for (const k of ['caregiver', 'mom', 'stranger'] as const) await prisma.user.create({ data: { id: ids[k], line_provider_id: 'cal-test', line_sub: `cal-${run}-${k}` } });
    await prisma.child.create({ data: { id: ids.child, display_alias: '湯圓', created_by: ids.caregiver } });
    await prisma.accessGrant.createMany({ data: [
      { user_id: ids.caregiver, child_id: ids.child, role: 'CAREGIVER', scopes: ['CARE_READ'] },
      { user_id: ids.mom, child_id: ids.child, role: 'GUARDIAN', scopes: ['CARE_READ'] },
    ] });
  });
  afterAll(async () => {
    await prisma.accessGrant.deleteMany({ where: { child_id: ids.child } });
    await prisma.child.delete({ where: { id: ids.child } });
    await prisma.user.deleteMany({ where: { id: { in: [ids.caregiver, ids.mom, ids.stranger] } } });
    await prisma.$disconnect();
  });

  it("lets either side see the child's caregiver's days off, and nobody else", async () => {
    await expect(calendar.assertCanSee(ids.mom, ids.child)).resolves.toBeUndefined();
    await expect(calendar.assertCanSee(ids.caregiver, ids.child)).resolves.toBeUndefined();
    await expect(calendar.assertCanSee(ids.stranger, ids.child)).rejects.toThrow('沒有這個孩子的照護權限');
  });
});
