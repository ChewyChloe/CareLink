import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import * as crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { queueRichMenuLink } from '../line/rich-menu';

type Tx = Prisma.TransactionClient | PrismaService;

const LINK_HOURS = 48;
const OPEN = ['PENDING', 'ACCEPTED'];

/** The 6 characters both caregivers see, to check they are letting in the right person. */
export const personCode = (userId: string) => userId.slice(-6);

const hash = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

/**
 * Two caregivers who work together. Once partners, each has a caregiver grant on every child the
 * other looks after (now and later), with the same rights. Ending it takes those grants back.
 * Grants made here carry partnership_id, so a caregiver's own grants are never touched.
 */
@Injectable()
export class PartnersService {
  constructor(private readonly prisma: PrismaService) {}

  /** The partnership the caregiver is in now, if any. */
  active(userId: string, tx: Tx = this.prisma) {
    return tx.caregiverPartnership.findFirst({ where: { status: 'ACTIVE', OR: [{ inviter_id: userId }, { partner_id: userId }] } });
  }

  /** The other caregiver of an active partnership, or null. */
  async partnerOf(userId: string, tx: Tx = this.prisma): Promise<string | null> {
    const p = await this.active(userId, tx);
    if (!p) return null;
    return p.inviter_id === userId ? p.partner_id : p.inviter_id;
  }

  private async isCaregiver(userId: string) {
    return (await this.prisma.accessGrant.count({ where: { user_id: userId, role: 'CAREGIVER', revoked_at: null } })) > 0;
  }

  /** What the caregiver's 「夥伴保母」 page shows. */
  async status(userId: string) {
    const now = new Date();
    const active = await this.active(userId);
    const invite = active ? null : await this.prisma.caregiverPartnership.findFirst({
      where: { inviter_id: userId, status: { in: OPEN }, expires_at: { gt: now } }, orderBy: { created_at: 'desc' },
    });
    const partner = active ? (active.inviter_id === userId ? active.partner_id! : active.inviter_id) : null;
    const shared = active ? await this.prisma.accessGrant.count({ where: { partnership_id: active.id, revoked_at: null } }) : 0;
    return {
      me: personCode(userId),
      partner: active ? { id: active.id, code: personCode(partner!), since: active.started_at, shared_children: shared } : null,
      invite: invite ? { id: invite.id, status: invite.status, expires_at: invite.expires_at, code: invite.partner_id ? personCode(invite.partner_id) : null } : null,
    };
  }

  /** A single-use link for the other caregiver. Only one partner at a time. */
  async invite(userId: string) {
    if (!(await this.isCaregiver(userId))) throw new ForbiddenException('只有保母可以邀請夥伴保母');
    if (await this.active(userId)) throw new BadRequestException('你已經有夥伴保母了，要先結束才能再邀請');
    await this.prisma.caregiverPartnership.updateMany({ where: { inviter_id: userId, status: { in: OPEN } }, data: { status: 'REVOKED' } });
    const token = crypto.randomBytes(32).toString('hex');
    const row = await this.prisma.caregiverPartnership.create({
      data: { inviter_id: userId, token_hash: hash(token), status: 'PENDING', expires_at: new Date(Date.now() + LINK_HOURS * 3600e3) },
    });
    return { id: row.id, token, inviteUrl: `/partner-invite?token=${token}`, expiresAt: row.expires_at };
  }

  private async byToken(token: string) {
    if (!/^[a-f0-9]{64}$/.test(token || '')) throw new NotFoundException('這個邀請連結不能用了');
    const row = await this.prisma.caregiverPartnership.findUnique({ where: { token_hash: hash(token) } });
    if (!row || row.expires_at <= new Date()) throw new NotFoundException('這個邀請連結不能用了');
    return row;
  }

  /** What the invited caregiver sees before saying yes. */
  async peek(userId: string, token: string) {
    const row = await this.byToken(token);
    if (row.inviter_id === userId || (row.status !== 'PENDING' && row.partner_id !== userId)) throw new NotFoundException('這個邀請連結不能用了');
    const children = await this.prisma.accessGrant.count({ where: { user_id: row.inviter_id, role: 'CAREGIVER', revoked_at: null, partnership_id: null } });
    return { status: row.status, inviter: personCode(row.inviter_id), me: personCode(userId), children };
  }

