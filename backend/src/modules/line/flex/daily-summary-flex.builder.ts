import { DayDigest, fmtDuration } from '../../daily-summary/day-digest';
import { GLYPH_TEXT, GLYPH_WIDTH, TITLE_TEXT, TITLE_WIDTH, TYPE_HEIGHT } from './huninn-type';

/**
 * The evening summary as a swipeable LINE carousel of a few full cards:
 *   1. 今天的一天 – drop-off and pickup, and a 2×2 of the day's main numbers
 *   2. 吃喝睡     – milk, meals and naps on one timeline
 *   3. 照護與活動 – temperature, medicine, diapers and what the child did
 *   4. 記事       – the caregiver's notes and the button to the journal
 * Cream / cocoa / sun palette and the app's stickers. A card with nothing in it is left out.
 */
const C = {
  ink: '#633A28', ink2: '#805E4C', ink3: '#8A6A58', rule: '#E8D5BE',
  raised: '#FEFCF7', paper: '#FDF9EA', sun: '#FED139', sunSoft: '#FEF1BE', sunMid: '#FDE69D',
  okSoft: '#E3F2E0', sky: '#E0ECFD', peach: '#FEE4CD',
};
const MAX_ROWS = 8;
const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六'];

export interface DailySummaryInput {
  childAlias: string;
  digest: DayDigest;
  /** Opens the day's journal in the app. */
  appUrl?: string | null;
  /** HTTPS base the stickers are served from, e.g. https://app.example.com. No images without it. */
  assetBase?: string | null;
}

type Row = { time: string; icon: string; text: string };
type TitleKey = keyof typeof TITLE_TEXT;

/**
 * Titles and big numbers are drawn in 粉圓 (LINE text cannot use a custom font): fixed title
 * images, and numbers put together from one image per glyph. Plain text when there is no image host.
 */
const sized = (url: string, w: number, boxHeight: number) => ({
  type: 'image', url, flex: 0, align: 'start', aspectMode: 'fit',
  aspectRatio: `${w}:${TYPE_HEIGHT}`, size: `${Math.round((w / TYPE_HEIGHT) * boxHeight)}px`,
});
function typeTitle(base: string | null, key: TitleKey, boxHeight = 34) {
  return base ? sized(`${base}/line/type/title-${key}.png`, TITLE_WIDTH[key], boxHeight) : text(TITLE_TEXT[key], { size: 'xl', weight: 'bold' });
}
/** "270 ml" → glyph keys, or null when a character has no glyph image. */
export function glyphKeys(value: string): string[] | null {
  const keys: string[] = [];
  const byText = Object.entries(GLYPH_TEXT).sort((a, b) => b[1].length - a[1].length);
  for (let i = 0; i < value.length;) {
    const hit = byText.find(([, t]) => value.startsWith(t, i));
    if (!hit) return null;
    keys.push(hit[0]);
    i += hit[1].length;
  }
  return keys;
}
export function typeNumber(base: string | null, value: string, boxHeight: number, fallback: Record<string, any>) {
  const keys = base ? glyphKeys(value) : null;
  if (!base || !keys) return text(value, fallback);
  return {
    type: 'box', layout: 'horizontal', spacing: 'none', flex: 0,
    contents: keys.map((k) => sized(`${base}/line/type/g-${k}.png`, GLYPH_WIDTH[k], boxHeight)),
  };
}

const md = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return `${m}/${d}（${WEEKDAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}）`;
};
const text = (t: string, o: Record<string, any> = {}) => ({ type: 'text', text: t, color: C.ink, wrap: true, ...o });
const pill = (t: string, bg: string, color = C.ink) => ({
  type: 'box', layout: 'vertical', flex: 0, backgroundColor: bg, cornerRadius: 'xxl',
  paddingStart: 'md', paddingEnd: 'md', paddingTop: 'xs', paddingBottom: 'xs',
  contents: [text(t, { size: 'xs', color, wrap: false })],
});
const img = (base: string | null, name: string, size: string) =>
  base ? [{ type: 'image', url: `${base}/line/${name}.png`, size, aspectMode: 'fit', aspectRatio: '1:1', flex: 0 }] : [];
const vrule = (h: string) => ({ type: 'box', layout: 'vertical', flex: 0, width: '2px', height: h, backgroundColor: '#63402818', contents: [] });

