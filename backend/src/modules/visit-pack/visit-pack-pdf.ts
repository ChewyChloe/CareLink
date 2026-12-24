import PDFDocument = require('pdfkit');
import { fontPath } from '../bills/bill-pdf';
import { DEV_DISCLAIMER } from '../wellbeing/dev-check';
import { taipeiDate, taipeiTime } from '../daily-summary/day-digest';
import type { PackChild, VisitPack } from './visit-pack.service';

const INK = '#633A28';
const INK2 = '#805E4C';
const RULE = '#E8D9C2';
const SOFT = '#F9EDD9';
const SUN = '#FED139';
const OK = '#E3F2E0';
const PEACH = '#FCE0CF';
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const ANSWER: Record<string, string> = { YES: '會', NOT_YET: '還不會', UNSURE: '不確定' };

const hm = (min: number) => `${min >= 1440 ? '隔天 ' : ''}${String(Math.floor((min % 1440) / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const hours = (min: number) => (min ? `${Math.round(min / 6) / 10}` : '');
const zh = (date: string) => `${Number(date.slice(0, 4))} 年 ${Number(date.slice(5, 7))} 月 ${Number(date.slice(8, 10))} 日`;
const dow = (date: string) => WEEK[new Date(`${date}T00:00:00Z`).getUTCDay()];

type Cell = string | null | undefined;
interface Col { title: string; width: number; align?: 'left' | 'center' | 'right' }

/**
 * The papers for a home visit: what 第19條 asks to be shown, with room to write what CareLink does not
 * keep, then the month's attendance, daily records, health notes, contract photos and the check sheet.
 */
export async function renderVisitPack(p: VisitPack, photo: (key: string) => Promise<Buffer | null>): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 48, bufferPages: true, info: { Title: `${p.period} 居家托育訪視資料`, Producer: 'CareLink' } });
  const chunks: Buffer[] = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => { doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });
  doc.registerFont('huninn', fontPath());
  doc.font('huninn');

  const left = 48;
  const width = doc.page.width - 96;
  const bottom = doc.page.height - 64;
  const [y, m] = p.period.split('-').map(Number);
  let top = 48;

  const page = () => { doc.addPage(); doc.font('huninn'); top = 48; };
  const room = (h: number) => { if (top + h > bottom) page(); };
  const say = (text: string, o: { size?: number; color?: string; gap?: number; indent?: number } = {}) => {
    const size = o.size || 11;
    const w = width - (o.indent || 0);
    const h = doc.fontSize(size).heightOfString(text, { width: w, lineGap: 3 });
    room(h);
    doc.fillColor(o.color || INK).fontSize(size).text(text, left + (o.indent || 0), top, { width: w, lineGap: 3 });
    top += h + (o.gap ?? 6);
  };
  const title = (text: string, sub?: string) => {
    say(text, { size: 20, gap: sub ? 4 : 10 });
    if (sub) say(sub, { size: 11, color: INK2, gap: 12 });
  };
  const section = (text: string) => { room(60); top += 10; say(text, { size: 15, gap: 8 }); };

  const table = (cols: Col[], rows: Cell[][], o: { size?: number; fill?: (row: number) => string | null; minH?: number } = {}) => {
    const size = o.size || 10;
    const pad = 5;
    const head = () => {
      doc.rect(left, top, width, size + pad * 2 + 2).fill(SOFT);
      let x = left;
      for (const c of cols) { doc.fillColor(INK2).fontSize(size).text(c.title, x + pad, top + pad, { width: c.width - pad * 2, align: c.align || 'left', lineBreak: false }); x += c.width; }
      top += size + pad * 2 + 2;
    };
    room(60);
    head();
    rows.forEach((r, i) => {
      doc.fontSize(size);
      const h = Math.max(o.minH || 0, ...cols.map((c, j) => doc.heightOfString(r[j] || ' ', { width: c.width - pad * 2 }))) + pad * 2 - 2;
      if (top + h > bottom) { page(); head(); }
      const fill = o.fill?.(i);
      if (fill) doc.rect(left, top, width, h).fill(fill);
      let x = left;
      cols.forEach((c, j) => {
        if (r[j]) doc.fillColor(INK).fontSize(size).text(r[j]!, x + pad, top + pad - 1, { width: c.width - pad * 2, align: c.align || 'left' });
        x += c.width;
      });
      top += h;
      doc.moveTo(left, top).lineTo(left + width, top).lineWidth(0.5).strokeColor(RULE).stroke();
    });
    top += 12;
  };
  const cols = (...c: Array<[string, number, Col['align']?]>): Col[] => {
    const total = c.reduce((s, x) => s + x[1], 0);
    return c.map(([t, w, align]) => ({ title: t, width: (w / total) * width, align }));
  };

  // ── cover ──
  say('CareLink 居家托育訪視資料', { color: INK2, gap: 4 });
  say(`${y} 年 ${m} 月`, { size: 28, gap: 6 });
  doc.rect(left, top, 72, 4).fill(SUN);
  top += 16;
  say(`製作時間：${zh(taipeiDate(p.made_at))} ${taipeiTime(p.made_at)}　收托 ${p.children.length} 位`, { color: INK2, gap: 12 });

  table(cols(['保母姓名', 1], ['登記證書字號', 1.3], ['居家托育服務中心', 1.3]), [['', '', '']], { minH: 26 });

  section('訪視時要準備的資料');
  say('依《居家式托育服務提供者登記及管理辦法》第 19 條。打勾的在這份文件裡，空格的請準備紙本', { size: 10, color: INK2, gap: 8 });
  const box = (on: boolean, text: string, note: string) => {
    const h = 34;
    room(h);
    doc.roundedRect(left, top + 2, 14, 14, 3).lineWidth(1).strokeColor(INK).stroke();
    if (on) doc.moveTo(left + 3, top + 9).lineTo(left + 6, top + 13).lineTo(left + 11.5, top + 5).lineWidth(1.6).strokeColor(INK).stroke();
    doc.fillColor(INK).fontSize(11).text(text, left + 24, top + 1, { width: width - 24 });
    doc.fillColor(INK2).fontSize(9).text(note, left + 24, top + 17, { width: width - 24 });
    top += h;
  };
  const anyPhoto = p.children.some((c) => c.contract_photos.length);
  box(true, '收托兒童的姓名、性別、出生年月日', '出生年月日已帶入。CareLink 只存小名，本名和性別請在下一頁手寫');
  box(true, '收托方式、時間、期間', '取自收費方式和到達紀錄');
  box(anyPhoto, '書面契約', anyPhoto ? '後面附照片，請一起準備原本' : 'CareLink 裡還沒有契約照片，請準備原本');
  box(false, '共同居住的人的名冊', '請準備紙本');
  box(false, '健康檢查證明', '請準備紙本');
  box(false, '在職訓練證明', '請準備紙本');
  box(true, '其他：出席、日常紀錄、用藥與健康、發展觀察', '這份文件的後面幾頁');

  section('訪視紀錄');
  say(`第 18 條：第一次收托的第一年訪視 4 次，第一次在 30 天內。之後例行訪視每年至少 2 次，全日、夜間或共同托育每年至少 4 次${p.partner ? '。你有夥伴保母，如果登記的是共同托育，適用 4 次' : ''}`, { size: 10, color: INK2, gap: 8 });
  table(cols(['日期', 1], ['訪視人員', 1.2], ['看了什麼、建議', 3], ['簽名', 1]), [['', '', '', ''], ['', '', '', '']], { minH: 30 });

  // ── children ──
  page();
  title('收托兒童', '第 19 條第 1 款。空格請手寫');
  table(cols(['小名', 1], ['本名', 1.3], ['性別', 0.6], ['出生年月日', 1.3], ['收托方式與時間', 2], ['開始收托', 1.3]),
    p.children.map((c) => [c.name, '', '', c.birth_date ? c.birth_date.replace(/-/g, '/') : '', c.schedule || '', c.first_day ? c.first_day.replace(/-/g, '/') : '']), { minH: 26 });
  say('開始收托是 CareLink 裡第一筆到達紀錄的日期，如果更早就開始收托，請改寫成實際日期', { size: 9, color: INK2 });

  for (const c of p.children) await childPages(c);

  // ── check sheet ──
  page();
  title('紀錄驗證單', '每一筆紀錄存下時都會算出一個封存碼，並接在前一筆後面。中間有一筆被改過或拿掉，後面的碼就會全部對不上');
  table(cols(['寶寶', 1], ['封存筆數', 0.8, 'right'], ['從什麼時候開始', 1.3], ['核對結果', 1.6], ['核對碼', 2]), p.children.map((c) => [
    c.name, String(c.ledger.count), c.ledger.since ? `${taipeiDate(new Date(c.ledger.since)).replace(/-/g, '/')} ${taipeiTime(new Date(c.ledger.since))}` : '',
    c.ledger.ok ? '全部對得上' : `${c.ledger.problems.length} 個地方對不上`, c.ledger.code || '',
  ]), { minH: 20, fill: (i) => (p.children[i].ledger.ok ? null : PEACH) });
  for (const c of p.children.filter((x) => !x.ledger.ok)) {
    say(`${c.name}對不上的地方`, { size: 11, gap: 4 });
    for (const x of c.ledger.problems) say(x, { size: 10, color: INK2, gap: 3, indent: 12 });
  }
  section('怎麼核對');
  say('1. 留好這張紙。核對碼印出來之後，之前的紀錄就不能悄悄改掉', { gap: 4 });
  say('2. 以後要核對時，保母或家長打開 CareLink 的「紀錄驗證」，輸入上面的核對碼', { gap: 4 });
  say('3. 找得到這個碼，而且結果是「全部對得上」，表示印這張紙之前的紀錄都沒有被改過', { gap: 10 });
  section('這張單能證明和不能證明的');
  say('更正紀錄是允許的，會留下新的一筆和原因，舊的那一筆也還在。這張單確認的是沒有人在背後改資料', { size: 10, color: INK2, gap: 4 });
  say('CareLink 加上封存之前就有的紀錄，從上面寫的「開始」時間起受保護。照片核對的是上傳和刪除紀錄，不包括影像內容', { size: 10, color: INK2, gap: 4 });
  say('紀錄內容是不是符合當時的實際情況，仍以保母和家長的確認為準', { size: 10, color: INK2, gap: 10 });
  section('完整封存碼');
  table(cols(['寶寶', 1], ['最後一筆的封存碼（SHA-256）', 5]), p.children.map((c) => [c.name, c.ledger.hash || '']), { size: 9 });
  room(70);
  table(cols(['保母簽名', 1], ['訪視人員簽名', 1], ['日期', 1]), [['', '', '']], { minH: 34 });

  const n = doc.bufferedPageRange().count;
  for (let i = 0; i < n; i++) {
    doc.switchToPage(i);
    // Below the margin pdfkit would start a new page; lift it while the footer is written.
    const keep = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('huninn').fillColor(INK2).fontSize(9)
      .text(`CareLink ${p.period} 訪視資料，內含個人資料，請妥善保管`, left, doc.page.height - 40, { width: width - 80, lineBreak: false })
      .text(`${i + 1} / ${n}`, left + width - 80, doc.page.height - 40, { width: 80, align: 'right', lineBreak: false });
    doc.page.margins.bottom = keep;
  }
  doc.end();
  return done;

  async function childPages(c: PackChild) {
    page();
    const came = c.days.filter((d) => d.stays.length);
    const minutes = came.reduce((s, d) => s + d.stays.reduce((t, x) => t + x.end - x.start, 0), 0);
    title(`${c.name}・出席`, `${y} 年 ${m} 月來了 ${came.length} 天，共 ${hours(minutes) || 0} 小時。底色是綠色的有來，米色的是假日`);
    table(cols(['日期', 1], ['到達', 1, 'center'], ['離開', 1.2, 'center'], ['小時', 0.8, 'right'], ['備註', 2]), c.days.map((d) => [
      `${Number(d.date.slice(5, 7))}/${Number(d.date.slice(8))}（${dow(d.date)}）`,
      d.stays.map((s) => hm(s.start)).join('\n'), d.stays.map((s) => hm(s.end)).join('\n'), hours(d.stays.reduce((t, s) => t + s.end - s.start, 0)),
      [d.holiday && '假日', d.absence === 'SICK' && '病假', d.absence === 'PERSONAL' && '事假'].filter(Boolean).join('、'),
    ]), { size: 9, fill: (i) => (c.days[i].stays.length ? OK : c.days[i].holiday ? SOFT : null) });

    page();
    title(`${c.name}・日常紀錄`, '一天一列，都是保母和家長當天記的。空白表示那天沒有記');
    const any = c.days.filter((d) => d.milk_ml || d.meals || d.sleep_min || d.diapers || d.bowels);
    if (!any.length) say('這個月沒有吃、睡、換尿布的紀錄', { color: INK2 });
    else table(cols(['日期', 1], ['喝奶 ml', 1, 'right'], ['副食品 餐', 1, 'right'], ['睡眠 小時', 1, 'right'], ['換尿布 次', 1, 'right'], ['排便 次', 1, 'right']),
      any.map((d) => [`${Number(d.date.slice(5, 7))}/${Number(d.date.slice(8))}（${dow(d.date)}）`, ...[d.milk_ml, d.meals].map((v) => (v ? String(v) : '')), hours(d.sleep_min), ...[d.diapers, d.bowels].map((v) => (v ? String(v) : ''))]), { size: 9 });

    section('用藥、身體狀況、身高體重');
    if (!c.health.length) say('這個月沒有這類紀錄', { color: INK2 });
    else table(cols(['時間', 1], ['內容', 3]), c.health.map((h) => [h.at.slice(5).replace('-', '/'), h.text]), { size: 10 });

    if (c.development) {
      section(`發展觀察（${c.development.window}）`);
      table(cols(['觀察', 3], ['保母', 0.8, 'center'], ['家長', 0.8, 'center']), c.development.items.map((q) => [q.text, ANSWER[q.caregiver || ''] || '', ANSWER[q.parent || ''] || '']));
      say(DEV_DISCLAIMER, { size: 9, color: INK2 });
    }

    for (let i = 0; i < c.contract_photos.length; i++) {
      page();
      title(`${c.name}・書面契約 ${i + 1} / ${c.contract_photos.length}`, '交給別人之前，請再看一次個資有沒有遮好。內容以契約原本為準');
      const img = await photo(c.contract_photos[i]);
      if (img) doc.image(img, left, top, { fit: [width, bottom - top], align: 'center' });
      else say('這張照片讀不到，請看契約原本', { color: INK2 });
    }
  }
}
