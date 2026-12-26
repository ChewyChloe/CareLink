import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PrismaService } from '../../prisma/prisma.service';
import { RATE_PLAN_TEMPLATES } from '../billing/rate-plan';
import { DiskPhotoStorage, NoPhotoStorage, photoStorageFromEnv } from './photo-storage';
import { PhotosService, sniffImage } from './photos.service';

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const COVERED = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(120, 9)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 1)]);

describe('照片 (live PostgreSQL)', () => {
  jest.setTimeout(60000);
  const prisma = new PrismaService();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'carelink-photos-'));
  const redactor = { ready: true, redact: jest.fn(async (_: Buffer) => ({ buffer: COVERED, regions: 2 })) };
  const photos = new PhotosService(prisma, new DiskPhotoStorage(dir), redactor as any);
  const run = crypto.randomUUID().slice(0, 8);
  const ids = { caregiver: crypto.randomUUID(), mom: crypto.randomUUID(), stranger: crypto.randomUUID(), child: crypto.randomUUID(), rel: crypto.randomUUID(), event: crypto.randomUUID() };

  beforeAll(async () => {
    await prisma.$connect();
    for (const k of ['caregiver', 'mom', 'stranger'] as const) await prisma.user.create({ data: { id: ids[k], line_provider_id: 'photo-test', line_sub: `photo-${run}-${k}`, status: 'ACTIVE' } });
    await prisma.child.create({ data: { id: ids.child, display_alias: '湯圓', created_by: ids.caregiver } });
    await prisma.careRelationship.create({ data: { id: ids.rel, child_id: ids.child, caregiver_user_id: ids.caregiver, starts_at: new Date('2026-01-01T00:00:00Z') } });
    await prisma.accessGrant.createMany({ data: [
      { user_id: ids.caregiver, child_id: ids.child, relationship_id: ids.rel, role: 'CAREGIVER', scopes: ['CARE_READ', 'CARE_WRITE'] },
      { user_id: ids.mom, child_id: ids.child, relationship_id: ids.rel, role: 'GUARDIAN', scopes: ['CARE_READ'] },
    ] });
    await prisma.careEvent.create({ data: { id: ids.event, child_id: ids.child, relationship_id: ids.rel, event_type: 'ACTIVITY', created_by: ids.caregiver } });
    await prisma.childRatePlan.create({ data: { child_id: ids.child, template: 'NEW_BABY', plan: RATE_PLAN_TEMPLATES.NEW_BABY as any, updated_by: ids.caregiver, parent_checked_by: ids.mom, parent_checked_at: new Date() } });
  });

  afterAll(async () => {
    await prisma.careEventAttachment.deleteMany({ where: { event_id: ids.event } });
    await prisma.careEvent.deleteMany({ where: { child_id: ids.child } });
    await prisma.childContractPhoto.deleteMany({ where: { child_id: ids.child } });
    await prisma.childRatePlan.deleteMany({ where: { child_id: ids.child } });
    await prisma.accessGrant.deleteMany({ where: { child_id: ids.child } });
    await prisma.careRelationship.deleteMany({ where: { child_id: ids.child } });
    await prisma.child.delete({ where: { id: ids.child } });
    await prisma.user.deleteMany({ where: { id: { in: [ids.caregiver, ids.mom, ids.stranger] } } });
    await prisma.$disconnect();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('tells pictures by their bytes', () => {
    expect(sniffImage(JPEG)).toBe('image/jpeg');
    expect(sniffImage(PNG)).toBe('image/png');
    expect(sniffImage(Buffer.from('RIFF0000WEBPVP8 '))).toBe('image/webp');
    expect(sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
  });

  it('the caregiver adds contract pages; the parent sees them and has to check the plan again', async () => {
    await expect(photos.addContract(ids.mom, ids.child, { buffer: JPEG })).rejects.toThrow('只有保母');
    await expect(photos.addContract(ids.caregiver, ids.child, { buffer: Buffer.from('not a picture') })).rejects.toThrow('JPG');
    const added = await photos.addContract(ids.caregiver, ids.child, { buffer: JPEG });
    expect(added.photos).toHaveLength(1);
    expect(added.can_edit).toBe(true);
    expect((await prisma.childRatePlan.findUnique({ where: { child_id: ids.child } }))!.parent_checked_at).toBeNull();

    const seen = await photos.listContract(ids.mom, ids.child);
    expect(seen.photos.map((p) => p.id)).toEqual(added.photos.map((p) => p.id));
    expect(seen.can_edit).toBe(false);
    const got = await photos.read(ids.mom, added.photos[0].id);
    expect(got.mimeType).toBe('image/jpeg');
    // only the covered copy is kept, never the original
    expect(got.data.equals(COVERED)).toBe(true);
    expect(redactor.redact).toHaveBeenCalledWith(JPEG);

    await expect(photos.listContract(ids.stranger, ids.child)).rejects.toThrow('找不到');
    await expect(photos.read(ids.stranger, added.photos[0].id)).rejects.toThrow('找不到');

    await expect(photos.removeContract(ids.mom, ids.child, added.photos[0].id)).rejects.toThrow('只有保母');
    expect((await photos.removeContract(ids.caregiver, ids.child, added.photos[0].id)).photos).toHaveLength(0);
    expect(fs.readdirSync(path.join(dir, 'children', ids.child, 'contract'))).toHaveLength(0);
  });

  it('either side adds a photo to a record; only who added it or the caregiver removes it', async () => {
    const a = await photos.addToEvent(ids.mom, ids.event, { buffer: PNG });
    const b = await photos.addToEvent(ids.caregiver, ids.event, { buffer: JPEG });
    expect(b.photos).toEqual([a.id, b.id]);
    expect((await photos.read(ids.caregiver, a.id)).mimeType).toBe('image/png');
    await expect(photos.addToEvent(ids.stranger, ids.event, { buffer: JPEG })).rejects.toThrow('找不到');
    await expect(photos.removeFromEvent(ids.mom, ids.event, b.id)).rejects.toThrow('只有上傳照片的人或保母');
    expect((await photos.removeFromEvent(ids.mom, ids.event, a.id)).photos).toEqual([b.id]);
    expect((await photos.removeFromEvent(ids.caregiver, ids.event, b.id)).photos).toEqual([]);
  });

  it('a record holds at most 6 photos', async () => {
    for (let i = 0; i < 6; i++) await photos.addToEvent(ids.caregiver, ids.event, { buffer: JPEG });
    await expect(photos.addToEvent(ids.caregiver, ids.event, { buffer: JPEG })).rejects.toThrow('最多 6 張');
  });

  it('a contract photo that could not be covered is not kept', async () => {
    const files = () => (fs.existsSync(path.join(dir, 'children', ids.child, 'contract')) ? fs.readdirSync(path.join(dir, 'children', ids.child, 'contract')) : []);
    const before = files().length;
    const none = new PhotosService(prisma, new DiskPhotoStorage(dir));
    await expect(none.addContract(ids.caregiver, ids.child, { buffer: JPEG })).rejects.toThrow('自動遮個資還沒設定好');
    const broken = new PhotosService(prisma, new DiskPhotoStorage(dir), { ready: true, redact: async () => { throw new Error('AI down'); } } as any);
    await expect(broken.addContract(ids.caregiver, ids.child, { buffer: JPEG })).rejects.toThrow('沒辦法自動遮個資');
    expect(files()).toHaveLength(before);
    expect(await prisma.childContractPhoto.count({ where: { child_id: ids.child } })).toBe(0);
  });

  it('in production without R2 photos are off, not kept on a disk a redeploy would wipe', async () => {
    expect(photoStorageFromEnv({ NODE_ENV: 'production' } as any).kind).toBe('none');
    expect(photoStorageFromEnv({ NODE_ENV: 'production', R2_ACCOUNT_ID: 'a', R2_ACCESS_KEY_ID: 'k', R2_SECRET_ACCESS_KEY: 's', R2_BUCKET: 'b' } as any).kind).toBe('r2');
    expect(photoStorageFromEnv({ NODE_ENV: 'development', PHOTO_DIR: dir } as any).kind).toBe('disk');
    const off = new PhotosService(prisma, new NoPhotoStorage());
    expect((await off.listContract(ids.caregiver, ids.child)).can_edit).toBe(false);
    await expect(off.addContract(ids.caregiver, ids.child, { buffer: JPEG })).rejects.toThrow('照片儲存還沒設定好');
  });

  it('keeps photo keys inside the folder', async () => {
    await expect(new DiskPhotoStorage(dir).get('../../etc/passwd')).rejects.toThrow('bad photo key');
  });
});
