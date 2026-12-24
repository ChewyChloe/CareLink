import * as crypto from 'crypto';
import * as fs from 'fs';
import sharp = require('sharp');
import { PrismaService } from '../../prisma/prisma.service';
import { CalendarService } from '../calendar/calendar.service';
import { TimelineService } from '../care/timeline.service';
import { ChildrenService } from '../relationships/children.service';
import { PartnersService } from '../relationships/partners.service';
import { WellbeingService } from '../wellbeing/wellbeing.service';
import { LedgerService } from './ledger.service';
import { renderVisitPack } from './visit-pack-pdf';
import { VisitPackService } from './visit-pack.service';

const at = (s: string) => new Date(`${s}:00+08:00`);

describe('hash chain and visit pack (live PostgreSQL)', () => {
  jest.setTimeout(30000);
  const prisma = new PrismaService();
  const timeline = new TimelineService(prisma);
  const ledger = new LedgerService(prisma);
  const files = new Map<string, Buffer>();
  const storage = { kind: 'disk', get: async (k: string) => files.get(k) || null, put: async () => {}, remove: async () => {} } as any;
  const packs = new VisitPackService(prisma, new WellbeingService(prisma), new CalendarService(prisma), ledger, storage);
  const children = new ChildrenService(prisma, new PartnersService(prisma));
  const run = crypto.randomUUID().slice(0, 8);
  let cg: string, mom: string, out: string, kid: string;
  const record = (type: string, when: string, payload: any = {}) => timeline.createManualEvent(kid, cg, { event_type: type, occurred_at: at(when).toISOString(), payload });
  /** Changes a stored row the way someone with the database password could, then puts it back. */
  const meddle = async (change: string, undo: string, see: () => Promise<void>) => {
    await prisma.$executeRawUnsafe(change);
    try { await see(); } finally { await prisma.$executeRawUnsafe(undo); }
  };

  beforeAll(async () => {
    await prisma.$connect();
    [cg, mom, out] = await Promise.all(['cg', 'mom', 'out'].map(async (n) => (await prisma.user.create({ data: { line_provider_id: 'ci', line_sub: `Uvp${n}${run}` } })).id));
    kid = (await children.createChild(cg, '湯圓')).id;
    await prisma.child.update({ where: { id: kid }, data: { birth_date: new Date('2025-06-10') } });
    await prisma.accessGrant.updateMany({ where: { child_id: kid }, data: { starts_at: new Date('2020-01-01') } });
    const rel = await prisma.careRelationship.findFirstOrThrow({ where: { child_id: kid } });
    await prisma.accessGrant.create({ data: { child_id: kid, user_id: mom, relationship_id: rel.id, role: 'GUARDIAN', scopes: ['CARE_READ'], starts_at: new Date('2020-01-01') } as any });
    await record('CHECK_IN', '2026-06-01T08:10');
    await record('FEED', '2026-06-01T10:00', { feed_type: 'FORMULA', amount: 150, amount_unit: 'ml' });
    await record('DIAPER', '2026-06-01T11:00', { condition: 'SOILED' });
    await record('TEMPERATURE', '2026-06-01T15:00', { value_celsius: 37.8 });
    await record('CHECK_OUT', '2026-06-01T18:05');
    await record('CHECK_IN', '2026-06-02T08:00');
    await record('CHECK_OUT', '2026-06-02T18:00');
    files.set(`c-${run}`, await sharp({ create: { width: 900, height: 1200, channels: 3, background: '#fff8e0' } }).jpeg().toBuffer());
    await prisma.childContractPhoto.create({ data: { child_id: kid, object_key: `c-${run}`, mime_type: 'image/jpeg', size: 1, uploaded_by: cg } });
  });
  afterAll(async () => {
    await prisma.careEvent.deleteMany({ where: { child_id: kid } });
    await prisma.accessGrant.deleteMany({ where: { child_id: kid } });
    await prisma.attendanceSession.deleteMany({ where: { relationship: { child_id: kid } } });
    await prisma.careRelationship.deleteMany({ where: { child_id: kid } });
    await prisma.child.deleteMany({ where: { id: kid } });
    await prisma.user.deleteMany({ where: { id: { in: [cg, mom, out] } } });
    await prisma.$disconnect();
  });

  it('all records are in the chain and check out; strangers see nothing', async () => {
    const r = await ledger.checkFor(mom, kid);
    expect(r).toMatchObject({ ok: true, problems: [] });
    expect(r.count).toBeGreaterThanOrEqual(15); // 7 records, 7 audit rows, 1 photo
    await expect(ledger.checkFor(out, kid)).rejects.toThrow('not found');
    await expect(ledger.find(out, kid, r.hash!)).rejects.toThrow('not found');
  });

  it('says which record was changed behind the scenes', async () => {
    const feed = await prisma.careEvent.findFirstOrThrow({ where: { child_id: kid, event_type: 'FEED' } });
    const set = (n: number) => `UPDATE care_event_revisions SET payload = jsonb_set(payload, '{amount}', '${n}') WHERE id = '${feed.current_revision_id}'`;
    await meddle(set(200), set(150), async () => {
      const r = await ledger.check(kid);
      expect(r.ok).toBe(false);
      expect(r.problems).toHaveLength(1);
      expect(r.problems[0]).toMatch(/日常紀錄.*不一樣/);
    });
    expect((await ledger.check(kid)).ok).toBe(true);
  });

  it('notices an entry taken out of the middle, and one written over', async () => {
    const e = (await prisma.ledgerEntry.findMany({ where: { child_id: kid }, orderBy: { seq: 'asc' } }))[3];
    // Moved to another number and back, so the microseconds of its time stay as they were.
    const set = (sql: string) => prisma.$executeRawUnsafe(`UPDATE ledger_entries SET ${sql} WHERE id = '${e.id}'`);
    await set('seq = 9999');
    expect((await ledger.check(kid)).problems.join()).toMatch(/接不起來/);
    await set(`seq = ${e.seq}, content_hash = '${'f'.repeat(64)}'`);
    expect((await ledger.check(kid)).problems.join()).toMatch(/封存碼對不上/);
    await set(`content_hash = '${e.content_hash}'`);
    expect((await ledger.check(kid)).ok).toBe(true);
  });

  it('a printed code is found later, and is gone when the chain was rewritten', async () => {
    const { code, hash } = await ledger.check(kid);
    await record('NOTE', '2026-06-03T09:00', { note_type: 'TEACHER_REMARK', content: '很開心' });
    expect(await ledger.find(mom, kid, ` ${code!.toLowerCase()} `)).toMatchObject({ found: true, after: 2, ok: true });
    expect(await ledger.find(mom, kid, hash!)).toMatchObject({ found: true });
    expect(await ledger.find(mom, kid, '0123456789abcdef')).toEqual({ found: false });
    await expect(ledger.find(mom, kid, 'hello')).rejects.toThrow('核對碼');
    await expect(ledger.find(mom, kid, "' OR 1=1 --")).rejects.toThrow('核對碼');
  });

  it('a corrected record stays in order: the old version is kept and the new one is added', async () => {
    const d = await prisma.careEvent.findFirstOrThrow({ where: { child_id: kid, event_type: 'DIAPER' }, include: { revisions: true } });
    const before = (await ledger.check(kid)).count;
    await timeline.createCorrection(d.id, cg, { action: 'CORRECT', expected_revision_no: 1, payload: { condition: 'WET' }, reason: '記錯' });
    const r = await ledger.check(kid);
    expect(r.ok).toBe(true);
    expect(r.count).toBeGreaterThan(before);
  });

  it('only a caregiver exports, for a month that has begun', async () => {
    await expect(packs.build(mom, '2026-06')).rejects.toThrow('由保母匯出');
    await expect(packs.summary(cg, '2026-6')).rejects.toThrow('月份格式');
    await expect(packs.summary(cg, '2099-01')).rejects.toThrow('還沒到');
    expect((await packs.summary(cg, '2026-06')).children[0]).toMatchObject({ name: '湯圓', days: 2, contract_photos: 1, has_birth_date: true });
  });

  it('holds the month as recorded, and makes a PDF', async () => {
    const pack = await packs.build(cg, '2026-06');
    const c = pack.children[0];
    expect(c).toMatchObject({ birth_date: '2025-06-10', first_day: '2026-06-01', contract_photos: [`c-${run}`] });
    expect(c.days).toHaveLength(30);
    expect(c.days[0]).toMatchObject({ stays: [{ start: 490, end: 1085 }], milk_ml: 150, diapers: 1 });
    expect(c.health).toEqual([{ at: '2026-06-01 15:00', text: '體溫 37.8°C' }]);
    expect(c.ledger.ok).toBe(true);
    // The export itself is on record.
    expect(await prisma.auditLog.count({ where: { action: 'VISIT_PACK_EXPORT', resource_id: kid } })).toBe(1);
    const pdf = await renderVisitPack(pack, (k) => packs.photo(k));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect((pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length).toBe(6);
    if (process.env.VISIT_PACK_OUT) fs.writeFileSync(process.env.VISIT_PACK_OUT, pdf);
    // A photo that can't be read does not stop the rest.
    await expect(renderVisitPack(pack, async () => null)).resolves.toBeInstanceOf(Buffer);
  });
});
