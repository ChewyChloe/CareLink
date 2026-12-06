/**
 * Reading the two government sources for days off:
 * - 人事行政總處「中華民國政府行政機關辦公日曆表」(data.gov.tw dataset 14718): one CSV a year,
 *   re-issued when a holiday is added (國定臨時放假).
 * - 人事行政總處「天然災害停止上班及上課情形」: what each city announced for today and tomorrow.
 */

export const CALENDAR_DATASET_URL = 'https://data.gov.tw/api/v2/rest/dataset/14718';
export const CLOSURE_PAGE_URL = 'https://www.dgpa.gov.tw/typh/daily/nds.html';

export const CITIES = [
  '臺北市', '新北市', '桃園市', '臺中市', '臺南市', '高雄市', '基隆市', '新竹市', '嘉義市',
  '新竹縣', '苗栗縣', '彰化縣', '南投縣', '雲林縣', '嘉義縣', '屏東縣', '宜蘭縣', '花蓮縣', '臺東縣',
  '澎湖縣', '金門縣', '連江縣',
] as const;

/** 台北市 → 臺北市; anything not a known city → null. */
export function normalizeCity(name: string | null | undefined): string | null {
  const n = (name || '').trim().replace(/台/g, '臺');
  return (CITIES as readonly string[]).includes(n) ? n : null;
}

/** Big5 for some years, UTF-8 (with or without BOM) for others. */
export function decodeCsv(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('big5').decode(bytes);
  }
}

export interface OfficeDay { date: string; isHoliday: boolean; name: string | null }

/** 西元日期,星期,是否放假,備註 → one entry per date. 是否放假: 2 is a day off, 0 a working day. */
export function parseOfficeCalendar(csv: string): OfficeDay[] {
  const lines = csv.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const head = lines.shift()?.split(',').map((h) => h.trim().replace(/^"|"$/g, '')) || [];
  const iDate = head.indexOf('西元日期');
  const iOff = head.indexOf('是否放假');
  const iNote = head.indexOf('備註');
  if (iDate < 0 || iOff < 0) throw new Error('not an office calendar CSV');
  const out: OfficeDay[] = [];
  for (const line of lines) {
    const cells = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const d = cells[iDate];
    if (!/^\d{8}$/.test(d)) continue;
    out.push({ date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, isHoliday: cells[iOff] === '2', name: (iNote >= 0 && cells[iNote]) || null });
  }
  return out;
}

/**
 * The file to use for each year: the plain CSV (not the Google Calendar one), and of those the last
 * listed, since a revised file (…(1141020更新)) is added after the first.
 */
export function pickCalendarFiles(distribution: any[], years: number[]): Array<{ year: number; url: string; label: string }> {
  const out: Array<{ year: number; url: string; label: string }> = [];
  for (const year of years) {
    const roc = year - 1911;
    const files = (distribution || []).filter((d) => {
      const label = String(d?.resourceDescription || '');
      const fields = (d?.resourceField || []).map((f: any) => f?.name);
      return label.startsWith(`${roc}年`) && !label.includes('Google') && fields.includes('西元日期') && d?.resourceDownloadUrl;
    });
    const last = files[files.length - 1];
    if (last) out.push({ year, url: last.resourceDownloadUrl, label: last.resourceDescription });
  }
  return out;
}

export interface Closure { city: string; date: string; scope: 'FULL' | 'PARTIAL'; text: string }

const strip = (h: string) => h.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/[ \t]+/g, ' ');
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/**
 * The closure page: one table row per city, the first cell its name, the second one line per
 * announcement, e.g. 「今天停止上班、停止上課。」「明天(10月3日)上午照常上班、照常上課，下午停止上班…」
 * A line about the whole day is FULL; half a day, or only some districts (烏來區…), is PARTIAL.
 * `today` is the Taipei date the page was read.
 */
export function parseClosurePage(html: string, today: string): Closure[] {
  const out = new Map<string, Closure>();
  const rows = html.match(/<tr[\s\S]*?<\/tr>/gi) || [];
  for (const row of rows) {
    const cells = row.match(/<td[\s\S]*?<\/td>/gi) || [];
    if (cells.length < 2) continue;
    const city = normalizeCity(strip(cells[0]).replace(/\s+/g, ''));
    if (!city) continue;
    const lines = strip(cells[1]).split('\n').map((l) => l.trim()).filter(Boolean);
    let lastDate = today;
    for (const line of lines) {
      const date = dateOf(line, today) || lastDate;
      lastDate = date;
      if (!/停止上班/.test(line)) continue;
      const scope = isWholeDay(line) ? 'FULL' : 'PARTIAL';
      const key = `${city}:${date}`;
      const had = out.get(key);
      if (!had || (had.scope === 'PARTIAL' && scope === 'FULL')) out.set(key, { city, date, scope, text: line.slice(0, 200) });
    }
  }
  return [...out.values()];

  function dateOf(line: string, base: string): string | null {
    const md = line.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
    if (md) {
      const y = Number(base.slice(0, 4));
      let d = `${y}-${md[1].padStart(2, '0')}-${md[2].padStart(2, '0')}`;
      if (d < addDays(base, -180)) d = `${y + 1}${d.slice(4)}`; // 12/31 read in January, etc.
      return d;
    }
    if (/^\s*[\[［(（]?\s*(今天|今日)/.test(line) || /^(今天|今日)/.test(line)) return base;
    if (/^\s*[\[［(（]?\s*(明天|明日)/.test(line) || /^(明天|明日)/.test(line)) return addDays(base, 1);
    if (/明天|明日/.test(line) && !/今天|今日/.test(line)) return addDays(base, 1);
    if (/今天|今日/.test(line)) return base;
    return null;
  }

  function isWholeDay(line: string): boolean {
    // Only some districts or villages named before the decision: 「烏來區、石碇區今天停止上班…」
    const before = line.split(/今天|今日|明天|明日|\d{1,2}\s*月/)[0];
    if (/[區鄉鎮里村]/.test(before) || /山區|部分|偏遠/.test(line)) return false;
    if (/上午|下午|晚間|夜間|中午/.test(line)) return false;
    if (/照常上班/.test(line)) return false;
    return true;
  }
}
