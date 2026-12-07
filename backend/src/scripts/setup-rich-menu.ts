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
 *
 * With --if-changed (what the container runs on every start) it first asks LINE whether both
 * aliases already point at menus with this picture and these tap areas, and stops if so.
 */
import * as fs from 'fs';
import * as path from 'path';
import { PrismaClient } from '@prisma/client';
import { ALIAS, MenuRole, RICH_MENU_LINK_KIND, RichMenuApi, menuVersion, queueRichMenuLink, richMenuBody } from '../modules/line/rich-menu';

async function main() {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  const liffId = liffIdFromEnv();
  if (!token || !liffId) throw new Error('LINE_CHANNEL_ACCESS_TOKEN and VITE_LIFF_ID (or LINE_LIFF_ID) are required');
  const api = new RichMenuApi(token);
  // The LIFF ID is public (it is in every link), so it is safe to log; it helps when a tap fails.
  console.log(`rich menu buttons open https://liff.line.me/${liffId}/…`);
  const assets = path.resolve(__dirname, '../../assets/richmenu');
  const ids: Partial<Record<MenuRole, string>> = {};
  const roles: MenuRole[] = ['guardian', 'caregiver'];
  const images = Object.fromEntries(roles.map((r) => [r, fs.readFileSync(path.join(assets, `${r}.jpg`))])) as Record<MenuRole, Buffer>;
  const versions = Object.fromEntries(roles.map((r) => [r, menuVersion(r, liffId, images[r])])) as Record<MenuRole, string>;

  if (process.argv.includes('--if-changed')) {
    let current = true;
    for (const role of roles) {
      const alias = await api.getAlias(ALIAS[role]);
      const menu = alias.ok && alias.json?.richMenuId ? await api.get(alias.json.richMenuId) : null;
      if (menu?.json?.name !== `${ALIAS[role]}-${versions[role]}`) current = false;
    }
    if (current) {
      console.log('rich menus are up to date');
      return;
    }
  }

  for (const role of roles) {
    const created = await api.create(richMenuBody(role, liffId, versions[role]));
    if (!created.ok) throw new Error(`create ${role} menu failed (${created.status}): ${created.text}`);
    const id = created.json.richMenuId as string;
    const up = await api.uploadImage(id, images[role], 'image/jpeg');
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
