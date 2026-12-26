import { BillLine, LineType, MonthBill, Trace } from './month-engine';

/**
 * 對帳: the caregiver's own sums for the month beside what was worked out here, and where the two
 * part. Pure. It never says who is right: it names the lines that would explain the difference.
 */
export type Group = 'BASE' | 'OVERTIME' | 'TEMP' | 'NIGHT' | 'MEAL' | 'OTHER';
export const GROUP_LABEL: Record<Group, string> = { BASE: '日托月費', OVERTIME: '延托', TEMP: '臨托', NIGHT: '夜托', MEAL: '副食費', OTHER: '退費・禮金・其他' };
const GROUP_OF: Record<LineType, Group> = { BASE: 'BASE', OVERTIME: 'OVERTIME', TEMP: 'TEMP', NIGHT: 'NIGHT', MEAL: 'MEAL', SICK_REFUND: 'OTHER', LEAVE_REFUND: 'OTHER', EXTRA: 'OTHER' };
export const GROUPS = Object.keys(GROUP_LABEL) as Group[];

export interface HandCheck {
  /** The month's total as the caregiver worked it out, cash already collected included. */
  total: number;
  by_type?: Partial<Record<Group, number>>;
}
export interface GroupRow { group: Group; label: string; system: number; hand: number | null; diff: number | null; lines: Array<Pick<BillLine, 'key' | 'label' | 'detail' | 'amount'>> }
export interface Hint { text: string; line_key?: string }
export interface Reconciliation {
  system_total: number;
  hand_total: number;
  /** Hand minus system: negative means the caregiver's sum is lower. */
  diff: number;
  match: boolean;
  groups: GroupRow[];
  hints: Hint[];
}

const nt = (n: number) => `${Math.abs(n).toLocaleString('en-US')} 元`;
const name = (l: BillLine) => (l.detail ? `${l.label}（${l.detail}）` : l.label);
/** 11/10 延托: two lines of a kind are told apart by their day. */
const tag = (l: BillLine) => (l.date ? `${Number(l.date.slice(5, 7))}/${Number(l.date.slice(8, 10))} ${l.label}` : l.label);

export function validateHandCheck(h: any): string[] {
  const ok = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && Math.abs(n) <= 10_000_000;
  if (!h || !ok(h.total)) return ['請填寫你計算的總金額（整數）'];
  for (const [k, v] of Object.entries(h.by_type || {})) {
    if (!GROUPS.includes(k as Group)) return ['分項不正確'];
    if (!ok(v)) return [`${GROUP_LABEL[k as Group]}要填寫整數`];
  }
  return [];
}

export function reconcile(bill: MonthBill, hand: HandCheck, trace: Trace = {}): Reconciliation {
  const diff = hand.total - bill.subtotal;
  const groups: GroupRow[] = GROUPS.map((group) => {
    const lines = bill.lines.filter((l) => GROUP_OF[l.type] === group);
    const system = lines.reduce((s, l) => s + (l.amount ?? 0), 0);
    const h = hand.by_type?.[group];
    return {
      group, label: GROUP_LABEL[group], system, hand: h ?? null, diff: h === undefined ? null : h - system,
      lines: lines.map(({ key, label, detail, amount }) => ({ key, label, detail, amount })),
    };
  }).filter((g) => g.lines.length > 0 || (g.hand ?? 0) !== 0);

  const hints: Hint[] = [];
  if (diff !== 0) {
    // With sums per kind, only the kinds that differ are worth looking in.
    const off = new Set(groups.filter((g) => g.diff !== null && g.diff !== 0).map((g) => g.group));
    const scoped = off.size > 0;
    const look = bill.lines.filter((l) => !scoped || off.has(GROUP_OF[l.type]));
    const target = (g: Group) => (scoped ? groups.find((x) => x.group === g)!.diff! : diff);

    for (const l of look) {
      const d = target(GROUP_OF[l.type]);
      const amount = l.amount ?? 0;
      const b = trace[l.key];
      if (amount !== 0 && d === -amount) hints.push({ line_key: l.key, text: `你計算的金額少 ${nt(d)}，剛好等於「${name(l)}」這一筆，可能遺漏了` });
      else if (amount !== 0 && d === amount) hints.push({ line_key: l.key, text: `你計算的金額多 ${nt(d)}，剛好等於「${name(l)}」這一筆，可能重複計算` });
      if (!b) continue;
      const exact = Math.round((b.minutes * b.hourly) / 60);
      const down = Math.round((Math.floor(b.minutes / b.unit) * b.unit * b.hourly) / 60);
      const billed = Math.ceil(b.minutes / b.unit) * b.unit;
      if (amount !== exact && d === exact - amount) hints.push({ line_key: l.key, text: `差 ${nt(d)}，可能是「${tag(l)}」沒有進位：實際 ${b.minutes} 分鐘，契約約定不滿 ${b.unit} 分鐘以 ${b.unit} 分鐘計算，應計算 ${billed} 分鐘` });
      else if (amount !== down && d === down - amount) hints.push({ line_key: l.key, text: `差 ${nt(d)}，可能是「${tag(l)}」遺漏了不滿 ${b.unit} 分鐘的時間：實際 ${b.minutes} 分鐘，契約約定不滿 ${b.unit} 分鐘以 ${b.unit} 分鐘計算，應計算 ${billed} 分鐘` });
      if (b.other_hourly !== undefined && b.other_hourly !== b.hourly) {
        const other = Math.round((billed * b.other_hourly) / 60);
        if (d === other - amount) hints.push({ line_key: l.key, text: `差 ${nt(d)}，可能是「${name(l)}」使用了時薪 ${b.other_hourly} 元計算。這天在月曆上是${l.label.startsWith('假日') ? '假日' : '平日'}，應使用時薪 ${b.hourly} 元` });
      }
    }
    if (bill.cash_paid_total > 0 && diff === -bill.cash_paid_total) hints.push({ text: `你計算的金額少 ${nt(diff)}，剛好等於當天已收的現金。系統的總計包含已收現金` });
  }
  return { system_total: bill.subtotal, hand_total: hand.total, diff, match: diff === 0, groups, hints: hints.slice(0, 6) };
}
