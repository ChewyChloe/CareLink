import { ForbiddenException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PHOTO_STORAGE, PhotoStorage } from '../photos/photo-storage';
import { CONSENT_PURPOSE_CHILD_RECORDS, CONSENT_PURPOSE_TERMS, NOTICE_VERSION } from './privacy.constants';

const activeGrant = () => ({ revoked_at: null, OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }] });

/** Agreeing to the notice, taking a child's records back, and deleting a child or an account. */
@Injectable()
export class PrivacyService {
  private readonly logger = new Logger(PrivacyService.name);

  constructor(private readonly prisma: PrismaService, @Inject(PHOTO_STORAGE) private readonly storage: PhotoStorage) {}

  /** True until this person has agreed to the terms and privacy notice now in force. */
  async needsAgreement(userId: string): Promise<boolean> {
    const agreed = await this.prisma.consent.findFirst({
      where: { user_id: userId, purpose: CONSENT_PURPOSE_TERMS, notice_version: NOTICE_VERSION, withdrawn_at: null },
      select: { id: true },
    });
    return !agreed;
  }

  async agree(userId: string) {
    if (await this.needsAgreement(userId)) {
      await this.prisma.consent.create({ data: { user_id: userId, purpose: CONSENT_PURPOSE_TERMS, notice_version: NOTICE_VERSION } });
    }
    return { agreed: true, noticeVersion: NOTICE_VERSION };
  }

  /** What this person has agreed to, child by child, for the 隱私與資料 page. */
  async summary(userId: string) {
    const grants = await this.prisma.accessGrant.findMany({
      where: { user_id: userId, ...activeGrant() },
      select: { role: true, child: { select: { id: true, display_alias: true, created_by: true, archived_at: true } } },
    });
    const consents = await this.prisma.consent.findMany({
      where: { user_id: userId, withdrawn_at: null },
      select: { purpose: true, child_id: true, notice_version: true, accepted_at: true },
    });
    const children = grants
      // An archived child is still shown to the caregiver who added it, to bring back or delete.
      .filter((g) => g.child && (!g.child.archived_at || (g.role === 'CAREGIVER' && g.child.created_by === userId)))
      .map((g) => {
        const own = g.role === 'CAREGIVER' && g.child.created_by === userId;
        const consent = consents.find((c) => c.child_id === g.child.id && c.purpose === CONSENT_PURPOSE_CHILD_RECORDS);
        return { id: g.child.id, alias: g.child.display_alias, role: g.role, canDelete: own, archivedAt: g.child.archived_at, consentedAt: consent?.accepted_at ?? null };
      });
    const terms = consents.find((c) => c.purpose === CONSENT_PURPOSE_TERMS && c.notice_version === NOTICE_VERSION);
    return { noticeVersion: NOTICE_VERSION, agreedAt: terms?.accepted_at ?? null, children };
  }