  /** The invited caregiver says yes. Nothing is shared until the inviter checks the code and confirms. */
  async accept(userId: string, token: string) {
    const row = await this.byToken(token);
    if (row.inviter_id === userId) throw new BadRequestException('不能接受自己的邀請');
    if (row.status === 'ACCEPTED' && row.partner_id === userId) return { status: 'ACCEPTED', code: personCode(userId) };
    if (row.status !== 'PENDING') throw new BadRequestException('這個邀請連結不能用了');
    if (await this.active(userId)) throw new BadRequestException('你已經有夥伴保母了，要先結束才能接受新的邀請');
    const claim = await this.prisma.caregiverPartnership.updateMany({ where: { id: row.id, status: 'PENDING' }, data: { status: 'ACCEPTED', partner_id: userId } });
    if (claim.count !== 1) throw new BadRequestException('這個邀請連結不能用了');
    return { status: 'ACCEPTED', code: personCode(userId) };
  }

  /** The inviter checks the code the other caregiver shows, then the children are shared both ways. */
  async confirm(userId: string, id: string) {
    const row = await this.prisma.caregiverPartnership.findUnique({ where: { id } });
    if (!row || row.inviter_id !== userId) throw new NotFoundException('找不到這個邀請');
    if (row.status !== 'ACCEPTED' || !row.partner_id) throw new BadRequestException('對方還沒按接受');
    if (row.expires_at <= new Date()) throw new BadRequestException('這個邀請已經過期了，請重新邀請');
    const partnerId = row.partner_id;
    const result = await this.prisma.$transaction(async (tx) => {
      if (await this.active(userId, tx) || await this.active(partnerId, tx)) throw new BadRequestException('其中一位已經有夥伴保母了');
      const now = new Date();
      const claimed = await tx.caregiverPartnership.updateMany({ where: { id, status: 'ACCEPTED' }, data: { status: 'ACTIVE', started_at: now } });
      if (claimed.count !== 1) throw new BadRequestException('這個邀請已經啟用或失效了');
      const shared = (await this.shareAll(tx, id, userId, partnerId)) + (await this.shareAll(tx, id, partnerId, userId));
      return { status: 'ACTIVE', shared_children: shared };
    });
    // The new partner may never have had a child: give them the caregiver menu in LINE.
    for (const u of [userId, partnerId]) { try { await queueRichMenuLink(this.prisma, u, 'caregiver'); } catch { /* retried at next login */ } }
    return result;
  }

  /** The inviter takes back a link nobody has been let in with yet. */
  async cancelInvite(userId: string, id: string) {
    const res = await this.prisma.caregiverPartnership.updateMany({ where: { id, inviter_id: userId, status: { in: OPEN } }, data: { status: 'REVOKED' } });
    if (res.count !== 1) throw new BadRequestException('這個邀請已經啟用或失效了');
    return this.status(userId);
  }

  /** Either caregiver ends it: each goes back to only the children they look after themselves. */
  async end(userId: string, id: string) {
    const row = await this.prisma.caregiverPartnership.findUnique({ where: { id } });
    if (!row || row.status !== 'ACTIVE' || (row.inviter_id !== userId && row.partner_id !== userId)) throw new NotFoundException('找不到這個夥伴關係');
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.caregiverPartnership.update({ where: { id }, data: { status: 'ENDED', ended_at: now, ended_by: userId } }),
      this.prisma.accessGrant.updateMany({ where: { partnership_id: id, revoked_at: null }, data: { revoked_at: now } }),
    ]);
    return this.status(userId);
  }

  /** Gives `to` a caregiver grant on each child `from` looks after themselves. Returns how many. */
  private async shareAll(tx: Tx, partnershipId: string, from: string, to: string) {
    const now = new Date();
    const own = await tx.accessGrant.findMany({
      where: { user_id: from, role: 'CAREGIVER', revoked_at: null, partnership_id: null, OR: [{ ends_at: null }, { ends_at: { gt: now } }] },
    });
    let n = 0;
    for (const g of own) if (await this.grant(tx, partnershipId, to, g)) n++;
    return n;
  }

  private async grant(tx: Tx, partnershipId: string, to: string, g: { child_id: string; relationship_id: string | null; scopes: string[] }) {
    const now = new Date();
    const has = await tx.accessGrant.findFirst({
      where: { user_id: to, child_id: g.child_id, role: 'CAREGIVER', revoked_at: null, OR: [{ ends_at: null }, { ends_at: { gt: now } }] },
    });
    if (has) return false;
    await tx.accessGrant.create({ data: {
      user_id: to, child_id: g.child_id, relationship_id: g.relationship_id, role: 'CAREGIVER', scopes: g.scopes, starts_at: now, partnership_id: partnershipId,
    } });
    return true;
  }

  /** A child a partner adds later is shared at once. */
  async shareNewChild(tx: Tx, ownerId: string, grant: { child_id: string; relationship_id: string | null; scopes: string[] }) {
    const p = await this.active(ownerId, tx);
    if (!p) return;
    const other = p.inviter_id === ownerId ? p.partner_id : p.inviter_id;
    if (other) await this.grant(tx, p.id, other, grant);
  }
}
