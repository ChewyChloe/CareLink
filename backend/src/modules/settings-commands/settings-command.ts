/**
 * Settings said in a LINE message instead of tapped in the app. Each parser reads one kind of
 * setting and returns null for anything else, so ordinary care messages go on to the AI.
 * Nothing here guesses: a number or date that is not in the words is not filled in.
 */

const DIGITS: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
export const tidy = (s: string) => s.replace(/[\u3000\s]+/g, ' ').replace(/[！!。～~]+$/g, '').trim();
export const taipei = (d: Date) => new Date(d.getTime() + 8 * 3600_000);
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const validDate = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};

/** "三" → 3, "十二" → 12, "二十五" → 25, "12" → 12. */
export function smallNumber(raw: string): number | null {
  if (/^\d+$/.test(raw)) return Number(raw);
  const m = /^([一二兩三四五六七八九])?(十)?([一二三四五六七八九])?$/.exec(raw);
  if (!m || !raw) return null;
  if (!m[2]) return m[1] && !m[3] ? DIGITS[m[1]] : null;
  return (m[1] ? DIGITS[m[1]] : 1) * 10 + (m[3] ? DIGITS[m[3]] : 0);
}

// ------------------------------------------------------------------ 新增寶寶

export interface AddChildCommand { alias: string; birthDate?: string }

/**
 * 「新增寶寶 湯圓」「新增寶寶湯圓 生日 2025/3/2」「加一個寶寶叫湯圓」.
 * A birth date is kept only when it is a real date; a year must be written out.
 */
