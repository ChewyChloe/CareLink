import { DayDigest, fmtDuration } from '../../daily-summary/day-digest';

/**
 * The evening summary as a swipeable LINE carousel: a cover card, one card per kind of
 * record that happened today, and a last card that opens the day's journal.
 * Cream / cocoa / sun palette and the app's stickers. Only cards with records are shown.
 */
const C = {
  ink: '#633A28', ink2: '#805E4C', ink3: '#8A6A58', rule: '#E8D5BE',
  raised: '#FEFCF7', paper: '#FDF9EA', sun: '#FED139', sunSoft: '#FEF1BE', sunMid: '#FDE69D',
  okSoft: '#E3F2E0', okChip: '#CCE7CE', ok: '#2F6B49', sky: '#E0ECFD', peach: '#FEE4CD',
};
const MAX_ROWS = 5;
const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六'];

export interface DailySummaryInput {
  childAlias: string;
  digest: DayDigest;
  /** Opens the day's journal in the app. */
  appUrl?: string | null;
  /** HTTPS base the stickers are served from, e.g. https://app.example.com. No images without it. */
  assetBase?: string | null;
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

function sticker(base: string | null, name: string, size = '76px') {
  return base ? { type: 'image', url: `${base}/line/${name}.png`, size, aspectMode: 'fit', aspectRatio: '1:1', flex: 0 } : null;
}

/** Ruled list of time | text rows on a white card, with "還有 N 筆" past five. */
function rows(items: Array<[string, string]>) {
  const shown = items.slice(0, MAX_ROWS);
  const contents: any[] = [];
  shown.forEach(([time, t], i) => {
    if (i) contents.push({ type: 'separator', color: C.rule, margin: 'sm' });
    contents.push({
      type: 'box', layout: 'horizontal', margin: i ? 'sm' : 'none', spacing: 'md',
      contents: [text(time, { size: 'sm', color: C.ink2, flex: 0, wrap: false }), text(t, { size: 'sm', flex: 1 })],
    });
  });
  if (items.length > MAX_ROWS) contents.push(text(`還有 ${items.length - MAX_ROWS} 筆，打開日誌看全部`, { size: 'xs', color: C.ink3, margin: 'md' }));
  return { type: 'box', layout: 'vertical', backgroundColor: C.raised, cornerRadius: 'lg', paddingAll: 'md', margin: 'lg', contents };
}

function card(p: {
  input: DailySummaryInput; bg: string; icon: string; value: string; label: string;
  list?: Array<[string, string]>; extra?: any[]; footer?: any;
}) {
  const base = p.input.assetBase || null;
  const img = sticker(base, p.icon);
  const head = {
    type: 'box', layout: 'horizontal', spacing: 'lg', margin: 'lg', alignItems: 'center',
    contents: [
      ...(img ? [img, { type: 'box', layout: 'vertical', flex: 0, width: '2px', height: '56px', backgroundColor: '#63402818', contents: [] }] : []),
      { type: 'box', layout: 'vertical', flex: 1, contents: [
        // Numbers are big; a sentence is one size down so it fits on two lines.
        text(p.value, { size: /\d/.test(p.value) ? 'xxl' : 'xl', weight: 'bold', wrap: true }),
        text(p.label, { size: 'sm', color: C.ink2 }),
      ] },
    ],
  };
  const body: Record<string, any> = {
    type: 'box', layout: 'vertical', backgroundColor: p.bg, paddingAll: 'xl',
    contents: [
      { type: 'box', layout: 'horizontal', alignItems: 'center', contents: [
        text(`CareLink・${p.input.childAlias}`, { size: 'xs', color: C.ink2, flex: 1, wrap: false }),
        pill(md(p.input.digest.date), C.raised, C.ink2),
      ] },
      head,
      ...(p.list?.length ? [rows(p.list)] : []),
      ...(p.extra || []),
    ],
  };
  if (p.input.appUrl) body.action = { type: 'uri', label: '打開日誌', uri: p.input.appUrl };
  const bubble: Record<string, any> = { type: 'bubble', size: 'mega', body, styles: { body: { backgroundColor: p.bg } } };
  if (p.footer) {
    bubble.footer = p.footer;
    bubble.styles.footer = { backgroundColor: p.bg };
  }
  return bubble;
}

export function buildDailySummaryCarousel(input: DailySummaryInput): Record<string, any> {
  const d = input.digest;
  const bubbles: any[] = [];

  // Cover: arrival, pickup and how much was recorded.
  const span = [d.check_in && `${d.check_in} 到`, d.check_out && `${d.check_out.time} ${d.check_out.person ? `${d.check_out.person}接回` : '接回'}`].filter(Boolean).join('・');
  bubbles.push(card({
    input, bg: C.sunSoft, icon: 'mascot', value: `${input.childAlias}今天的一天`, label: span || `今天有 ${d.total} 筆紀錄`,
    extra: [{
      type: 'box', layout: 'horizontal', spacing: 'sm', margin: 'xl',
      contents: [pill(`${d.total} 筆紀錄`, C.sunMid), { type: 'filler' }, text('往右滑看看 →', { size: 'sm', color: C.ink2, flex: 0, wrap: false, gravity: 'center' })],
    }],
  }));

  if (d.feeds.length) {
    bubbles.push(card({
      input, bg: C.okSoft, icon: 'milk',
      value: d.feed_total_ml ? `${d.feed_total_ml} ml` : `${d.feeds.length} 次`,
      label: d.feed_total_ml ? `喝奶 ${d.feeds.length} 次` : '喝奶',
      list: d.feeds.map((f) => [f.time, [f.ml ? `${f.ml} ml` : '喝奶', f.kind].filter(Boolean).join('・')]),
    }));
  }
  if (d.sleeps.length) {
    bubbles.push(card({
      input, bg: C.sky, icon: 'sleep', value: fmtDuration(d.sleep_total_minutes), label: `睡了 ${d.sleeps.length} 次`,
      list: d.sleeps.map((s) => [`${s.start}–${s.end}`, fmtDuration(s.minutes)]),
    }));
  }
  if (d.meals.length) {
    bubbles.push(card({
      input, bg: C.peach, icon: 'baby-food', value: `${d.meals.length} 餐`, label: '吃飯',
      list: d.meals.map((m) => [m.time, [m.text, m.completion].filter(Boolean).join('・')]),
    }));
  }
  if (d.diapers || d.bowel_movements) {
    bubbles.push(card({
      input, bg: C.okSoft, icon: 'diaper', value: `${d.diapers} 次`, label: d.bowel_movements ? `換尿布・大便 ${d.bowel_movements} 次` : '換尿布',
    }));
  }
  if (d.temperatures.length || d.medications.length) {
    const last = d.temperatures[d.temperatures.length - 1];
    bubbles.push(card({
      input, bg: C.peach, icon: d.temperatures.length ? 'temperature' : 'medicine',
      value: last ? `${last.celsius}°C` : `用藥 ${d.medications.length} 次`,
      label: last ? `最後一次量體溫 ${last.time}` : '用藥',
      list: [
        ...d.temperatures.map((t): [string, string] => [t.time, `${t.celsius}°C${t.site ? `・${t.site}` : ''}`]),
        ...d.medications.map((m): [string, string] => [m.time, `用藥・${m.text}`]),
      ].sort((a, b) => a[0].localeCompare(b[0])),
    }));
  }
  if (d.activities.length) {
    bubbles.push(card({
      input, bg: C.sunSoft, icon: 'activity', value: `${d.activities.length} 個活動`, label: '今天玩了什麼',
      list: d.activities.map((a) => [a.time, a.text]),
    }));
  }
  if (d.notes.length) {
    bubbles.push(card({
      input, bg: C.raised, icon: 'message', value: '今天的記事', label: `${d.notes.length} 則`,
      extra: d.notes.slice(0, 3).map((n) => ({ type: 'box', layout: 'vertical', backgroundColor: C.paper, cornerRadius: 'lg', paddingAll: 'md', margin: 'md', contents: [text(n.length > 120 ? `${n.slice(0, 120)}…` : n, { size: 'sm' })] })),
    }));
  }

  // Last card: open the journal, where the parent can read everything and leave a message.
  if (input.appUrl) {
    bubbles.push(card({
      input, bg: C.paper, icon: 'journal', value: '看完整日誌', label: '每一筆紀錄，也可以留言給老師',
      footer: {
        type: 'box', layout: 'vertical', paddingStart: 'xl', paddingEnd: 'xl', paddingBottom: 'xl',
        contents: [{ type: 'button', style: 'secondary', color: C.sun, height: 'md', action: { type: 'uri', label: '打開今日日誌', uri: input.appUrl } }],
      },
    }));
  }

  return { type: 'carousel', contents: bubbles.slice(0, 12) };
}

/** Short text for notifications and chat lists, e.g. 「湯圓 12/6：喝奶 450 ml、睡 1 小時 25 分、吃 1 餐」. */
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
