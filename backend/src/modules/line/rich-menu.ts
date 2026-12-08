/**
 * The two LINE rich menus (the big buttons under the chat). The images are drawn by
 * scripts/render-rich-menu.mjs; the tap areas here follow the same 3×2 grid, in reading order.
 * Everyone gets the parent menu by default; anyone who looks after a child gets the caregiver menu.
 */
import { createHash } from 'crypto';
import { withDesktopLinks } from '../../common/liff';

export type MenuRole = 'guardian' | 'caregiver';

export const RICH_MENU_SIZE = { width: 2500, height: 1686 };
export const ALIAS: Record<MenuRole, string> = { guardian: 'carelink-guardian', caregiver: 'carelink-caregiver' };
export const RICH_MENU_LINK_KIND = 'RICH_MENU_LINK';

/** The six tiles, in reading order: label (for screen readers and LINE's own list) and the app page each opens. */
const TILES = [
  { label: '快速記錄', path: '/entry' }, { label: '寶寶時間軸', path: '/timeline' }, { label: '用品交班', path: '/handoff' },
  { label: '本月托育費', path: '/billing' }, { label: '契約管理', path: '/billing/plan' }, { label: '個人設定', path: '/children' },
];
/** Both roles see the same six tiles for now; the two menus stay separate so they can differ later. */
export const MENU_TILES: Record<MenuRole, Array<{ label: string; path: string }>> = { guardian: TILES, caregiver: TILES };

/** The rich menu object LINE expects, with each tile opening its page in the mini app. */
export function richMenuBody(role: MenuRole, liffId: string, version?: string) {
  const colW = Math.floor(RICH_MENU_SIZE.width / 3);
  const rowH = Math.floor(RICH_MENU_SIZE.height / 2);
  return {
    size: RICH_MENU_SIZE,
    selected: true,
    name: version ? `${ALIAS[role]}-${version}` : ALIAS[role],
    chatBarText: 'CareLink 選單',
    areas: MENU_TILES[role].map((t, i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      return {
        bounds: {
          x: col * colW, y: row * rowH,
          width: col === 2 ? RICH_MENU_SIZE.width - 2 * colW : colW,
          height: row === 1 ? RICH_MENU_SIZE.height - rowH : rowH,
        },
        // On LINE for computers the tile opens the same page in the browser.
        action: withDesktopLinks({ type: 'uri', label: t.label, uri: `https://liff.line.me/${liffId}${t.path}` }),
      };
    }),
  };
}

/**
 * A short fingerprint of a menu's picture and tap areas. It goes into the menu's name, so a
 * later setup can tell whether LINE already has this exact menu and skip uploading it again.
 */
export function menuVersion(role: MenuRole, liffId: string, image: Buffer): string {
  return createHash('sha256').update(JSON.stringify(richMenuBody(role, liffId))).update(image).digest('hex').slice(0, 12);
}

/** Caregiver menu for anyone with an active caregiver grant; the parent menu for everyone else. */
export async function menuRoleFor(prisma: any, userId: string, now = new Date()): Promise<MenuRole> {
  const caring = await prisma.accessGrant.count({
    where: { user_id: userId, role: 'CAREGIVER', revoked_at: null, starts_at: { lte: now }, OR: [{ ends_at: null }, { ends_at: { gt: now } }] },
  });
  return caring > 0 ? 'caregiver' : 'guardian';
}

/**
 * Queues "show this person that menu". One job per person and menu, so it runs once,
 * and again only when their menu changes. `db` may be a transaction.
 */
export async function queueRichMenuLink(db: any, userId: string, role: MenuRole) {
  await db.job.createMany({
    data: [{ kind: RICH_MENU_LINK_KIND, dedupe_key: `richmenu:${userId}:${role}`, status: 'READY', payload_refs: { userId, role } }],
    skipDuplicates: true,
  });
}

/** Thin client for the rich menu endpoints of the LINE Messaging API. */
export class RichMenuApi {
  constructor(private readonly token: string, private readonly fetchImpl: typeof fetch = fetch) {}

  private async call(method: string, url: string, body?: unknown, contentType = 'application/json') {
    const res = await this.fetchImpl(url, {
      method,
      headers: { Authorization: `Bearer ${this.token}`, ...(body !== undefined ? { 'Content-Type': contentType } : {}) },
      body: body === undefined ? undefined : contentType === 'application/json' ? JSON.stringify(body) : (body as any),
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, json: text ? safeJson(text) : null, text };
  }

  create(body: unknown) { return this.call('POST', 'https://api.line.me/v2/bot/richmenu', body); }
  uploadImage(id: string, image: Buffer, type: 'image/jpeg' | 'image/png') {
    return this.call('POST', `https://api-data.line.me/v2/bot/richmenu/${id}/content`, image, type);
  }
  get(id: string) { return this.call('GET', `https://api.line.me/v2/bot/richmenu/${id}`); }
  delete(id: string) { return this.call('DELETE', `https://api.line.me/v2/bot/richmenu/${id}`); }
  getAlias(alias: string) { return this.call('GET', `https://api.line.me/v2/bot/richmenu/alias/${alias}`); }
  createAlias(alias: string, richMenuId: string) {
    return this.call('POST', 'https://api.line.me/v2/bot/richmenu/alias', { richMenuAliasId: alias, richMenuId });
  }
  updateAlias(alias: string, richMenuId: string) {
    return this.call('POST', `https://api.line.me/v2/bot/richmenu/alias/${alias}`, { richMenuId });
  }
  setDefault(id: string) { return this.call('POST', `https://api.line.me/v2/bot/user/all/richmenu/${id}`); }
  linkUser(lineUserId: string, id: string) { return this.call('POST', `https://api.line.me/v2/bot/user/${lineUserId}/richmenu/${id}`); }
}

function safeJson(t: string) { try { return JSON.parse(t); } catch { return null; } }
