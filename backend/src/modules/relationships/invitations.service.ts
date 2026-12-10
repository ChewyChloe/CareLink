import { CONSENT_PURPOSE_CHILD_RECORDS, NOTICE_VERSION } from '../privacy/privacy.constants';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { GUARDIAN_SCOPES } from './children.service';
import { PrismaService } from '../../prisma/prisma.service';
import * as crypto from 'crypto';

export interface CreateInvitationDto {
  childId: string;
  /** Parents are the only ones invited: the caregiver owns the child. */
  targetRole?: 'GUARDIAN';
  sharedVia?: 'SHARE_TARGET_PICKER' | 'COPY_LINK' | 'DIRECT';
}

@Injectable()
export class InvitationsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Hashes a raw invitation token with SHA-256 for secure database storage.
   */
  hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  /** The caregiver's active grant for the child: only they invite and activate parents. */
  private caregiverGrant(userId: string, childId: string) {
    const now = new Date();
    return this.prisma.accessGrant.findFirst({
      where: {
        user_id: userId, child_id: childId, role: 'CAREGIVER', revoked_at: null,
        starts_at: { lte: now }, OR: [{ ends_at: null }, { ends_at: { gt: now } }],
      },
    });
  }

  /**
   * Caregiver creates a single-use, high-entropy invitation token.
   * Only token_hash is persisted in DB.
   */
  async createInvitation(caregiverUserId: string, dto: CreateInvitationDto) {
    if (dto.targetRole && dto.targetRole !== 'GUARDIAN') throw new BadRequestException('只能邀請家長');
    if (!(await this.caregiverGrant(caregiverUserId, dto.childId))) {
      throw new NotFoundException('只有照顧這個孩子的保母可以邀請家長');
    }

    // Generate 256-bit cryptographically secure token
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = this.hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000); // 48-hour expiration

    const invitation = await this.prisma.invitation.create({
      data: {
        child_id: dto.childId,
        inviter_id: caregiverUserId,
        token_hash: tokenHash,
        target_role: 'GUARDIAN',
        shared_via: dto.sharedVia || 'COPY_LINK',
        expires_at: expiresAt,
        status: 'PENDING',
      },
    });

    return {
      invitationId: invitation.id,
      token: rawToken,
      inviteUrl: `/accept-invite?token=${rawToken}`,
      expiresAt: invitation.expires_at,
      targetRole: invitation.target_role,
    };
  }

  /**
   * Authenticated invitee accepts the invitation via token.
   * NOTE: Acceptance does NOT grant child data access.
   */
  async acceptInvitation(inviteeUserId: string, rawToken: string, consent: boolean) {
    if (!rawToken) {
      throw new BadRequestException('Invitation token is required');
    }
    // A parent shares their child's records only with their own yes, on the current notice.
    if (consent !== true) {
      throw new BadRequestException('Consent to the privacy notice is required');
    }

    const tokenHash = this.hashToken(rawToken);
    const invitation = await this.prisma.invitation.findUnique({
      where: { token_hash: tokenHash },
    });

    if (!invitation) {
      throw new NotFoundException('Invitation not found or invalid');
    }

    if (invitation.status !== 'PENDING') {
      throw new BadRequestException(`Invitation is already ${invitation.status.toLowerCase()}`);
    }

    if (new Date() > invitation.expires_at) {
      await this.prisma.invitation.update({
        where: { id: invitation.id },
        data: { status: 'EXPIRED' },
      });
      throw new BadRequestException('Invitation has expired');
    }

    // Inviter cannot accept their own invitation
    if (invitation.inviter_id === inviteeUserId) {
      throw new BadRequestException('Cannot accept your own invitation');
    }

    // Mark as ACCEPTED and record accepted_by; NO ACCESS GRANTED YET
    const claim = await this.prisma.invitation.updateMany({
      where: { id: invitation.id, status: 'PENDING', expires_at: { gt: new Date() } },
      data: {
        status: 'ACCEPTED',
        accepted_by: inviteeUserId,
      },
    });

    if (claim.count !== 1) throw new BadRequestException('Invitation already used or expired');
    await this.prisma.consent.create({
      data: { user_id: inviteeUserId, child_id: invitation.child_id, purpose: CONSENT_PURPOSE_CHILD_RECORDS, notice_version: NOTICE_VERSION },
    });
    return {
      status: 'accepted',
      invitationId: invitation.id,
      childId: invitation.child_id,
      targetRole: invitation.target_role,
      message: 'Invitation accepted. Awaiting caregiver activation to grant access.',
    };
  }

  /**
   * Caregiver checks the code the parent shows and activates: the parent gets a GUARDIAN grant
   * under the caregiver's care relationship. No new relationship: the child already has one.
   */
  async activateInvitation(caregiverUserId: string, invitationId: string) {
    const invitation = await this.prisma.invitation.findUnique({ where: { id: invitationId } });
    if (!invitation) throw new NotFoundException('Invitation not found');

    const own = await this.caregiverGrant(caregiverUserId, invitation.child_id);
    if (!own) throw new ForbiddenException('只有照顧這個孩子的保母可以啟用邀請');
    if (invitation.accepted_by === caregiverUserId) throw new ForbiddenException('Invitee cannot activate their own invitation');
    if (invitation.status !== 'ACCEPTED' || !invitation.accepted_by) {
      throw new BadRequestException(`Cannot activate invitation with status '${invitation.status}'`);
    }
    const now = new Date();
    if (invitation.expires_at <= now) throw new BadRequestException('Invitation has expired');
    const parentId = invitation.accepted_by;

    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.invitation.updateMany({
        where: { id: invitation.id, status: 'ACCEPTED', expires_at: { gt: now } },
        data: { status: 'ACTIVE', approved_by: caregiverUserId, consumed_at: now },
      });
      if (claimed.count !== 1) throw new BadRequestException('Invitation already activated or expired');

      // A parent who already sees this child (say, invited twice) keeps the grant they have.
      const existing = await tx.accessGrant.findFirst({
        where: {
          user_id: parentId, child_id: invitation.child_id, role: 'GUARDIAN', revoked_at: null,
          starts_at: { lte: now }, OR: [{ ends_at: null }, { ends_at: { gt: now } }],
        },
      });
      const grant = existing || await tx.accessGrant.create({
        data: {
          user_id: parentId,
          child_id: invitation.child_id,
          relationship_id: own.relationship_id,
          role: 'GUARDIAN',
          scopes: GUARDIAN_SCOPES,
          starts_at: now,
        },
      });
      return { status: 'activated', relationshipId: own.relationship_id, grantId: grant.id, role: grant.role };
    });
  }

  async getInvitation(inviteeUserId: string, rawToken: string) {
    if (!/^[a-f0-9]{64}$/.test(rawToken)) throw new NotFoundException('Invalid invitation');
    const invitation = await this.prisma.invitation.findUnique({ where: { token_hash: this.hashToken(rawToken) }, include: { child: true } });
    if (!invitation || invitation.expires_at <= new Date() || invitation.inviter_id === inviteeUserId ||
      (invitation.status !== 'PENDING' && invitation.accepted_by !== inviteeUserId)) throw new NotFoundException('Invitation unavailable');
    return { childAlias: invitation.child.display_alias, inviter: '照顧孩子的保母', targetRole: invitation.target_role, status: invitation.status };
  }
  /** The caregiver takes back a link nobody has been let in with yet. */
  async cancelInvitation(caregiverUserId: string, invitationId: string) {
    const invitation = await this.prisma.invitation.findUnique({ where: { id: invitationId } });
    if (!invitation || !(await this.caregiverGrant(caregiverUserId, invitation.child_id))) throw new NotFoundException('Invitation not found');
    const res = await this.prisma.invitation.updateMany({ where: { id: invitationId, status: { in: ['PENDING', 'ACCEPTED'] } }, data: { status: 'REVOKED' } });
    if (res.count !== 1) throw new BadRequestException('這個邀請已經啟用或失效了');
    return { status: 'REVOKED' };
  }

  /** Parents who can see the child now, for the caregiver. Each is known by the same 6-character code as on the invitation. */
  async listParents(caregiverUserId: string, childId: string) {
    if (!(await this.caregiverGrant(caregiverUserId, childId))) throw new NotFoundException('Caregiver access required');
    const now = new Date();
    const grants = await this.prisma.accessGrant.findMany({
      where: { child_id: childId, role: { in: ['GUARDIAN', 'CO_PARENT'] }, revoked_at: null, OR: [{ ends_at: null }, { ends_at: { gt: now } }] },
      select: { id: true, user_id: true, role: true, starts_at: true }, orderBy: { starts_at: 'asc' },
    });
    return grants.map((g) => ({ id: g.id, code: g.user_id.slice(-6), role: g.role, since: g.starts_at }));
  }

  /** The caregiver stops a parent seeing the child: no more log, summaries or notices. Their past records stay. */
  async removeParent(caregiverUserId: string, childId: string, grantId: string) {
    if (!(await this.caregiverGrant(caregiverUserId, childId))) throw new NotFoundException('Caregiver access required');
    const g = await this.prisma.accessGrant.findFirst({ where: { id: grantId, child_id: childId, role: { in: ['GUARDIAN', 'CO_PARENT'] }, revoked_at: null } });
    if (!g) throw new NotFoundException('這位家長已經不在名單上');
    await this.prisma.accessGrant.update({ where: { id: g.id }, data: { revoked_at: new Date() } });
    return { removed: true };
  }

  async listInvitations(caregiverUserId: string, childId: string) {
    if (!(await this.caregiverGrant(caregiverUserId, childId))) throw new NotFoundException('Caregiver access required');
    return this.prisma.invitation.findMany({ where: { child_id: childId }, select: { id: true, status: true, target_role: true, accepted_by: true, expires_at: true }, orderBy: { created_at: 'desc' } });
  }

}