export function parseAddChild(text: string): AddChildCommand | null {
  const t = tidy(text);
  const m = /^(?:新增|加入|建立|加)(?:一個|一位|1個)?(?:新)?(?:寶寶|小孩|孩子|小朋友)\s*[:：,，]?\s*(?:叫做?|名字是|是)?\s*(.+)$/.exec(t);
  if (!m) return null;
  let rest = m[1].trim();
  let birthDate: string | undefined;
  const b = /[（(,，\s]*(?:生日|出生|生於)?\s*[:：是]?\s*(\d{4})\s*[/\-.年]\s*(\d{1,2})\s*[/\-.月]\s*(\d{1,2})\s*[日號]?\s*(?:生日|出生)?[）)]?$/.exec(rest);
  if (b) {
    const [y, mo, d] = [Number(b[1]), Number(b[2]), Number(b[3])];
    if (validDate(y, mo, d)) birthDate = iso(y, mo, d);
    rest = rest.slice(0, b.index).trim();
  }
  rest = rest.replace(/^[「『"]|[」』"]$/g, '').replace(/[（(].*$/, '').trim();
  if (!rest || rest.length > 20 || /[\d:：]/.test(rest)) return null;
  return { alias: rest, ...(birthDate ? { birthDate } : {}) };
}

/**
 * A birthday that cannot be right: in the future, or more than 12 years back (CareLink is for
 * babies and young children). Returns what is wrong, or null.
 */
export function birthDateProblem(birthDate: string, now: Date): string | null {
  const today = taipei(now).toISOString().slice(0, 10);
  if (birthDate > today) return '生日是未來的日期';
  const y = Number(today.slice(0, 4)) - 12;
  if (birthDate < `${y}${today.slice(4)}`) return '生日是 12 年以前';
  return null;
}

// ------------------------------------------------------------------ 邀請家長

/** 「邀請家長」「邀請湯圓的家長」「湯圓邀請爸媽」. The child is found by name in the message. */
export function parseInviteParents(text: string): { named: string | null } | null {
  const t = tidy(text);
  const a = /^(?:我要|幫我)?邀請\s*(.*?)\s*的?(?:家長|爸媽|爸爸|媽媽|父母)(?:加入)?$/.exec(t);
  const b = /^(.+?)\s*(?:要)?邀請\s*(?:家長|爸媽|爸爸|媽媽|父母)(?:加入)?$/.exec(t);
  const name = a ? a[1] : b ? b[1] : null;
  if (name === null) return null;
  return { named: name.replace(/的$/, '').trim() || null };
}

// ------------------------------------------------------------------ 休假日

export interface DaysOffCommand {
  /** YYYY-MM-DD, every date in the range. */
  dates: string[];
  /** true = 休假, false = 照常上班, null = take back what the caregiver set. */
  isHoliday: boolean | null;
}

export function dateWord(raw: string, now: Date): { y: number; m: number; d: number } | null {
  const today = taipei(now);
  const base = { y: today.getUTCFullYear(), m: today.getUTCMonth() + 1, d: today.getUTCDate() };
  const shift = (days: number) => {
    const t = new Date(Date.UTC(base.y, base.m - 1, base.d + days));
    return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
  };
  if (raw === '今天') return base;
  if (raw === '明天') return shift(1);
  if (raw === '後天') return shift(2);
  const m = /^(?:(\d{4})\s*[/\-.年]\s*)?(\d{1,2}|[一二三四五六七八九十]+)\s*[/\-.月]\s*(\d{1,2}|[一二三四五六七八九十]+)\s*[日號]?$/.exec(raw);
  if (!m) return null;
  const mo = smallNumber(m[2]);
  const d = smallNumber(m[3]);
  if (!mo || !d) return null;
  let y = m[1] ? Number(m[1]) : base.y;
  // 「1/3 休假」 said in December is next January.
  if (!m[1] && (mo < base.m - 1 || (mo === base.m - 1 && base.m === 12))) y += 1;
  if (!m[1] && base.m === 12 && mo <= 2) y = base.y + 1;
  return validDate(y, mo, d) ? { y, m: mo, d } : null;
}

export const DATE = String.raw`(?:\d{4}\s*[/\-.年]\s*)?(?:\d{1,2}|[一二三四五六七八九十]+)\s*[/\-.月]\s*(?:\d{1,2}|[一二三四五六七八九十]+)\s*[日號]?|今天|明天|後天`;

/**
 * 「12/24 休假」「12/24-12/26 休」「12月24日 放假」「明天休息」「12/24 照常上班」「取消 12/24 休假」.
 * Only the caregiver's own days: 「湯圓明天請假」 is the child staying home and is not read here.
 */
export function parseDaysOff(text: string, now: Date): DaysOffCommand | null {
  const t = tidy(text).replace(/^(?:我|保母)\s*/, '');
  const re = new RegExp(String.raw`^(取消|不要)?\s*(${DATE})\s*(?:[-~到至]\s*(${DATE}))?\s*(?:要|會|我)?\s*(休假|放假|公休|休息|休|不休假?|照常上班|照常|上班|有開|不放假)\s*(?:一天|喔|哦|了)?$`);
  const m = re.exec(t);
  if (!m) return null;
  const from = dateWord(m[2].replace(/\s/g, ''), now);
  const to = m[3] ? dateWord(m[3].replace(/\s/g, ''), now) : from;
  if (!from || !to) return null;
  const start = Date.UTC(from.y, from.m - 1, from.d);
  let end = Date.UTC(to.y, to.m - 1, to.d);
  // 「12/30-1/2」: the end is in the next year.
  if (end < start && !m[3]?.match(/^\d{4}/)) end = Date.UTC(to.y + 1, to.m - 1, to.d);
  const days = Math.round((end - start) / 86400_000);
  if (days < 0 || days > 31) return null;
  const dates = Array.from({ length: days + 1 }, (_, i) => new Date(start + i * 86400_000).toISOString().slice(0, 10));
  const word = m[4];
  const working = /不休|照常|上班|有開|不放假/.test(word);
  return { dates, isHoliday: m[1] ? null : !working };
}

// ------------------------------------------------------------------ 通知項目

/** What each record kind is called in a message, for the notice settings. */
export const NOTICE_KINDS: Array<{ types: string[]; label: string; words: RegExp }> = [
  { types: ['FEED'], label: '喝奶', words: /喝奶|餵奶|奶/ },
  { types: ['MEAL'], label: '副食品', words: /副食品|吃飯|用餐|吃東西|餐/ },
  { types: ['SLEEP_START', 'SLEEP_END'], label: '睡覺', words: /睡覺|午睡|睡/ },
  { types: ['DIAPER'], label: '換尿布', words: /尿布|尿濕/ },
  { types: ['BOWEL_MOVEMENT'], label: '排便', words: /排便|便便|大便/ },
  { types: ['TEMPERATURE'], label: '體溫', words: /體溫|量體溫/ },
  { types: ['MEDICATION'], label: '用藥', words: /用藥|吃藥|餵藥|藥/ },
  { types: ['GROWTH_MEASUREMENT'], label: '身高體重', words: /身高|體重|頭圍/ },
  { types: ['HEALTH'], label: '生病受傷', words: /生病|受傷|身體狀況|感冒|發燒|跌倒/ },
  { types: ['HYGIENE'], label: '洗澡清潔', words: /洗澡|清潔/ },
  { types: ['ACTIVITY'], label: '活動', words: /活動/ },
  { types: ['NOTE'], label: '叮嚀', words: /叮嚀|備註/ },
  { types: ['CHECK_IN', 'CHECK_OUT'], label: '接送', words: /接送|送到|接走|到達|簽到|簽退/ },
];

export interface NoticeCommand {
  /** null = only show what is sent now. */
  on: string[] | null;
  off: string[] | null;
}

/**
 * 「喝奶也要通知」「體溫要馬上通知」「喝奶不用通知」「換尿布、喝奶都不要通知」「通知項目」.
 * Every kind named in a clause gets that clause's yes or no.
 */
export function parseNoticeSettings(text: string): NoticeCommand | null {
  const t = tidy(text);
  if (/^(?:現在)?(?:有)?(?:哪些)?(?:通知項目|通知設定|會通知什麼|通知哪些)[？?]?$/.test(t)) return { on: null, off: null };
  if (!/通知/.test(t)) return null;
  const on = new Set<string>();
  const off = new Set<string>();
  for (const clause of t.split(/[，,。；;\n]+/)) {
    const m = /^(.*?)(?:都|也|就)?\s*(不用|不要|別|不必|取消|關掉|停止|要|需要|請|打開|開啟)?\s*(?:馬上|即時|立刻|立即|直接)?\s*通知(?:我|家長|保母|我們)?(?:了|喔|哦)?$/.exec(clause.trim());
    if (!m) continue;
    const kinds = NOTICE_KINDS.filter((k) => k.words.test(m[1]));
    if (!kinds.length) continue;
    const no = Boolean(m[2] && /不|別|取消|關|停/.test(m[2]));
    for (const k of kinds) for (const type of k.types) (no ? off : on).add(type);
  }
  if (!on.size && !off.size) return null;
  return { on: [...on], off: [...off] };
}

export const DEFAULT_NOTICE_TYPES = ['HEALTH', 'TEMPERATURE'];

/** The child's notice list after the change; kinds keep the order of NOTICE_KINDS. */
export function applyNoticeChange(current: string[], cmd: NoticeCommand): string[] {
  const set = new Set(current);
  for (const t of cmd.on || []) set.add(t);
  for (const t of cmd.off || []) set.delete(t);
  return NOTICE_KINDS.flatMap((k) => k.types).filter((t) => set.has(t));
}

export function noticeLabels(types: string[]): string[] {
  return NOTICE_KINDS.filter((k) => k.types.some((t) => types.includes(t))).map((k) => (k.types.includes('TEMPERATURE') ? '體溫（37.5 度以上）' : k.label));
}

// ------------------------------------------------------------------ 收費方式

/** One price or time in the rate plan, with a short key that fits in a LINE button. */
export interface RateField { key: string; label: string; kind: 'money' | 'time' | 'minutes' | 'weekdays' | 'day' | 'ratio' | 'bonus' | 'template' }

export const RATE_FIELDS: Record<string, RateField> = {
  ma: { key: 'ma', label: '月費', kind: 'money' },
  ms: { key: 'ms', label: '日托開始', kind: 'time' },
  me: { key: 'me', label: '日托結束', kind: 'time' },
  wd: { key: 'wd', label: '日托星期', kind: 'weekdays' },
  ot: { key: 'ot', label: '延托每小時', kind: 'money' },
  tw: { key: 'tw', label: '平日臨托每小時', kind: 'money' },
  twd: { key: 'twd', label: '平日臨托一天', kind: 'money' },
  th: { key: 'th', label: '假日臨托每小時', kind: 'money' },
  thd: { key: 'thd', label: '假日臨托一天', kind: 'money' },
  nw: { key: 'nw', label: '平日夜托一晚', kind: 'money' },
  nh: { key: 'nh', label: '假日夜托一晚', kind: 'money' },
  ns: { key: 'ns', label: '夜托開始', kind: 'time' },
  ne: { key: 'ne', label: '夜托結束', kind: 'time' },
  mpd: { key: 'mpd', label: '副食費每天', kind: 'money' },
  mm: { key: 'mm', label: '副食費每月', kind: 'money' },
  um: { key: 'um', label: '計費單位', kind: 'minutes' },
  mx: { key: 'mx', label: '夜托隔天早上另計到', kind: 'time' },
  sf: { key: 'sf', label: '病假退費從第幾天', kind: 'day' },
  sr: { key: 'sr', label: '病假退費比例', kind: 'ratio' },
  sd: { key: 'sd', label: '病假每日費用', kind: 'money' },
  fb: { key: 'fb', label: '禮金', kind: 'bonus' },
  tp: { key: 'tp', label: '換成範本', kind: 'template' },
};

export type RateChanges = Record<string, string>;

const clock = (h: string, m?: string) => {
  const hh = Number(h);
  const mm = m ? Number(m) : 0;
  return hh <= 24 && mm < 60 ? `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}` : null;
};
const TIME = String.raw`(\d{1,2})(?:[:：點](\d{1,2}|半)?)?`;
const timeOf = (h: string, m?: string) => clock(h, m === '半' ? '30' : m);
const WEEKDAY: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 };

