import { clockTime } from '../ai/provider/mock-care-extraction.provider';
import { taipeiToday } from './arrangements.service';

/**
 * 延托 / 臨托 / 夜托 asked for in a LINE message ("今天延托 30 分鐘", "明天臨托 9 點到 3 點",
 * "週五夜托"): read into the same request the app makes, so the other side is asked on LINE.
 */
export interface ArrangementAsk {
  kind: 'OVERTIME' | 'TEMP' | 'NIGHT';
  care_date: string;
  start_time?: string;
  end_time?: string;
  /** 延托 given as a length ("30 分鐘"): added to the usual pickup time. */
  extra_minutes?: number;
}

const TIME = /\d{1,2}[:：]\d{2}|\d{1,2}點(?:半|\d{1,2}分?)?|[一二兩三四五六七八九十]+點半?/g;
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const hhmm = (raw: string) => clockTime(raw.replace(/點(\d{1,2})分?$/, ':$1').replace(/^(\d{1,2})[:：](\d{2})$/, '$1:$2'));
/** A pickup or night start said as "7點" means the evening. */
const evening = (t?: string | null) => {
  if (!t) return undefined;
  const [h, m] = t.split(':').map(Number);
  return h >= 1 && h <= 11 ? `${String(h + 12).padStart(2, '0')}:${String(m).padStart(2, '0')}` : t;
};

export function parseArrangementAsk(text: string, now = new Date()): ArrangementAsk | null {
  const t = text.trim();
  const kind = /延托|延長托/.test(t) ? 'OVERTIME' : /臨托/.test(t) ? 'TEMP' : /夜托/.test(t) ? 'NIGHT' : null;
  if (!kind) return null;
  const today = taipeiToday(now);
  const md = t.match(/(\d{1,2})\s*[\/月]\s*(\d{1,2})\s*[日號]?/);
  let care_date = /後天/.test(t) ? addDays(today, 2) : /明天/.test(t) ? addDays(today, 1) : today;
  if (md) {
    const year = Number(today.slice(0, 4));
    const pick = (y: number) => `${y}-${md[1].padStart(2, '0')}-${md[2].padStart(2, '0')}`;
    care_date = pick(year) < today ? pick(year + 1) : pick(year);
  }
  const times = (t.replace(/\d{1,2}\s*[\/月]\s*\d{1,2}\s*[日號]?/, '').match(TIME) || []).map(hhmm).filter(Boolean) as string[];
  const dur = t.match(/(\d+|半|一|兩)\s*(?:個)?\s*(分鐘|分|小時|鐘頭)/);
  const minutes = !dur ? undefined : dur[1] === '半' ? 30 : (dur[1] === '一' ? 1 : dur[1] === '兩' ? 2 : Number(dur[1])) * (/小時|鐘頭/.test(dur[2]) ? 60 : 1);
  if (kind === 'OVERTIME') return { kind, care_date, ...(times.length ? { end_time: evening(times[times.length - 1]) } : minutes ? { extra_minutes: minutes } : {}) };
  if (kind === 'NIGHT') return { kind, care_date, ...(times[0] ? { start_time: evening(times[0]) } : {}), ...(times[1] ? { end_time: times[1] } : {}) };
  // "9點到3點": an end before the start is in the afternoon.
  const end = times[1] && times[0] && times[1] <= times[0] ? evening(times[1]) : times[1];
  return { kind, care_date, ...(times[0] ? { start_time: times[0] } : {}), ...(end ? { end_time: end } : {}) };
}

/** The usual pickup time plus the extra minutes, "18:00" + 30 → "18:30". */
export function afterEnd(end: string, minutes: number): string | null {
  const [h, m] = end.split(':').map(Number);
  const total = h * 60 + m + minutes;
  if (!Number.isFinite(total) || total >= 24 * 60) return null;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
