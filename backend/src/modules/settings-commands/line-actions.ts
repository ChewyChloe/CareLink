/**
 * More things said in a LINE message instead of tapped in the app: changing a saved record,
 * a parent's instruction, a day off for the child, the bill, cash on the day, answering a
 * 托育安排, the parent checking the prices, activating a parent, the city, the diaper count,
 * the child's name, birthday or archiving, and the group link code. Each returns null for
 * anything else, so ordinary care messages go on to the AI. Nothing is guessed.
 */
import { DATE, dateWord, smallNumber, taipei, tidy } from './settings-command';

const isoOf = (d: { y: number; m: number; d: number }) => `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
const todayIso = (now: Date) => taipei(now).toISOString().slice(0, 10);

/** 「今天」「明天」「12/9」 → YYYY-MM-DD; 「昨天」 too. */
export function dayOf(raw: string | undefined, now: Date): string | null {
  if (!raw) return null;
  const r = raw.replace(/\s/g, '');
  if (r === '昨天') return new Date(Date.parse(`${todayIso(now)}T00:00:00Z`) - 86400_000).toISOString().slice(0, 10);
  const d = dateWord(r, now);
  return d ? isoOf(d) : null;
}
const DAY = String.raw`(?:${DATE}|昨天)`;

/** Words for each record kind, for finding the record a message is about. */
const RECORD_WORDS: Array<{ types: string[]; words: RegExp }> = [
  { types: ['FEED'], words: /喝奶|餵奶|奶/ },
  { types: ['MEAL'], words: /副食品|吃飯|用餐|餐/ },
  { types: ['SLEEP_START', 'SLEEP_END'], words: /睡|醒/ },
  { types: ['DIAPER'], words: /尿布/ },
  { types: ['BOWEL_MOVEMENT'], words: /便便|大便|排便/ },
  { types: ['TEMPERATURE'], words: /體溫|發燒|度/ },
  { types: ['MEDICATION'], words: /藥/ },
  { types: ['GROWTH_MEASUREMENT'], words: /身高|體重|頭圍/ },
  { types: ['HYGIENE'], words: /洗澡|清潔/ },
  { types: ['ACTIVITY'], words: /活動/ },
  { types: ['NOTE'], words: /叮嚀|備註/ },
  { types: ['CHECK_IN'], words: /送到|到達|抵達/ },
  { types: ['CHECK_OUT'], words: /接走|離開/ },
];
const TIME = String.raw`(\d{1,2})\s*[:：點]\s*(\d{1,2}|半)?\s*分?`;
const hhmm = (h: string, m?: string) => {
  const H = Number(h);
  const M = m === '半' ? 30 : m ? Number(m) : 0;
  return H < 24 && M < 60 ? `${String(H).padStart(2, '0')}:${String(M).padStart(2, '0')}` : null;
};

// ------------------------------------------------------------------ 1 改或刪紀錄

export interface RecordEdit {
  /** VOID takes the record back; CORRECT changes its time or its number. */
  action: 'VOID' | 'CORRECT';
  /** Which record: its time, its kind, or the last one this person saved. */
  at?: string;
  types?: string[];
  latest?: boolean;
  /** For CORRECT: a new time, or a new number (milk amount, temperature). */
  newTime?: string;
  newNumber?: number;
}

/**
 * 「刪掉 11:40 喝奶」「剛剛那筆刪掉」「11:40 喝奶記錯了，刪除」「11:40 喝奶改成 120」
 * 「剛剛喝奶改成 11:50」「上一筆改成 130」.
 */
export function parseRecordEdit(text: string): RecordEdit | null {
  const t = tidy(text);
  const voiding = /刪掉|刪除|刪了|作廢|不算/.test(t);
  const change = /(?:改成|改為|更正為|應該是|其實是)\s*(.+)$/.exec(t);
  if (!voiding && !change) return null;
  const head = change ? t.slice(0, change.index) : t;
  const latest = /剛剛|剛才|上一筆|最後一筆|那一?筆|這一?筆/.test(head);
  const tm = new RegExp(TIME).exec(head);
  const at = tm ? hhmm(tm[1], tm[2]) || undefined : undefined;
  const kind = RECORD_WORDS.find((k) => k.words.test(head.replace(new RegExp(TIME, 'g'), '')));
  if (!latest && !at && !kind) return null;
  const target = { ...(at ? { at } : {}), ...(kind ? { types: kind.types } : {}), ...(latest ? { latest: true } : {}) };
  if (voiding && !change) return { action: 'VOID', ...target };
  const v = change![1].trim();
  const nt = new RegExp(`^${TIME}$`).exec(v);
  if (nt) {
    const newTime = hhmm(nt[1], nt[2]);
    return newTime ? { action: 'CORRECT', ...target, newTime } : null;
  }
  const n = /^(\d{1,4}(?:\.\d)?)\s*(?:ml|cc|毫升|度|°C?|c)?$/i.exec(v);
  if (n) return { action: 'CORRECT', ...target, newNumber: Number(n[1]) };
  return null;
}

// ------------------------------------------------------------------ 3 家長交代

/** 「交代：下午 3 點吃藥」「麻煩保母今天早點餵奶」「跟保母說爺爺會來接」. Only read from a parent. */
export function parseInstruction(text: string): { content: string; type: 'MEDICATION' | 'COMMENT' | 'PICKUP_NOTE' } | null {
  const t = tidy(text);
  const m = /^(?:交代|交待|提醒保母|麻煩保母|請保母|跟保母說|告訴保母|保母請)[:：，,\s]*(.+)$/.exec(t);
  if (!m || m[1].length < 2) return null;
  const content = m[1].trim();
  const type = /藥/.test(content) ? 'MEDICATION' : /接|帶回|來帶/.test(content) ? 'PICKUP_NOTE' : 'COMMENT';
  return { content, type };
}

// ------------------------------------------------------------------ 4 請假

export interface AbsenceCommand {
  date: string;
  /** null = not said; the card asks. */
  kind: 'SICK' | 'PERSONAL' | null;
  receipt: boolean;
  /** 「取消明天請假」. */
  clear: boolean;
}

/** 「湯圓明天請假」「12/10 請病假，有收據」「今天事假」「取消明天請假」. Not 「保母休假」. */
export function parseAbsence(text: string, now: Date): AbsenceCommand | null {
  const t = tidy(text);
  const m = new RegExp(String.raw`(取消)?\s*(${DAY})[^，,。\d]{0,6}?(?:請)?(病假|事假|假)(?!日)`).exec(t);
  if (!m || /休假|放假|保母/.test(t)) return null;
  if (m[3] === '假' && !/請假/.test(t)) return null;
  const date = dayOf(m[2], now);
  if (!date) return null;
  const kind = /病/.test(m[3]) || /生病|發燒|看醫生|感冒/.test(t) ? 'SICK' : /事/.test(m[3]) ? 'PERSONAL' : null;
  return { date, kind, receipt: kind === 'SICK' && /有收據|收據/.test(t) && !/沒有收據|沒收據/.test(t), clear: Boolean(m[1]) };
}

// ------------------------------------------------------------------ 5 帳單

export interface BillCommand {
  op: 'send' | 'confirm' | 'paid' | 'extra';
  /** YYYY-MM when a month is said. */
  period?: string;
  method?: 'CASH' | 'TRANSFER';
  label?: string;
  amount?: number;
}

export function periodOf(month: number, now: Date): string {
  const t = taipei(now);
  let y = t.getUTCFullYear();
  if (month > t.getUTCMonth() + 2) y -= 1; // 「12月帳單」 said in January is last year's
  return `${y}-${String(month).padStart(2, '0')}`;
}

/** 「寄出 12 月帳單」「帳單沒問題」「12月帳單收到了，轉帳」「12月帳單加 端午禮金 2000」. */
export function parseBill(text: string, now: Date): BillCommand | null {
  const t = tidy(text).replace(/(\d),(\d{3})/g, '$1$2');
  if (!/帳單|月費|學費/.test(t)) return null;
  const mm = /(\d{1,2}|[一二三四五六七八九十]+)\s*月(?:份)?(?:的)?\s*(?:帳單|月費|學費)/.exec(t);
  const month = mm ? smallNumber(mm[1]) : null;
  const period = month && month >= 1 && month <= 12 ? periodOf(month, now) : undefined;
  const p = period ? { period } : {};
  const extra = /(?:帳單)?\s*(?:加|加上|多加)\s*(.{1,20}?)\s*(\d{2,7})\s*元?$/.exec(t);
  if (extra && /帳單/.test(t)) return { op: 'extra', ...p, label: extra[1].trim(), amount: Number(extra[2]) };
  if (/寄出|送出|發出|寄給|傳給家長|^寄/.test(t)) return { op: 'send', ...p };
  if (/收到|收款|已付|付了|付款|繳了|繳費|匯了|轉了|已匯|已轉|轉帳了|匯款了|轉給|匯給|轉過去|匯過去/.test(t)) {
    const method = /現金/.test(t) ? 'CASH' : /轉帳|匯/.test(t) ? 'TRANSFER' : undefined;
    return { op: 'paid', ...p, ...(method ? { method } : {}) };
  }
  if (/沒問題|確認|正確|^帳單(?:對|OK|ok|好)|看過了/.test(t)) return { op: 'confirm', ...p };
  return null;
}

// ------------------------------------------------------------------ 6 當天收現金

/** 「今天延托收了現金」「12/5 臨托有收現金」. */
export function parseCash(text: string, now: Date): { date: string; type: 'OVERTIME' | 'TEMP' | 'NIGHT' } | null {
  const t = tidy(text);
  if (!/現金/.test(t) || !/收|付|給/.test(t)) return null;
  const k = /(延托|臨托|夜托)/.exec(t);
  if (!k) return null;
  const d = new RegExp(DAY).exec(t);
  const date = d ? dayOf(d[0], now) : todayIso(now);
  if (!date) return null;
  return { date, type: k[1] === '延托' ? 'OVERTIME' : k[1] === '臨托' ? 'TEMP' : 'NIGHT' };
}

// ------------------------------------------------------------------ 7 打字回覆或取消安排

/** 「好」「可以」「沒問題」 / 「這次沒辦法」「不行」: a short answer, nothing else in it. */
export function parseArrangementAnswer(text: string): 'ACCEPT' | 'DECLINE' | null {
  const t = tidy(text).replace(/[，,。.!！]+$/g, '');
  if (t.length > 12) return null;
  if (/^(?:這次|今天|那天)?(?:沒辦法|不行|不可以|不方便|不能|不好意思沒辦法|抱歉沒辦法)/.test(t)) return 'DECLINE';
  if (/^(?:好|好的|好喔|好哦|可以|可以喔|OK|ok|Ok|沒問題|行|收到|同意|嗯嗯?)(?:喔|哦|啊|呀)?$/.test(t)) return 'ACCEPT';
  return null;
}

/** 「取消明天的延托」「取消 12/24 臨托」「延托取消」. */
export function parseArrangementCancel(text: string, now: Date): { date: string | null; kind: 'OVERTIME' | 'TEMP' | 'NIGHT' | null } | null {
  const t = tidy(text);
  if (!/取消|不用了|不需要了/.test(t)) return null;
  const k = /(延托|臨托|夜托|托育安排)/.exec(t);
  if (!k) return null;
  const d = new RegExp(DAY).exec(t);
  return {
    date: d ? dayOf(d[0], now) : null,
    kind: k[1] === '延托' ? 'OVERTIME' : k[1] === '臨托' ? 'TEMP' : k[1] === '夜托' ? 'NIGHT' : null,
  };
}

// ------------------------------------------------------------------ 9 家長核對收費方式

/** 「收費方式沒問題」「跟紙本一樣」「核對收費方式」. */
export const parsePlanCheck = (text: string) =>
  /跟紙本一樣|和紙本一樣|核對收費|(?:收費方式|收費|契約)\s*(?:沒問題|對|正確|確認|核對)/.test(tidy(text));

// ------------------------------------------------------------------ 10 啟用家長

/** 「啟用 a1b2c3」「核對碼 a1b2c3」, or 「啟用家長」 with no code to see who is waiting. */
export function parseActivate(text: string): { code: string | null } | null {
  const t = tidy(text);
  const m = /^(?:啟用|核對碼|核對)\s*(?:家長|邀請)?\s*[:：]?\s*([0-9a-f]{6})?$/i.exec(t);
  if (!m) return null;
  return { code: m[1] ? m[1].toLowerCase() : null };
}

// ------------------------------------------------------------------ 11 縣市

/** 「縣市 新北市」「我在台中」「保母在高雄市」. */
export function parseCity(text: string): string | null {
  const t = tidy(text);
  const m = /^(?:縣市|地區|所在縣市)\s*[:：是]?\s*(.{2,4})$|^(?:我|保母)(?:住)?在\s*(.{2,4})$/.exec(t);
  return m ? (m[1] || m[2]).trim() : null;
}

// ------------------------------------------------------------------ 12 尿布庫存

/** 「尿布還剩 20 片」「尿布剩20」「還有 15 片尿布」. */
export function parseDiaperCount(text: string): number | null {
  const t = tidy(text);
  const m = /尿布\s*(?:還)?\s*(?:剩下?|有|庫存|數了)\s*(\d{1,4})\s*片?|(?:剩下?|還有)\s*(\d{1,4})\s*片\s*尿布/.exec(t);
  if (!m) return null;
  const n = Number(m[1] || m[2]);
  return n <= 1000 ? n : null;
}

// ------------------------------------------------------------------ 13 改名、生日、封存

export type ChildEdit =
  | { op: 'rename'; from: string; to: string }
  | { op: 'birthday'; name: string; birthDate: string }
  | { op: 'archive'; name: string };

/** 「湯圓改名叫小湯圓」「湯圓生日 2025/3/2」「封存湯圓」「湯圓不托了」. */
export function parseChildEdit(text: string): ChildEdit | null {
  const t = tidy(text);
  const r = /^(.{1,20}?)\s*(?:的名字|名字)?\s*改名(?:字)?\s*(?:成|為|叫|叫做)?\s*[「『]?(.{1,20}?)[」』]?$/.exec(t) || /^(.{1,20}?)\s*的?名字改(?:成|為)\s*[「『]?(.{1,20}?)[」』]?$/.exec(t);
  if (r && r[2] && !/\d{1,2}[:：]/.test(r[2])) return { op: 'rename', from: r[1].trim(), to: r[2].trim() };
  const b = /^(.{1,20}?)\s*的?生日\s*(?:是|改成|改為|[:：])?\s*(\d{4})\s*[/\-.年]\s*(\d{1,2})\s*[/\-.月]\s*(\d{1,2})\s*[日號]?$/.exec(t);
  if (b) {
    const iso = `${b[2]}-${b[3].padStart(2, '0')}-${b[4].padStart(2, '0')}`;
    const d = new Date(`${iso}T00:00:00Z`);
    if (!Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso) return { op: 'birthday', name: b[1].trim(), birthDate: iso };
  }
  const a = /^(?:封存|移除寶寶|刪除寶寶)\s*(.{1,20})$/.exec(t) || /^(.{1,20}?)\s*(?:不托了|不再托了|結束托育|離開了)$/.exec(t);
  if (a) return { op: 'archive', name: a[1].trim() };
  return null;
}

// ------------------------------------------------------------------ 14 群組綁定碼

/** 「綁定群組」「群組綁定碼」「湯圓綁定群組」. Not the code itself, which is posted in the group. */
export function parseGroupCode(text: string): { named: string | null } | null {
  const t = tidy(text);
  const m = /^(.{0,20}?)\s*(?:要)?(?:綁定群組|連結群組|群組綁定碼?|產生綁定碼|要綁定碼|綁定碼)$/.exec(t);
  if (!m) return null;
  return { named: m[1].replace(/的$/, '').trim() || null };
}