  /**
   * A parent takes back their yes for one child: their consent is marked withdrawn and they stop
   * seeing the child. The caregiver's own records stay with the caregiver; deleting those is asked of them.
   */
  async withdrawChildConsent(userId: string, childId: string) {
    const grants = await this.prisma.accessGrant.findMany({ where: { user_id: userId, child_id: childId, ...activeGrant() }, select: { id: true, role: true } });
    if (!grants.length) throw new NotFoundException('No access to this child');
    if (grants.some((g) => g.role === 'CAREGIVER')) throw new ForbiddenException('The caregiver deletes the child instead');
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.consent.updateMany({ where: { user_id: userId, child_id: childId, withdrawn_at: null }, data: { withdrawn_at: now } }),
      this.prisma.accessGrant.updateMany({ where: { id: { in: grants.map((g) => g.id) } }, data: { revoked_at: now } }),
    ]);
    return { withdrawn: true };
  }

  /** The caregiver who added an archived child brings it back. */
  async restoreChild(userId: string, childId: string) {
    const child = await this.prisma.child.findUnique({ where: { id: childId }, select: { created_by: true } });
    if (!child) throw new NotFoundException('Child not found');
    const owns = await this.prisma.accessGrant.findFirst({ where: { user_id: userId, child_id: childId, role: 'CAREGIVER', ...activeGrant() }, select: { id: true } });
    if (child.created_by !== userId || !owns) throw new ForbiddenException('Only the caregiver who added this child can bring it back');
    await this.prisma.child.update({ where: { id: childId }, data: { archived_at: null } });
    return { restored: true };
  }

  /** The caregiver who added the child deletes it and everything recorded about it, photos included. */
  async deleteChild(userId: string, childId: string) {
    const child = await this.prisma.child.findUnique({ where: { id: childId }, select: { id: true, created_by: true } });
    if (!child) throw new NotFoundException('Child not found');
    const owns = await this.prisma.accessGrant.findFirst({ where: { user_id: userId, child_id: childId, role: 'CAREGIVER', ...activeGrant() }, select: { id: true } });
    if (child.created_by !== userId || !owns) throw new ForbiddenException('Only the caregiver who added this child can delete it');
    await this.purgeChild(childId);
    return { deleted: true };
  }

  /**
   * Deletes this person's account: the children they added go with all their records, their access to
   * other children ends, the words of their LINE messages are erased, and their LINE identity is removed,
   * so signing in again starts a new, empty account. What they recorded in another caregiver's log stays
   * there without their name, because it is part of that child's record.
   */
  async deleteAccount(userId: string) {
    const own = await this.prisma.child.findMany({ where: { created_by: userId }, select: { id: true } });
    for (const c of own) await this.purgeChild(c.id);
    await this.prisma.$transaction([
      this.prisma.accessGrant.deleteMany({ where: { user_id: userId } }),
      this.prisma.consent.updateMany({ where: { user_id: userId, withdrawn_at: null }, data: { withdrawn_at: new Date() } }),
      this.prisma.dailyLogView.deleteMany({ where: { user_id: userId } }),
      this.prisma.sourceMessage.updateMany({ where: { author_user_id: userId }, data: { body_ciphertext: null } }),
      this.prisma.invitation.updateMany({ where: { accepted_by: userId, status: 'ACCEPTED' }, data: { status: 'CANCELLED' } }),
      this.prisma.authSession.deleteMany({ where: { user_id: userId } }),
      this.prisma.caregiverDocument.deleteMany({ where: { user_id: userId } }),
      this.prisma.complianceTask.deleteMany({ where: { user_id: userId } }),
      this.prisma.user.update({
        where: { id: userId },
        data: { line_sub: `deleted:${userId}`, display_name_ciphertext: null, city: null, oa_friendship_status: null, oa_friendship_checked_at: null, status: 'DELETED' },
      }),
    ]);
    this.logger.log(`account deleted (${own.length} children with it)`);
    return { deleted: true };
  }

  /** Every row about one child, in an order the foreign keys allow, then its photo files. */
  private async purgeChild(childId: string) {
    const rels = (await this.prisma.careRelationship.findMany({ where: { child_id: childId }, select: { id: true } })).map((r) => r.id);
    const byChild = { OR: [{ child_id: childId }, { relationship_id: { in: rels } }] };
    const [events, batches, tasks, drafts, contractPhotos] = await Promise.all([
      this.prisma.careEvent.findMany({ where: { child_id: childId }, select: { source_message_id: true, attachments: { select: { object_key: true } } } }),
      this.prisma.draftBatch.findMany({ where: byChild, select: { source_message_id: true } }),
      this.prisma.supplyTask.findMany({ where: { relationship_id: { in: rels } }, select: { source_message_id: true } }),
      this.prisma.supplyDraft.findMany({ where: byChild, select: { source_message_id: true } }),
      this.prisma.childContractPhoto.findMany({ where: { child_id: childId }, select: { object_key: true } }),
    ]);
    const messageIds = [...new Set([...events, ...batches, ...tasks, ...drafts].map((r) => r.source_message_id).filter((x): x is string => Boolean(x)))];
    const photoKeys = [...events.flatMap((e) => e.attachments.map((a) => a.object_key)), ...contractPhotos.map((p) => p.object_key)];

    await this.prisma.$transaction([
      this.prisma.careEvent.deleteMany({ where: { child_id: childId } }),
      this.prisma.attendanceSession.deleteMany({ where: { relationship_id: { in: rels } } }),
      this.prisma.supplyTask.deleteMany({ where: { relationship_id: { in: rels } } }),
      this.prisma.supplyDraft.deleteMany({ where: byChild }),
      this.prisma.draftBatch.deleteMany({ where: byChild }),
      this.prisma.careArrangement.deleteMany({ where: { child_id: childId } }),
      this.prisma.childBill.deleteMany({ where: { child_id: childId } }),
      this.prisma.childAbsence.deleteMany({ where: { child_id: childId } }),
      this.prisma.childRatePlan.deleteMany({ where: { child_id: childId } }),
      // Grants, relationships, invitations, consents, instructions, read marks, the LINE group link
      // and contract photo rows go with the child.
      this.prisma.child.delete({ where: { id: childId } }),
      // A LINE message about this child alone goes too; one that also speaks of another child stays for that child.
      this.prisma.sourceMessage.deleteMany({
        where: { id: { in: messageIds }, care_events: { none: {} }, draft_batches: { none: {} }, supply_tasks: { none: {} }, supply_drafts: { none: {} } },
      }),
    ]);
    for (const key of photoKeys) {
      try { await this.storage.remove(key); } catch { this.logger.warn('a photo file could not be removed; its row is already gone'); }
    }
  }
}