/**
 * 「月費 19000」「延托每小時 200」「臨托假日一天 2000」「夜托平日 1500」「副食費每天 200」
 * 「日托 8:00-18:00」「週一到週五」「30 分鐘算一次」. A sentence is read only when it says which
 * price it is; a bare number is never placed anywhere.
 */
export function parseRatePlanChange(text: string): RateChanges | null {
  const t = tidy(text).replace(/元|塊|NT\$?|\$/gi, '').replace(/(\d),(\d{3})/g, '$1$2');
  const hasWord = /月費|月薪|延托|臨托|夜托|副食費|伙食費|餐費|收費|計費|日托|托育時間|病假|禮金|範本/.test(t);
  // 「12月帳單加 端午禮金 2000」 is this month's bill; 「今天延托收了現金」 is cash on the day.
  if (!hasWord || /帳單|現金/.test(t)) return null;
  const out: RateChanges = {};
  // 「改用舊寶寶範本」: every price from the template.
  const tpl = /(?:改用|換成|用|套用)\s*(新|舊)寶寶\s*(?:的)?\s*(?:範本|收費|價錢)/.exec(t);
  if (tpl) out.tp = tpl[1] === '新' ? 'NEW_BABY' : 'OLD_BABY';
  // 「病假第 4 天起退一半」「病假每天 600」.
  const sickFrom = /病假\s*第?\s*(\d{1,2}|[一二三四五六七八九十]+)\s*天\s*(?:起|開始|以後)/.exec(t);
  const from = sickFrom ? smallNumber(sickFrom[1]) : null;
  if (from && from >= 1 && from <= 30) out.sf = String(from);
  const ratio = /病假[^，,。]*?退\s*(一半|半薪|半價|全額|全部|(\d{1,3})\s*[%％]|([一二三四五六七八九十])\s*成)/.exec(t);
  if (ratio) out.sr = /一半|半/.test(ratio[1]) ? '0.5' : /全/.test(ratio[1]) ? '1' : ratio[2] ? String(Number(ratio[2]) / 100) : String((smallNumber(ratio[3]) || 0) / 10);
  const sickFee = /病假\s*(?:每天|一天|每日|日)\s*(?:費用|的費用|算|退)?\s*(\d{3,6})/.exec(t);
  if (sickFee) out.sd = sickFee[1];
  // 「端午禮金 2000」「佳節禮金 3000」.
  const bonus = /([\u4e00-\u9fff]{0,6}?禮金)\s*(\d{3,6})/.exec(t);
  if (bonus) out.fb = `${bonus[1] === '禮金' ? '佳節禮金' : bonus[1]}~${bonus[2]}`;
  // 「夜托隔天 8 點前另計」.
  const morning = /夜托[^，,。]*?(?:隔天|早上)[^，,。]*?(\d{1,2})\s*[:：點](\d{1,2})?\s*(?:前|以前|之前)?[^，,。]*?(?:另計|另外算|加收)/.exec(t);
  if (morning) { const v = timeOf(morning[1], morning[2]); if (v) out.mx = v; }
  // 「臨托平日每小時 196，一天 1300」: a clause without its own subject is about the one before.
  let subject = '';
  for (const said of t.split(/[，,。；;\n]+/).map((c) => c.trim()).filter(Boolean)) {
    const own = /月費|月薪|延托|臨托|夜托|副食費|伙食費|餐費|計費|日托|托育時間/.exec(said);
    if (own) subject = own[0];
    const clause = own || !subject ? said : `${subject}${said}`;
    // Prices are three digits or more; times, dates and minutes are taken out first.
    const plain = clause.replace(/\d{1,2}\s*[/月]\s*\d{1,2}\s*[日號]?/g, ' ').replace(/\d{1,2}\s*[:：點]\s*\d{0,2}/g, ' ');
    const money = /(?<!\d)(\d{3,6})(?!\d)(?!\s*(?:分|小時|個?鐘頭))/.exec(plain);
    const n = money ? money[1] : null;
    const holiday = /假日|週末|周末|六日/.test(clause);
    const perDay = /一天|每天|整天|一日|每日|天/.test(clause) && !/每小時|一小時|小時/.test(clause);
    if (/月費|月薪/.test(clause) && n) out.ma = n;
    else if (/延托/.test(clause) && n) out.ot = n;
    else if (/臨托/.test(clause) && n) out[holiday ? (perDay ? 'thd' : 'th') : perDay ? 'twd' : 'tw'] = n;
    else if (/夜托/.test(clause)) {
      const w = new RegExp(String.raw`${TIME}\s*[-~到至]\s*(?:隔天|早上)?\s*${TIME}`).exec(clause);
      if (w) {
        const s = timeOf(w[1], w[2]);
        const e = timeOf(w[3], w[4]);
        if (s && e) { out.ns = s; out.ne = e; }
      }
      const rest = w ? clause.replace(w[0], '') : clause;
      const k = /(?<!\d)(\d{3,6})(?!\d)/.exec(rest.replace(/\d{1,2}\s*[/月]\s*\d{1,2}/g, ' '));
      if (k) out[holiday ? 'nh' : 'nw'] = k[1];
    } else if (/副食費|伙食費|餐費/.test(clause) && n) out[/月/.test(clause) ? 'mm' : 'mpd'] = n;
    else if (/計費|算一次|為單位|單位/.test(clause)) {
      const u = /(\d{1,3})\s*分/.exec(clause);
      if (u) out.um = u[1];
    }
    if (/日托|托育時間/.test(clause)) {
      const w = new RegExp(String.raw`${TIME}\s*[-~到至]\s*${TIME}`).exec(clause);
      if (w) {
        const s = timeOf(w[1], w[2]);
        let e = timeOf(w[3], w[4]);
        // 「8點到6點」 for day care ends in the evening.
        if (s && e && e <= s && Number(w[3]) < 12) e = clock(String(Number(w[3]) + 12), w[4] === '半' ? '30' : w[4]);
        if (s && e) { out.ms = s; out.me = e; }
      }
    }
    const wd = /(?:週|周|星期|禮拜)([一二三四五六日天])\s*(?:到|至|-|~)\s*(?:週|周|星期|禮拜)?([一二三四五六日天])/.exec(clause);
    if (wd) {
      const a = WEEKDAY[wd[1]];
      const b = WEEKDAY[wd[2]];
      if (a <= b) out.wd = Array.from({ length: b - a + 1 }, (_, i) => a + i).join('');
    }
  }
  return Object.keys(out).length ? out : null;
}

