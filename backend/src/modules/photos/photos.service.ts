import { BadRequestException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { PHOTO_STORAGE, PhotoStorage } from './photo-storage';
import { ContractRedactor } from './contract-redactor';
import { ContractReader, MAX_PAGES_READ } from './contract-reader';
import { draftFromReading, PlanDraft } from '../billing/contract-plan';

export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
export const MAX_CONTRACT_PHOTOS = 12;
export const MAX_EVENT_PHOTOS = 6;

type Side = 'CAREGIVER' | 'PARENT';

/** The picture type from its first bytes, not from what the phone claims. */
export function sniffImage(b: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;

/**
 * Photos of the paper contract (caregiver adds, both sides see) and photos on a record (whoever can
 * see the child adds; the person who added it or the caregiver removes). Bytes go to R2; the backend
 * serves them only to people who can see the child.
 */
@Injectable()
export class PhotosService {
  private readonly logger = new Logger(PhotosService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(PHOTO_STORAGE) private readonly storage: PhotoStorage,
    @Optional() private readonly redactor?: ContractRedactor,
    @Optional() private readonly reader?: ContractReader,
  ) {}

  get enabled() { return this.storage.kind !== 'none'; }

  /** 404 rather than 403, so a stranger cannot tell whether the child exists. */
  private async sideOf(userId: string, childId: string): Promise<Side> {
    const now = new Date();
    const grants = await this.prisma.accessGrant.findMany({
      where: { user_id: userId, child_id: childId, revoked_at: null, starts_at: { lte: now }, OR: [{ ends_at: null }, { ends_at: { gt: now } }] },
      select: { role: true },
    });
    if (grants.some((g) => g.role === 'CAREGIVER')) return 'CAREGIVER';
    if (grants.some((g) => g.role === 'GUARDIAN' || g.role === 'CO_PARENT')) return 'PARENT';
    throw new NotFoundException('找不到這個孩子');
  }

  private check(file: { buffer: Buffer } | undefined) {
    if (!this.enabled) throw new BadRequestException('照片儲存還沒設定好，暫時不能上傳照片');
    if (!file?.buffer?.length) throw new BadRequestException('沒有收到照片');
    if (file.buffer.length > MAX_PHOTO_BYTES) throw new BadRequestException('照片太大了，請換一張');
    const mime = sniffImage(file.buffer);
    if (!mime) throw new BadRequestException('只能上傳 JPG、PNG 或 WebP 照片');
    return mime;
  }

  // ------------------------------------------------------------ contract

  async listContract(userId: string, childId: string) {
    const side = await this.sideOf(userId, childId);
    const rows = await this.prisma.childContractPhoto.findMany({ where: { child_id: childId }, orderBy: { created_at: 'asc' }, select: { id: true, created_at: true } });
    return { photos: rows.map((r) => ({ id: r.id, created_at: r.created_at.toISOString() })), can_edit: side === 'CAREGIVER' && this.enabled, enabled: this.enabled };
  }

  async addContract(userId: string, childId: string, file: { buffer: Buffer } | undefined) {
    if ((await this.sideOf(userId, childId)) !== 'CAREGIVER') throw new ForbiddenException('只有保母可以上傳契約照片');
    this.check(file);
    if ((await this.prisma.childContractPhoto.count({ where: { child_id: childId } })) >= MAX_CONTRACT_PHOTOS) throw new BadRequestException(`契約照片最多 ${MAX_CONTRACT_PHOTOS} 張`);
    // Personal data is covered before anything is kept; without that, nothing is kept.
    if (!this.redactor?.ready) throw new ServiceUnavailableException('自動遮個資還沒設定好，暫時不能上傳契約照片');
    let covered: Buffer;
    try {
      covered = (await this.redactor.redact(file!.buffer)).buffer;
    } catch (e: any) {
      this.logger.warn(`contract photo not covered: ${e?.message}`);
      throw new ServiceUnavailableException('這張照片沒辦法自動遮個資，所以沒有儲存。請稍後再試，或拍清楚一點再上傳');
    }
    const id = randomUUID();
    const key = `children/${childId}/contract/${id}.jpg`;
    await this.storage.put(key, covered, 'image/jpeg');
    await this.prisma.$transaction([
      this.prisma.childContractPhoto.create({ data: { id, child_id: childId, object_key: key, mime_type: 'image/jpeg', size: covered.length, uploaded_by: userId } }),
      // The parent checked the plan against the paper; new pages mean checking again.
      this.prisma.childRatePlan.updateMany({ where: { child_id: childId }, data: { parent_checked_by: null, parent_checked_at: null } }),
    ]);
    return this.listContract(userId, childId);
  }

  async removeContract(userId: string, childId: string, photoId: string) {
    if ((await this.sideOf(userId, childId)) !== 'CAREGIVER') throw new ForbiddenException('只有保母可以刪除契約照片');
    const row = await this.prisma.childContractPhoto.findFirst({ where: { id: photoId, child_id: childId } });
    if (!row) throw new NotFoundException('找不到這張照片');
    await this.prisma.$transaction([
      this.prisma.childContractPhoto.delete({ where: { id: row.id } }),
      this.prisma.childRatePlan.updateMany({ where: { child_id: childId }, data: { parent_checked_by: null, parent_checked_at: null } }),
    ]);
    await this.storage.remove(row.object_key).catch(() => undefined);
    return this.listContract(userId, childId);
  }

  /**
   * 收費方式草稿 from the contract photos. Nothing is saved: the caregiver checks every number in
   * the form and saves it herself, and the parents then check it against the paper as always.
   */
  async readContract(userId: string, childId: string): Promise<PlanDraft & { pages: number }> {
    if ((await this.sideOf(userId, childId)) !== 'CAREGIVER') throw new ForbiddenException('只有保母可以從契約照片帶入收費方式');
    if (!this.reader?.ready) throw new ServiceUnavailableException('讀取契約的功能還沒設定好，請先自己填寫');
    const rows = await this.prisma.childContractPhoto.findMany({ where: { child_id: childId }, orderBy: { created_at: 'asc' }, take: MAX_PAGES_READ });
    if (!rows.length) throw new BadRequestException('請先上傳契約照片');
    const pages = (await Promise.all(rows.map((r) => this.storage.get(r.object_key)))).filter((b): b is Buffer => Boolean(b));
    if (!pages.length) throw new NotFoundException('找不到契約照片');
    try {
      return { ...draftFromReading(await this.reader.read(pages)), pages: pages.length };
    } catch (e: any) {
      this.logger.warn(`contract not read: ${e?.message}`);
      throw new ServiceUnavailableException('這次沒辦法從照片讀取收費方式，請自己填寫，或把有收費條文的那幾頁拍清楚再試');
    }
  }

  // ------------------------------------------------------------ records

  private async eventOf(userId: string, eventId: string) {
    const ev = await this.prisma.careEvent.findUnique({ where: { id: eventId }, select: { id: true, child_id: true } });
    if (!ev) throw new NotFoundException('找不到這筆紀錄');
    const side = await this.sideOf(userId, ev.child_id);
    return { ev, side };
  }

  async addToEvent(userId: string, eventId: string, file: { buffer: Buffer } | undefined) {
    const { ev } = await this.eventOf(userId, eventId);
    const mime = this.check(file);
    if ((await this.prisma.careEventAttachment.count({ where: { event_id: ev.id } })) >= MAX_EVENT_PHOTOS) throw new BadRequestException(`一筆紀錄最多 ${MAX_EVENT_PHOTOS} 張照片`);
    const id = randomUUID();
    const key = `children/${ev.child_id}/events/${ev.id}/${id}.${EXT[mime]}`;
    await this.storage.put(key, file!.buffer, mime);
    await this.prisma.careEventAttachment.create({ data: { id, event_id: ev.id, object_key: key, mime_type: mime, size: file!.buffer.length, uploaded_by: userId } });
    return { id, photos: await this.eventPhotoIds(ev.id) };
  }

  async removeFromEvent(userId: string, eventId: string, photoId: string) {
    const { ev, side } = await this.eventOf(userId, eventId);
    const row = await this.prisma.careEventAttachment.findFirst({ where: { id: photoId, event_id: ev.id } });
    if (!row) throw new NotFoundException('找不到這張照片');
    if (side !== 'CAREGIVER' && row.uploaded_by !== userId) throw new ForbiddenException('只有上傳照片的人或保母可以刪除');
    await this.prisma.careEventAttachment.delete({ where: { id: row.id } });
    await this.storage.remove(row.object_key).catch(() => undefined);
    return { photos: await this.eventPhotoIds(ev.id) };
  }

  private async eventPhotoIds(eventId: string) {
    const rows = await this.prisma.careEventAttachment.findMany({ where: { event_id: eventId }, orderBy: { created_at: 'asc' }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  // ------------------------------------------------------------ serving

  /** The bytes of a photo, for someone who can see its child. */
  async read(userId: string, photoId: string): Promise<{ data: Buffer; mimeType: string }> {
    if (!/^[0-9a-f-]{36}$/i.test(photoId)) throw new NotFoundException('找不到這張照片');
    const contract = await this.prisma.childContractPhoto.findUnique({ where: { id: photoId } });
    let childId: string, key: string, mimeType: string;
    if (contract) {
      ({ child_id: childId, object_key: key, mime_type: mimeType } = contract);
    } else {
      const att = await this.prisma.careEventAttachment.findUnique({ where: { id: photoId }, include: { care_event: { select: { child_id: true } } } });
      if (!att) throw new NotFoundException('找不到這張照片');
      childId = att.care_event.child_id; key = att.object_key; mimeType = att.mime_type;
    }
    await this.sideOf(userId, childId);
    const data = await this.storage.get(key);
    if (!data) throw new NotFoundException('找不到這張照片');
    return { data, mimeType };
  }
}
