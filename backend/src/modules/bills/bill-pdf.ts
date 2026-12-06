import * as path from 'path';
import * as fs from 'fs';
import PDFDocument = require('pdfkit');
import { MonthBill } from '../billing/month-engine';

const INK = '#633A28';
const INK2 = '#805E4C';
const RULE = '#E8D9C2';
const SOFT = '#F9EDD9';
const SUN = '#FED139';

/** 粉圓 (Huninn, SIL OFL), shipped with the backend. Only the characters used end up in the file. */
export function fontPath(): string {
  const candidates = [
    path.join(__dirname, '../../../assets/fonts/Huninn-Regular.ttf'),
    path.join(__dirname, '../../../../assets/fonts/Huninn-Regular.ttf'),
    path.join(process.cwd(), 'assets/fonts/Huninn-Regular.ttf'),
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error('Huninn font not found under assets/fonts');
  return found;
}

export interface BillPdfInput {
  childName: string;
  period: string;
  bill: MonthBill;
  status: 'DRAFT' | 'SENT' | 'CONFIRMED';
  sentAt: Date | null;
  confirmedAt: Date | null;
  paidAt: Date | null;
  paidMethod: string | null;
  /** One cell per day of the month, as the bill page's calendar shows it. */
  days?: PdfDay[];
}
export interface PdfDay {
  date: string;
  holiday: boolean;
  holiday_name: string | null;
  stays: Array<{ start: number; end: number }>;
  absence: { kind: 'SICK' | 'PERSONAL'; receipt: boolean } | null;
  arrangements: Array<{ kind: string }>;
}

const OK = '#E3F2E0';
const hm = (min: number) => { const v = ((min % 1440) + 1440) % 1440; return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`; };

/** The short marks of a day, the same as the bill page's calendar. */
export function dayMarks(day: PdfDay, lines: MonthBill['lines']): string[] {
  const mine = lines.filter((l) => l.date === day.date);
  const marks: string[] = [];
  if (mine.some((l) => l.type === 'OVERTIME')) marks.push('延');
  if (mine.some((l) => l.type === 'TEMP' && !l.key.startsWith('MORNING'))) marks.push('臨');
  if (mine.some((l) => l.type === 'NIGHT')) marks.push('夜');
  if (day.absence) marks.push(day.absence.kind === 'SICK' ? '病' : '事');
  if (!day.stays.length && day.arrangements.length) marks.push('約');
  return marks;
}

const money = (n: number) => `${n < 0 ? '−' : ''}NT$${Math.abs(n).toLocaleString('en-US')}`;
const ymd = (d: Date) => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric' }).format(d);

/** One A4 page (more if the month is long): every charge, how it was worked out, and what is due. */
export function renderBillPdf(p: BillPdfInput): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `${p.childName} ${p.period} 托育費用`, Producer: 'CareLink' } });
  const chunks: Buffer[] = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  doc.registerFont('huninn', fontPath());
  doc.font('huninn');

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const [y, m] = p.period.split('-').map(Number);

  // Header
  doc.fillColor(INK2).fontSize(11).text('CareLink 托育費用', left, 48);
  doc.fillColor(INK).fontSize(24).text(`${p.childName}・${y} 年 ${m} 月`, left, 66);
  const status = p.status === 'CONFIRMED' ? `家長已確認${p.confirmedAt ? `（${ymd(p.confirmedAt)}）` : ''}`
    : p.status === 'SENT' ? `保母已送出${p.sentAt ? `（${ymd(p.sentAt)}）` : ''}，待家長確認`
    : '試算，保母還沒送出';
  doc.fillColor(INK2).fontSize(11).text(`收費方式：${p.bill.plan_name}　${status}`, left, 100);
  if (p.paidAt) doc.text(`已收款：${p.paidMethod === 'TRANSFER' ? '轉帳' : '現金'}（${ymd(p.paidAt)}）`, left, 116);

  // Amount due
  let top = 144;
  doc.roundedRect(left, top, width, 72, 14).fill(SOFT);
  doc.fillColor(INK2).fontSize(12).text('本月應付', left + 18, top + 14);
  doc.fillColor(INK).fontSize(28).text(money(p.bill.amount_due), left + 18, top + 32);
  if (p.bill.cash_paid_total) {
    doc.fillColor(INK2).fontSize(11).text(`總計 ${money(p.bill.subtotal)}，已付現金 ${money(p.bill.cash_paid_total)}`, left + width / 2, top + 40, { width: width / 2 - 18, align: 'right' });
  }
  top += 96;

  // Lines
  const amountW = 110;
  const textW = width - amountW - 12;
  doc.fillColor(INK2).fontSize(11).text('項目', left, top).text('金額', left + width - amountW, top, { width: amountW, align: 'right' });
  top += 20;
  doc.moveTo(left, top).lineTo(left + width, top).lineWidth(1).strokeColor(RULE).stroke();
  top += 8;
  for (const l of p.bill.lines) {
    const label = l.label + (l.cash_paid ? '（已付現）' : '');
    const detailH = l.detail ? doc.fontSize(10).heightOfString(l.detail, { width: textW }) : 0;
    const h = 18 + detailH + 10;
    if (top + h > doc.page.height - 90) { doc.addPage(); doc.font('huninn'); top = 48; }
    doc.fillColor(INK).fontSize(13).text(label, left, top, { width: textW });
    doc.fillColor(l.cash_paid ? INK2 : INK).fontSize(13).text(l.amount === null ? '待設定' : money(l.amount), left + width - amountW, top, { width: amountW, align: 'right' });
    if (l.detail) doc.fillColor(INK2).fontSize(10).text(l.detail, left, top + 18, { width: textW });
    top += h;
    doc.moveTo(left, top - 5).lineTo(left + width, top - 5).dash(3, { space: 3 }).strokeColor(RULE).stroke().undash();
  }

  // Totals
  top += 6;
  const total = (label: string, value: string, big = false) => {
    doc.fillColor(big ? INK : INK2).fontSize(big ? 15 : 12).text(label, left, top, { width: textW });
    doc.text(value, left + width - amountW - 40, top, { width: amountW + 40, align: 'right' });
    top += big ? 24 : 18;
  };
  total('總計', money(p.bill.subtotal));
  if (p.bill.cash_paid_total) total('已付現金', `−${money(p.bill.cash_paid_total)}`);
  doc.rect(left, top + 2, width, 2).fill(SUN);
  top += 10;
  total('本月應付', money(p.bill.amount_due), true);

  // Calendar
  if (p.days?.length) {
    const colW = width / 7;
    const rows = Math.ceil((new Date(`${p.period}-01T00:00:00Z`).getUTCDay() + p.days.length) / 7);
    const cellH = 72;
    const need = 32 + 22 + rows * cellH + 100;
    top += 18;
    if (top + need > doc.page.height - 90) { doc.addPage(); doc.font('huninn'); top = 48; }
    doc.fillColor(INK).fontSize(20).text(`${m} 月`, left, top);
    top += 32;
    ['日', '一', '二', '三', '四', '五', '六'].forEach((w, i) => {
      doc.fillColor(i === 0 || i === 6 ? '#C0533A' : INK2).fontSize(12).text(w, left + i * colW, top, { width: colW, align: 'center' });
    });
    top += 22;
    const lead = new Date(`${p.period}-01T00:00:00Z`).getUTCDay();
    p.days.forEach((d, i) => {
      const slot = lead + i;
      const x = left + (slot % 7) * colW;
      const y0 = top + Math.floor(slot / 7) * cellH;
      const came = d.stays.length > 0;
      doc.roundedRect(x + 2, y0 + 4, colW - 4, cellH - 8, 6).fill(came ? OK : d.holiday ? SOFT : '#FFFDF6');
      doc.roundedRect(x + 2, y0 + 4, colW - 4, cellH - 8, 6).lineWidth(0.5).strokeColor(RULE).stroke();
      doc.fillColor(d.holiday ? '#C0533A' : INK).fontSize(14).text(String(Number(d.date.slice(8))), x + 7, y0 + 9);
      const marks = dayMarks(d, p.bill.lines);
      if (marks.length) doc.fillColor(INK).fontSize(12).text(marks.join(' '), x + 7, y0 + 10, { width: colW - 14, align: 'right' });
      if (came) {
        const s = d.stays[0];
        doc.fillColor(INK2).fontSize(9).text(`${hm(s.start)}–${s.end >= 1440 ? '隔天' : ''}${hm(s.end)}`, x + 3, y0 + 36, { width: colW - 6, align: 'center' });
        if (d.stays.length > 1) doc.text(`另 ${d.stays.length - 1} 次`, x + 3, y0 + 49, { width: colW - 10, align: 'center' });
      } else if (d.holiday && d.holiday_name) {
        doc.fillColor(INK2).fontSize(9).text(d.holiday_name, x + 5, y0 + 36, { width: colW - 10, align: 'center', height: 20, ellipsis: true });
      }
    });
    top += rows * cellH + 10;
    const swatch = (color: string, y0: number) => {
      doc.roundedRect(left, y0 + 1, 22, 14, 3).fill(color);
      doc.roundedRect(left, y0 + 1, 22, 14, 3).lineWidth(0.5).strokeColor(RULE).stroke();
    };
    swatch(OK, top);
    swatch(SOFT, top + 22);
    doc.fillColor(INK2).fontSize(12)
      .text('有來，寫到達到離開的時間', left + 30, top, { width: width - 30 })
      .text('放假', left + 30, top + 22, { width: width - 30 })
      .text('延：延托　臨：臨托　夜：夜托', left, top + 44, { width })
      .text('病：病假　事：事假　約：約好的托育', left, top + 66, { width });
  }

  // Footnote
  doc.fillColor(INK2).fontSize(9).text(
    '金額由 CareLink 依到達、離開紀錄、政府行事曆與雙方約定的收費方式計算，AI 不參與費用計算。本文件不是發票或收據。',
    left, doc.page.height - 72, { width },
  );
  doc.end();
  return done;
}