/** "ma:19000,ot:200" for a LINE button, and back. */
export const encodeRateChanges = (c: RateChanges) => Object.entries(c).map(([k, v]) => `${k}:${v}`).join(',');
export function decodeRateChanges(raw: string): RateChanges {
  const out: RateChanges = {};
  for (const part of raw.split(',')) {
    const i = part.indexOf(':');
    const k = part.slice(0, i);
    const v = part.slice(i + 1);
    if (k && v && RATE_FIELDS[k]) out[k] = v;
  }
  return out;
}

const WD_NAME = ['', '一', '二', '三', '四', '五', '六', '日'];
export function rateValueText(key: string, value: string): string {
  const f = RATE_FIELDS[key];
  if (!f) return value;
  if (f.kind === 'money') return `${Number(value).toLocaleString('en-US')} 元`;
  if (f.kind === 'minutes') return `${value} 分鐘`;
  if (f.kind === 'day') return `第 ${value} 天起`;
  if (f.kind === 'ratio') return Number(value) === 0.5 ? '一半' : Number(value) === 1 ? '全額' : `${Math.round(Number(value) * 100)}%`;
  if (f.kind === 'bonus') { const [label, amount] = value.split('~'); return `${label} ${Number(amount).toLocaleString('en-US')} 元`; }
  if (f.kind === 'template') return value === 'OLD_BABY' ? '舊寶寶範本（全部價錢）' : '新寶寶範本（全部價錢）';
  if (f.kind === 'weekdays') {
    const d = value.split('').map(Number);
    return d.length > 1 ? `週${WD_NAME[d[0]]}到週${WD_NAME[d[d.length - 1]]}` : `週${WD_NAME[d[0]]}`;
  }
  return value;
}

