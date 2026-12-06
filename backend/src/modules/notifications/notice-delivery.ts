import * as crypto from 'crypto';

/**
 * Where a child's notices go: the child's LINE group if it has one, otherwise a private message
 * to each person on the receiving side.
 */
export type Audience = 'PARENTS' | 'CAREGIVERS' | 'BOTH';
export interface NoticeTarget { key: string; to: string }

const ROLES: Record<Audience, string[]> = {
  PARENTS: ['GUARDIAN', 'CO_PARENT'],
  CAREGIVERS: ['CAREGIVER'],
  BOTH: ['GUARDIAN', 'CO_PARENT', 'CAREGIVER'],
};

/** The child's group, if one is linked and the account is still in it. */
export async function childGroup(db: any, childId: string) {
  const link = await db.lineGroupChild.findUnique({ where: { child_id: childId }, include: { group: true } });
  return link && !link.group.left_at ? link.group : null;
}

export async function noticeTargets(
  db: any,
  childId: string,
  opts: { audience: Audience; excludeUserId?: string | null; preferGroup?: boolean; now?: Date },
): Promise<NoticeTarget[]> {
  if (opts.preferGroup !== false) {
    const g = await childGroup(db, childId);
    if (g) return [{ key: `group:${g.id}`, to: g.line_group_id }];
  }
  const now = opts.now || new Date();
  const grants = await db.accessGrant.findMany({
    where: {
      child_id: childId, role: { in: ROLES[opts.audience] }, revoked_at: null,
      starts_at: { lte: now }, OR: [{ ends_at: null }, { ends_at: { gt: now } }],
      ...(opts.excludeUserId ? { user_id: { not: opts.excludeUserId } } : {}),
    },
    select: { user_id: true },
  });
  const ids = [...new Set(grants.map((g: any) => g.user_id))];
  if (!ids.length) return [];
  const users = await db.user.findMany({ where: { id: { in: ids }, status: 'ACTIVE' }, select: { id: true, line_sub: true } });
  return users.filter((u: any) => u.line_sub).map((u: any) => ({ key: u.id, to: u.line_sub }));
}

/** Pushes one card to each target not yet in `sent`; adds those that went out. Returns whether any failed. */
export async function pushToTargets(
  line: { pushFlexMessage: (to: string, alt: string, flex: any, retryKey?: string) => Promise<boolean> },
  targets: NoticeTarget[], alt: string, flex: any, sent: Set<string>, seed: string,
): Promise<boolean> {
  let failed = false;
  for (const t of targets) {
    if (sent.has(t.key)) continue;
    if (await line.pushFlexMessage(t.to, alt, flex, retryKey(`${seed}:${t.key}`))) sent.add(t.key); else failed = true;
  }
  return failed;
}

/** LINE's retry key must be a UUID: a stable one per notice and target. */
export function retryKey(seed: string) {
  const h = crypto.createHash('sha256').update(`notice:${seed}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
