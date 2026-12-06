import { liffIdFromEnv } from '../common/liff';
/**
 * Uploads the two CareLink rich menus to the LINE channel. Run once per channel, and again
 * whenever the menu images or tap areas change:
 *
 *   LINE_CHANNEL_ACCESS_TOKEN=… VITE_LIFF_ID=… DATABASE_URL=… npm run richmenu:setup
 *
 * For each menu it creates a new rich menu, uploads backend/assets/richmenu/<role>.jpg, points
 * the alias carelink-<role> at it and deletes the menu the alias pointed at before. The parent
 * menu becomes everyone's default. Everyone who looks after a child is queued to get the
 * caregiver menu again, since links to the old menus go with them.
 */
import * as fs from 'fs';
import * as path from 'path';
import { PrismaClient } from '@prisma/client';
import { ALIAS, MenuRole, RICH_MENU_LINK_KIND, RichMenuApi, queueRichMenuLink, richMenuBody } from '../modules/line/rich-menu';

async function main() {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  const liffId = liffIdFromEnv();
  if (!token || !liffId) throw new Error('LINE_CHANNEL_ACCESS_TOKEN and VITE_LIFF_ID (or LINE_LIFF_ID) are required');
  const api = new RichMenuApi(token);
  const assets = path.resolve(__dirname, '../../assets/richmenu');
  const ids: Partial<Record<MenuRole, string>> = {};

  for (const role of ['guardian', 'caregiver'] as MenuRole[]) {
    const created = await api.create(richMenuBody(role, liffId));
    if (!created.ok) throw new Error(`create ${role} menu failed (${created.status}): ${created.text}`);
    const id = created.json.richMenuId as string;
    const up = await api.uploadImage(id, fs.readFileSync(path.join(assets, `${role}.jpg`)), 'image/jpeg');
    if (!up.ok) {
      await api.delete(id);
      throw new Error(`upload ${role} image failed (${up.status}): ${up.text}`);
    }
    const before = await api.getAlias(ALIAS[role]);
    const previous = before.ok ? (before.json?.richMenuId as string | undefined) : undefined;
    const alias = previous ? await api.updateAlias(ALIAS[role], id) : await api.createAlias(ALIAS[role], id);
    if (!alias.ok) throw new Error(`alias ${ALIAS[role]} failed (${alias.status}): ${alias.text}`);
    if (previous && previous !== id) await api.delete(previous);
    ids[role] = id;
    console.log(`${role}: ${id}${previous ? ` (replaced ${previous})` : ''}`);
  }

  const def = await api.setDefault(ids.guardian!);
  if (!def.ok) throw new Error(`set default menu failed (${def.status}): ${def.text}`);
  console.log('parent menu is now the default');

  // Links to the deleted menus are gone: queue caregivers again.
  const prisma = new PrismaClient();
  try {
    await prisma.job.deleteMany({ where: { kind: RICH_MENU_LINK_KIND } });
    const now = new Date();
    const caregivers = await prisma.accessGrant.findMany({
      where: { role: 'CAREGIVER', revoked_at: null, starts_at: { lte: now }, OR: [{ ends_at: null }, { ends_at: { gt: now } }] },
      select: { user_id: true }, distinct: ['user_id'],
    });
    for (const c of caregivers) await queueRichMenuLink(prisma, c.user_id, 'caregiver');
    console.log(`queued the caregiver menu for ${caregivers.length} caregiver(s)`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
