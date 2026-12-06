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

  // Footnote
  doc.fillColor(INK2).fontSize(9).text(
    '金額由 CareLink 依到園、離園紀錄、政府行事曆與雙方約定的收費方式計算，AI 不參與費用計算。本文件不是發票或收據。',
    left, doc.page.height - 72, { width },
  );
  doc.end();
  return done;
}