/** A copy of the plan with the changes put in. */
export function applyRateChanges<P extends Record<string, any>>(plan: P, c: RateChanges): P {
  const p: any = JSON.parse(JSON.stringify(plan));
  const num = (v: string) => Number(v);
  for (const [k, v] of Object.entries(c)) {
    switch (k) {
      case 'ma': p.monthly.amount = num(v); break;
      case 'ms': p.monthly.start = v; break;
      case 'me': p.monthly.end = v; break;
      case 'wd': p.monthly.weekdays = v.split('').map(Number); break;
      case 'ot': p.overtime_hourly = num(v); break;
      case 'tw': p.temp.weekday.hourly = num(v); break;
      case 'twd': p.temp.weekday.day_rate = num(v); break;
      case 'th': p.temp.holiday.hourly = num(v); break;
      case 'thd': p.temp.holiday.day_rate = num(v); break;
      case 'nw': p.night.weekday_rate = num(v); break;
      case 'nh': p.night.holiday_rate = num(v); break;
      case 'ns': p.night.start = v; break;
      case 'ne': p.night.end = v; break;
      case 'mpd': p.meals = { mode: 'PER_DAY', weekday: num(v), holiday: p.meals?.mode === 'PER_DAY' ? p.meals.holiday : num(v) }; break;
      case 'mm': p.meals = { ...(p.meals?.mode === 'MONTHLY' ? p.meals : {}), mode: 'MONTHLY', amount: num(v) }; break;
      case 'um': p.unit_minutes = num(v); break;
      case 'mx': p.night.morning_extra_until = v; break;
      case 'sf': p.sick_leave.refund_from_day = num(v); break;
      case 'sr': p.sick_leave.refund_ratio = num(v); break;
      case 'sd': p.sick_leave.daily_fee = num(v); break;
      case 'fb': {
        const [label, amount] = v.split('~');
        const list = Array.isArray(p.festival_bonuses) ? p.festival_bonuses : [];
        const i = list.findIndex((b: any) => b.label === label);
        if (i >= 0) list[i] = { label, amount: num(amount) }; else list.push({ label, amount: num(amount) });
        p.festival_bonuses = list;
        break;
      }
    }
  }
  return p;
}

