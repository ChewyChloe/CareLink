import { MonthBill } from './month-engine';
import { RatePlan } from './rate-plan';

/**
 * 準公共托育補助: what the government pays the parents each month for a child with a 準公共
 * caregiver. It goes to the parents' account, so it is shown beside the bill, never taken off it.
 */
export type SubsidyCategory = 'GENERAL' | 'MID_LOW' | 'LOW';
export const CATEGORY_LABEL: Record<SubsidyCategory, string> = { GENERAL: '一般家庭', MID_LOW: '中低收入戶', LOW: '低收入戶・弱勢' };

/** Monthly amount by family category and the child's birth order (1st, 2nd, 3rd or later). */
export const SUBSIDY_TABLE: Record<SubsidyCategory, [number, number, number]> = {
  GENERAL: [13000, 14000, 15000],
  MID_LOW: [15000, 16000, 17000],
  LOW: [17000, 18000, 19000],
};
export const SUBSIDY_SOURCE = {
  rule: '衛福部「未滿二歲兒童托育公共化及準公共服務作業要點」',
  since: '113 年 1 月 1 日起的金額',
  checked: '2026-12-25',
};
/** The rule's floor for 日間托育 to count. */
export const MIN_WEEKLY_HOURS = 30;

export interface SubsidyConfig { quasi_public: boolean; category: SubsidyCategory; birth_order: number; amount: number | null; fee_cap: number | null }
export const DEFAULT_SUBSIDY: SubsidyConfig = { quasi_public: false, category: 'GENERAL', birth_order: 1, amount: null, fee_cap: null };

export interface SubsidyView {
  /** The table's amount, or the one on the approval letter. */
  monthly: number;
  /** Not more than the care fee actually paid. */
  amount: number;
  /** The month's total less the subsidy: what the family bears in the end. */
  family_bears: number;
  notes: string[];
  /** For the caregiver only: things that can cost her the 準公共 contract. */
  warnings: string[];
}

export function validateSubsidy(c: any): string[] {
  const money = (n: unknown) => n === null || (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 100_000);
  if (!c || typeof c.quasi_public !== 'boolean') return ['請選擇是不是準公共'];
  if (!(c.category in SUBSIDY_TABLE)) return ['請選擇家庭身分'];
  if (![1, 2, 3].includes(c.birth_order)) return ['請選擇第幾名子女'];
  if (!money(c.amount)) return ['補助金額要是整數'];
  if (!money(c.fee_cap)) return ['收費上限要是整數'];
  return [];
}

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
export const weeklyHours = (p: RatePlan) => (p.monthly.amount === null ? 0 : (p.monthly.weekdays.length * Math.max(0, toMin(p.monthly.end) - toMin(p.monthly.start))) / 60);

export function subsidyView(c: SubsidyConfig, plan: RatePlan, bill: MonthBill): SubsidyView | null {
  if (!c.quasi_public) return null;
  const monthly = c.amount ?? SUBSIDY_TABLE[c.category][Math.min(3, Math.max(1, c.birth_order)) - 1];
  const fee = plan.monthly.amount;
  const notes: string[] = [];
  const warnings: string[] = [];
  let amount = monthly;
  if (fee === null) {
    amount = 0;
    notes.push(`這個孩子沒有固定的日托，補助要每週送托滿 ${MIN_WEEKLY_HOURS} 小時才有，請問居家托育服務中心`);
  } else {
    if (fee < monthly) { amount = fee; notes.push(`月費 ${fee.toLocaleString('en-US')} 低於補助標準，補助以實際月費為準`); }
    const hours = weeklyHours(plan);
    if (hours < MIN_WEEKLY_HOURS) notes.push(`契約每週 ${hours} 小時，補助要每週滿 ${MIN_WEEKLY_HOURS} 小時，請向居家托育服務中心確認`);
    if (c.fee_cap !== null && fee > c.fee_cap) warnings.push(`月費 ${fee.toLocaleString('en-US')} 超過你填寫的準公共收費上限 ${c.fee_cap.toLocaleString('en-US')}。超收可能被終止準公共契約`);
  }
  notes.push('頭尾兩個月不滿整月時，送托超過半個月算整月，其餘算半個月');
  return { monthly, amount, family_bears: Math.max(0, bill.subtotal - amount), notes, warnings };
}