/** The top of every card: who and which day, then the card's sticker and title. */
function header(input: DailySummaryInput, icon: string, title: TitleKey, sub?: string) {
  const base = input.assetBase || null;
  return [
    { type: 'box', layout: 'horizontal', alignItems: 'center', contents: [
      text(`CareLink・${input.childAlias}`, { size: 'xs', color: C.ink2, flex: 1, wrap: false }),
      pill(md(input.digest.date), C.raised, C.ink2),
    ] },
    { type: 'box', layout: 'horizontal', spacing: 'lg', margin: 'lg', alignItems: 'center', contents: [
      ...img(base, icon, '60px'), ...(base ? [vrule('48px')] : []),
      { type: 'box', layout: 'vertical', flex: 1, contents: [
        typeTitle(base, title),
        ...(sub ? [text(sub, { size: 'sm', color: C.ink2, margin: 'xs' })] : []),
      ] },
    ] },
  ];
}

/** Ruled time | sticker | text list on a white card. */
function timeline(input: DailySummaryInput, items: Row[]) {
  const base = input.assetBase || null;
  const contents: any[] = [];
  items.slice(0, MAX_ROWS).forEach((r, i) => {
    if (i) contents.push({ type: 'separator', color: C.rule, margin: 'sm' });
    contents.push({
      type: 'box', layout: 'horizontal', margin: i ? 'sm' : 'none', spacing: 'md', alignItems: 'center',
      contents: [text(r.time, { size: 'sm', color: C.ink2, flex: 0, wrap: false }), ...img(base, r.icon, '22px'), text(r.text, { size: 'sm', flex: 1 })],
    });
  });
  if (items.length > MAX_ROWS) contents.push(text(`還有 ${items.length - MAX_ROWS} 筆，打開日誌看全部`, { size: 'xs', color: C.ink3, margin: 'md' }));
  return { type: 'box', layout: 'vertical', backgroundColor: C.raised, cornerRadius: 'lg', paddingAll: 'md', margin: 'lg', contents };
}

/** One small number tile of the overview grid. */
function tile(base: string | null, icon: string, value: string, label: string) {
  return {
    type: 'box', layout: 'horizontal', flex: 1, spacing: 'sm', alignItems: 'center', backgroundColor: C.raised, cornerRadius: 'lg', paddingAll: 'md',
    contents: [...img(base, icon, '32px'), { type: 'box', layout: 'vertical', flex: 1, contents: [
      typeNumber(base, value, 24, { size: 'md', weight: 'bold', wrap: false }), text(label, { size: 'xxs', color: C.ink2, wrap: false }),
    ] }],
  };
}

function bubble(input: DailySummaryInput, bg: string, contents: any[], footer?: any) {
  const body: Record<string, any> = { type: 'box', layout: 'vertical', backgroundColor: bg, paddingAll: 'xl', contents };
  if (input.appUrl) body.action = { type: 'uri', label: '打開日誌', uri: input.appUrl };
  const b: Record<string, any> = { type: 'bubble', size: 'mega', body, styles: { body: { backgroundColor: bg } } };
  if (footer) { b.footer = footer; b.styles.footer = { backgroundColor: bg }; }
  return b;
}