/** The value the plan has now, in the same words as the change, to show before → after. */
export function currentRateValue(plan: any, key: string): string | null {
  if (!plan) return null;
  const v = (() => {
    switch (key) {
      case 'ma': return plan.monthly?.amount;
      case 'ms': return plan.monthly?.start;
      case 'me': return plan.monthly?.end;
      case 'wd': return (plan.monthly?.weekdays || []).join('');
      case 'ot': return plan.overtime_hourly;
      case 'tw': return plan.temp?.weekday?.hourly;
      case 'twd': return plan.temp?.weekday?.day_rate;
      case 'th': return plan.temp?.holiday?.hourly;
      case 'thd': return plan.temp?.holiday?.day_rate;
      case 'nw': return plan.night?.weekday_rate;
      case 'nh': return plan.night?.holiday_rate;
      case 'ns': return plan.night?.start;
      case 'ne': return plan.night?.end;
      case 'mpd': return plan.meals?.mode === 'PER_DAY' ? plan.meals.weekday : null;
      case 'mm': return plan.meals?.mode === 'MONTHLY' ? plan.meals.amount : null;
      case 'um': return plan.unit_minutes;
      case 'mx': return plan.night?.morning_extra_until;
      case 'sf': return plan.sick_leave?.refund_from_day;
      case 'sr': return plan.sick_leave?.refund_ratio;
      case 'sd': return plan.sick_leave?.daily_fee;
      case 'tp': return null;
    }
    return null;
  })();
  return v === null || v === undefined || v === '' ? null : String(v);
}
