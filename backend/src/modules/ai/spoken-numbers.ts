/**
 * The numbers in a transcript, so two models' ears can be compared. 一百五, 百五, 一百五十 and 150
 * are one number; 兩點半, 2:30 and 2點30分 are one time.
 */
const DIGIT: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const UNIT: Record<string, number> = { 十: 10, 百: 100, 千: 1000 };

function value(run: string): string {
  if (!/[十百千]/.test(run)) return [...run].map((c) => DIGIT[c]).join('');
  let total = 0, digit = 0, unit = 0, zero = false;
  for (const c of run) {
    if (UNIT[c]) { total += (digit || 1) * UNIT[c]; unit = UNIT[c]; digit = 0; zero = false; }
    else if (DIGIT[c] === 0) { zero = true; digit = 0; }
    else digit = DIGIT[c];
  }
  // 一百五 is 150, 一百零五 is 105.
  return String(total + digit * (unit >= 100 && !zero ? unit / 10 : 1));
}

/** Words with 一 in them that count nothing: 一直, 一點點, and the 一點 of 有一點發燒 (一點睡著 is a time). */
const NOT_NUMBERS = /(?<!十)一(點點|点点|直|下|些|起|樣|样|定|般|邊|边|會兒|会儿)|(?<=[有只吃喝了剩])一[點点](?![\d零〇一二兩两三四五六七八九十半])/g;

export function numbersIn(text: string): string[] {
  const s = text.normalize('NFKC').replace(/(\d),(?=\d{3}(?!\d))/g, '$1').replace(/\s*([:.])\s*(?=\d)/g, '$1').replace(NOT_NUMBERS, '')
    .replace(/[零〇一二兩两三四五六七八九十百千]+/g, value)
    // 37點8 and 37度8 are a temperature; 9點30 is a time.
    .replace(/(?<!\d)(3[4-9]|4[0-2])(?:度|點|点)半/g, '$1.5').replace(/(?<!\d)(3[4-9]|4[0-2])(?:度|點|点)(\d)(?!\d|點|点|分)/g, '$1.$2')
    .replace(/(?<![\d.])(\d{1,2})[點点時时:](半|\d{1,2}(?!\d))?/g, (_m, h, m) => ` ${Number(h)}:${m === '半' ? '30' : String(m || 0).padStart(2, '0')} `);
  return [...new Set((s.match(/\d+:\d{2}|\d+(?:\.\d+)?/g) || []).map((n) => (n.includes(':') ? n : String(Number(n)))))];
}

export interface NumbersApart { used: string[]; other: string[] }

/** Numbers only one of the two transcripts has; null when both heard the same ones. */
export function numbersApart(used: string, other: string): NumbersApart | null {
  const a = numbersIn(used), b = numbersIn(other);
  const apart = { used: a.filter((n) => !b.includes(n)), other: b.filter((n) => !a.includes(n)) };
  return apart.used.length || apart.other.length ? apart : null;
}
