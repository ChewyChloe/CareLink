#!/usr/bin/env node
/**
 * Draws the LINE rich menu (the big buttons under the chat): cream paper, six soft
 * hand-drawn pastel tiles, a sticker, a 粉圓 (Huninn) title and a short subtitle per tile.
 *
 * Usage (from the repo root, after `npm ci` in frontend/):  node scripts/render-rich-menu.mjs
 * Reads the stickers in backend/assets/richmenu/icons/ and the Huninn font from
 * frontend/node_modules/@fontsource/huninn. Writes backend/assets/richmenu/{guardian,caregiver}.jpg
 * (2500×1686, under LINE's 1 MB limit). Both roles share one picture; the tap areas in
 * backend/src/modules/line/rich-menu.ts follow the same 3×2 grid and order.
 */
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, 'backend/assets/richmenu');
const ICONS = path.join(OUT, 'icons');
const FONT_CSS = path.join(ROOT, 'frontend/node_modules/@fontsource/huninn/400.css');
const W = 2500, H = 1686;

// title, subtitle, sticker, tile colour — reading order, 3 per row. Keep in step with rich-menu.ts.
const TILES = [
  ['快速記錄', '喝奶・換布・睡眠', 'record', '#F9DF86'],
  ['寶寶時間軸', '今日作息與事件', 'timeline', '#CDE8C6'],
  ['用品交班', '物資補給・叮嚀交接', 'supplies', '#C9DDF3'],
  ['本月托育費', '時數試算・費用明細', 'billing', '#F8CFB0'],
  ['契約管理', '托育協議・履約權益', 'contract', '#DCCFEA'],
  ['個人設定', '幼兒名冊・授權管理', 'profile', '#FBE6A2'],
];
// Slightly different corners per tile, so they read as hand-cut paper rather than a grid of boxes.
const SHAPES = [
  '150px 190px 170px 210px / 180px 160px 200px 170px', '190px 160px 200px 150px / 160px 190px 170px 200px',
  '170px 200px 160px 190px / 190px 170px 160px 200px', '200px 160px 190px 170px / 170px 200px 180px 160px',
  '160px 190px 210px 160px / 200px 160px 190px 170px', '180px 170px 160px 200px / 160px 180px 200px 190px',
];

if (!fs.existsSync(FONT_CSS)) {
  console.error('Huninn font not found: run `npm ci` in frontend/ first.');
  process.exit(1);
}

const tile = ([title, sub, icon, colour], i) => `
  <div class="tile" style="--c:${colour};--r:${SHAPES[i]}">
    <img src="${pathToFileURL(path.join(ICONS, icon + '.webp'))}" alt="">
    <div class="title">${title}</div>
    <div class="sub">${sub}</div>
  </div>`;

const html = `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="${pathToFileURL(FONT_CSS)}">
<style>
  html, body { margin: 0; width: ${W}px; height: ${H}px; background: #FDF6E8; overflow: hidden; }
  body { font-family: 'Huninn', sans-serif; color: #5E3A26; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); grid-template-rows: repeat(2, 1fr);
          gap: 40px; padding: 48px 52px; box-sizing: border-box; width: 100%; height: 100%; }
  .tile { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center;
          background: var(--c); border-radius: var(--r); padding: 20px 10px 34px; }
  /* Paper grain: a faint noise texture over each tile, like crayon on card. */
  .tile::after { content: ''; position: absolute; inset: 0; border-radius: inherit; opacity: .22; mix-blend-mode: multiply;
                 background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .55  0 0 0 0 .45  0 0 0 0 .35  0 0 0 .55 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>"); }
  .tile img { width: 400px; height: 330px; object-fit: contain; margin-bottom: 26px; position: relative; z-index: 1; }
  .title { font-size: 128px; line-height: 1.1; letter-spacing: 6px; -webkit-text-stroke: 3px #5E3A26; position: relative; z-index: 1; }
  .sub { font-size: 62px; margin-top: 22px; letter-spacing: 2px; color: #6B4A36; position: relative; z-index: 1; }
</style></head><body><div class="grid">${TILES.map(tile).join('')}</div></body></html>`;

const tmp = path.join(OUT, '.render.html');
fs.writeFileSync(tmp, html);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(tmp).href);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.images].every((im) => im.complete && im.naturalWidth > 0));
  const jpg = await page.screenshot({ type: 'jpeg', quality: 88 });
  for (const name of ['guardian', 'caregiver']) {
    const file = path.join(OUT, `${name}.jpg`);
    fs.writeFileSync(file, jpg);
    console.log(file, Math.round(jpg.length / 1024), 'KB');
  }
} finally {
  await browser.close();
  fs.rmSync(tmp, { force: true });
}