export function buildDailySummaryCarousel(input: DailySummaryInput): Record<string, any> {
  const d = input.digest;
  const base = input.assetBase || null;
  const bubbles: any[] = [];

  // 1. Overview
  const span = [d.check_in && `${d.check_in} 到`, d.check_out && `${d.check_out.time} ${d.check_out.person ? `${d.check_out.person}接回` : '接回'}`].filter(Boolean).join('・');
  const tiles = [
    d.feeds.length ? tile(base, 'milk', d.feed_total_ml ? `${d.feed_total_ml} ml` : `${d.feeds.length} 次`, `喝奶 ${d.feeds.length} 次`) : null,
    d.sleeps.length ? tile(base, 'sleep', fmtDuration(d.sleep_total_minutes).replace(' 小時 ', 'h').replace(' 小時', 'h').replace(' 分', 'm'), `睡 ${d.sleeps.length} 次`) : null,
    d.meals.length ? tile(base, 'baby-food', `${d.meals.length} 餐`, '吃飯') : null,
    d.diapers ? tile(base, 'diaper', `${d.diapers} 次`, d.bowel_movements ? `換尿布・便 ${d.bowel_movements}` : '換尿布') : null,
  ].filter(Boolean) as any[];
  const grid: any[] = [];
  for (let i = 0; i < tiles.length; i += 2) {
    grid.push({ type: 'box', layout: 'horizontal', spacing: 'sm', margin: i ? 'sm' : 'lg', contents: tiles[i + 1] ? [tiles[i], tiles[i + 1]] : [tiles[i], { type: 'filler' }] });
  }
  bubbles.push(bubble(input, C.sunSoft, [
    ...header(input, 'mascot', 'day', span || undefined),
    ...grid,
    { type: 'box', layout: 'horizontal', margin: 'lg', alignItems: 'center', contents: [
      pill(`${d.total} 筆紀錄`, C.sunMid), { type: 'filler' },
      text('往右滑看看 →', { size: 'sm', color: C.ink2, flex: 0, wrap: false }),
    ] },
  ]));

  // 2. 吃喝睡
  const eatSleep: Row[] = [
    ...d.feeds.map((f) => ({ time: f.time, icon: 'milk', text: [f.ml ? `喝奶 ${f.ml} ml` : '喝奶', f.kind].filter(Boolean).join('・') })),
    ...d.meals.map((m) => ({ time: m.time, icon: 'baby-food', text: [m.text, m.completion].filter(Boolean).join('・') })),
    ...d.sleeps.map((s) => ({ time: s.start, icon: 'sleep', text: `睡到 ${s.end}・${fmtDuration(s.minutes)}` })),
  ].sort((a, b) => a.time.localeCompare(b.time));
  if (eatSleep.length) {
    const sub = [d.feed_total_ml && `奶 ${d.feed_total_ml} ml`, d.sleeps.length && `睡 ${fmtDuration(d.sleep_total_minutes)}`, d.meals.length && `${d.meals.length} 餐`].filter(Boolean).join('・');
    bubbles.push(bubble(input, C.okSoft, [...header(input, 'milk', 'eat-sleep', sub), timeline(input, eatSleep)]));
  }

  // 3. 照護與活動
  const care: Row[] = [
    ...d.temperatures.map((t) => ({ time: t.time, icon: 'temperature', text: `體溫 ${t.celsius}°C${t.site ? `・${t.site}` : ''}` })),
    ...d.medications.map((m) => ({ time: m.time, icon: 'medicine', text: `用藥・${m.text}` })),
    ...d.activities.map((a) => ({ time: a.time, icon: 'activity', text: a.text })),
  ].sort((a, b) => a.time.localeCompare(b.time));
  if (care.length || d.diapers || d.bowel_movements) {
    const sub = [d.diapers && `換尿布 ${d.diapers} 次`, d.bowel_movements && `大便 ${d.bowel_movements} 次`, d.activities.length && `${d.activities.length} 個活動`].filter(Boolean).join('・');
    bubbles.push(bubble(input, C.peach, [
      ...header(input, d.activities.length ? 'activity' : 'temperature', 'care', sub || undefined),
      ...(care.length ? [timeline(input, care)] : []),
    ]));
  }

  // 4. 記事 and the way into the journal
  if (d.notes.length || input.appUrl) {
    const notes = d.notes.slice(0, 3).map((n, i) => ({
      type: 'box', layout: 'vertical', backgroundColor: C.paper, cornerRadius: 'lg', paddingAll: 'md', margin: i ? 'sm' : 'lg',
      contents: [text(n.length > 120 ? `${n.slice(0, 120)}…` : n, { size: 'sm' })],
    }));
    const footer = input.appUrl ? {
      type: 'box', layout: 'vertical', paddingStart: 'xl', paddingEnd: 'xl', paddingBottom: 'xl',
      contents: [{ type: 'button', style: 'secondary', color: C.sun, height: 'md', action: { type: 'uri', label: '打開今日日誌', uri: input.appUrl } }],
    } : undefined;
    bubbles.push(bubble(input, C.raised, [
      ...header(input, d.notes.length ? 'message' : 'journal', d.notes.length ? 'notes' : 'journal', d.notes.length ? undefined : '每一筆紀錄，也可以留言給老師'),
      ...notes,
    ], footer));
  }

  return { type: 'carousel', contents: bubbles };
}

/** Short text for notifications and chat lists, e.g. 「湯圓 12/6 的一天：喝奶 450 ml、睡 1 小時 25 分、吃 1 餐」. */
export function dailySummaryAltText(childAlias: string, d: DayDigest) {
  const parts = [
    d.feeds.length && (d.feed_total_ml ? `喝奶 ${d.feed_total_ml} ml` : `喝奶 ${d.feeds.length} 次`),
    d.sleep_total_minutes && `睡 ${fmtDuration(d.sleep_total_minutes)}`,
    d.meals.length && `吃 ${d.meals.length} 餐`,
    d.activities.length && `${d.activities.length} 個活動`,
  ].filter(Boolean);
  const [, m, day] = d.date.split('-').map(Number);
  return `${childAlias} ${m}/${day} 的一天：${parts.length ? parts.join('、') : `${d.total} 筆紀錄`}`.slice(0, 400);
}
