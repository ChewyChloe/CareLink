import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';

/** How long a link code made in the app can be posted in the group. */
export const LINK_CODE_MINUTES = 30;
export const LINK_WORD = '綁定';

export const GROUP_TEXT = {
  joined: `大家好，我是 CareLink。\n請保母在 CareLink 的「LINE 群組」按「產生綁定碼」，把「${LINK_WORD} 六位數字」貼到這個群組就連好了。`,
  linked: (names: string[]) => `已連結：${names.join('、')}。\n之後的提醒會發在這個群組；大家在這裡說的照護紀錄，CareLink 會直接記下來，不會再發一次。`,
  badCode: '這個綁定碼不對或已過期，請在 CareLink 重新產生。',
  notOwner: '請由產生綁定碼的保母本人貼上綁定碼。',
};

const activeCaregiver = (userId: string, now = new Date()) => ({
  user_id: userId, role: 'CAREGIVER', revoked_at: null, starts_at: { lte: now }, OR: [{ ends_at: null }, { ends_at: { gt: now } }],
});

/** Reads 綁定 123456 (half- or full-width digits, with or without a space). */
export function parseLinkText(text: string | undefined): string | null {
  if (!text) return null;
  const t = text.trim().replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0));
  const m = t.match(new RegExp(`^${LINK_WORD}\\s*(\\d{6})$`));
  return m ? m[1] : null;
}

/** Links a group to the children named in a code. Used by the webhook when the code is posted in a group. */
export async function linkGroupByCode(
  db: any,
  p: { channelId: string; lineGroupId: string; authorUserId: string | null; code: string; now?: Date },
): Promise<{ ok: boolean; reply: string; childIds?: string[] }> {
  const now = p.now || new Date();
  const code = await db.lineGroupLinkCode.findUnique({ where: { code: p.code } });
  if (!code || code.used_at || code.expires_at <= now) return { ok: false, reply: GROUP_TEXT.badCode };
  if (!p.authorUserId || code.created_by !== p.authorUserId) return { ok: false, reply: GROUP_TEXT.notOwner };
  const grants = await db.accessGrant.findMany({
    where: { ...activeCaregiver(code.created_by, now), child_id: { in: code.child_ids } },
    include: { child: { select: { id: true, display_alias: true, archived_at: true } } },
  });
  const children = grants.map((g: any) => g.child).filter((c: any) => c && !c.archived_at);
  if (!children.length) return { ok: false, reply: GROUP_TEXT.badCode };
  const used = await db.lineGroupLinkCode.updateMany({ where: { id: code.id, used_at: null }, data: { used_at: now } });
  if (used.count !== 1) return { ok: false, reply: GROUP_TEXT.badCode };
  const group = await db.lineGroup.upsert({
    where: { channel_id_line_group_id: { channel_id: p.channelId, line_group_id: p.lineGroupId } },
    create: { channel_id: p.channelId, line_group_id: p.lineGroupId },
    update: { left_at: null },
  });
  // In the order the caregiver picked them, not the order the database returns them.
  const ids = ([...new Map(children.map((c: any) => [c.id, c])).values()] as any[])
    .sort((a, b) => code.child_ids.indexOf(a.id) - code.child_ids.indexOf(b.id));
  for (const c of ids) {
    await db.lineGroupChild.upsert({
      where: { child_id: c.id },
      create: { child_id: c.id, group_id: group.id, linked_by: code.created_by },
      update: { group_id: group.id, linked_by: code.created_by, linked_at: now },
    });
  }
  return { ok: true, reply: GROUP_TEXT.linked(ids.map((c) => c.display_alias)), childIds: ids.map((c) => c.id) };
}

/** The account was removed from a group: its children go back to private messages. */
export async function markGroupLeft(db: any, channelId: string, lineGroupId: string, at = new Date()) {
  await db.lineGroup.updateMany({ where: { channel_id: channelId, line_group_id: lineGroupId, left_at: null }, data: { left_at: at } });
}

/** The linked group for a LINE group id, with its children, or null when it is not linked. */
export async function linkedGroup(db: any, channelId: string, lineGroupId: string) {
  const g = await db.lineGroup.findUnique({
    where: { channel_id_line_group_id: { channel_id: channelId, line_group_id: lineGroupId } },
    include: { children: { select: { child_id: true } } },
  });
  return g && !g.left_at && g.children.length ? g : null;
}

@Injectable()
export class LineGroupsService {
  constructor(private readonly prisma: PrismaService) {}

  private async assertCaregiver(userId: string, childIds: string[]) {
    if (!childIds.length) throw new BadRequestException('請選擇孩子');
    const n = await this.prisma.accessGrant.count({ where: { ...activeCaregiver(userId), child_id: { in: childIds } } });
    if (n < new Set(childIds).size) throw new ForbiddenException('只有照顧孩子的保母可以連結 LINE 群組');
  }

  /** A code the caregiver posts in the group as 「綁定 123456」. */
  async createCode(userId: string, childIds: string[]) {
    const ids = [...new Set(childIds)];
    await this.assertCaregiver(userId, ids);
    const expiresAt = new Date(Date.now() + LINK_CODE_MINUTES * 60_000);
    for (let i = 0; i < 5; i++) {
      const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
      try {
        await this.prisma.lineGroupLinkCode.create({ data: { code, created_by: userId, child_ids: ids, expires_at: expiresAt } });
        return { code, text: `${LINK_WORD} ${code}`, expiresAt: expiresAt.toISOString() };
      } catch (e: any) {
        if (e?.code !== 'P2002') throw e; // the same code is taken: draw another
      }
    }
    throw new BadRequestException('請再試一次');
  }

  /** Whether the child has a group, and which children share it. Any member of the child's care may look. */
  async status(userId: string, childId: string) {
    const now = new Date();
    const can = await this.prisma.accessGrant.count({
      where: { user_id: userId, child_id: childId, revoked_at: null, starts_at: { lte: now }, OR: [{ ends_at: null }, { ends_at: { gt: now } }] },
    });
    if (!can) throw new ForbiddenException('沒有這個孩子的權限');
    const link = await this.prisma.lineGroupChild.findUnique({
      where: { child_id: childId },
      include: { group: { include: { children: { include: { child: { select: { id: true, display_alias: true } } } } } } },
    });
    if (!link || link.group.left_at) return { linked: false, children: [] as Array<{ id: string; name: string }> };
    return {
      linked: true,
      linkedAt: link.linked_at.toISOString(),
      children: link.group.children.map((c) => ({ id: c.child.id, name: c.child.display_alias })),
    };
  }

  /** Notices for this child go back to private messages. */
  async unlink(userId: string, childId: string) {
    await this.assertCaregiver(userId, [childId]);
    await this.prisma.lineGroupChild.deleteMany({ where: { child_id: childId } });
    return { linked: false };
  }
}
