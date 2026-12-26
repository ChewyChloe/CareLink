/**
 * 文件與期限: what a 居家托育人員 has to send to the 居家托育服務中心 and by when. Dates and day
 * counts come from 《居家式托育服務提供者登記及管理辦法》; each centre may ask for more, so every
 * item says its source and the page tells the caregiver to go by her own centre's notice. Pure.
 */
export type DocKind = 'REGISTRATION' | 'HEALTH_CHECK' | 'TRAINING' | 'FIRST_AID' | 'INSURANCE' | 'QUASI_PUBLIC';
export type TaskKind = 'START' | 'SUBSIDY' | 'END' | 'CHANGE' | 'INFECTION' | 'SUBSIDY_CHANGE' | 'CARD_REVIEW';
export type Urgency = 'DONE' | 'OK' | 'SOON' | 'URGENT' | 'OVERDUE' | 'UNSET';

export const TRAINING_HOURS = 18;
const DAY = 864e5;

export interface DocRule {
  kind: DocKind;
  label: string;
  /** What the date means, as the form asks for it. */
  ask: string;
  /** How often, in the rule's words. */
  rule: string;
  source: string;
  /** Fill the date from the last time it was done: years to add. */
  every_years?: number;
  /** Days before the date from which it is worth doing something. */
  open_days: number;
  /** What to send or do. */
  todo: string;
}

export const DOC_RULES: DocRule[] = [
  { kind: 'REGISTRATION', label: '登記證書', ask: '證書到期日', rule: '效期 6 年，期滿前 3 個月內申請換發；過期沒換，登記會被廢止', source: '管理辦法第 12 條', open_days: 90,
    todo: '向居托中心申請換發，要附 6 年內的在職訓練和健康檢查證明' },
  { kind: 'HEALTH_CHECK', label: '健康檢查', ask: '下次要做的日期', rule: '每 2 年至少 1 次（有些縣市或準公共契約要每年）', source: '管理辦法第 4 條', every_years: 2, open_days: 60,
    todo: '做完把合格的體檢表交給居托中心' },
  { kind: 'TRAINING', label: '在職訓練', ask: '今年上了幾小時', rule: `每年至少 ${TRAINING_HOURS} 小時`, source: '管理辦法第 4 條', open_days: 90,
    todo: '在外面單位上的課，要把時數證明交給居托中心' },
  { kind: 'FIRST_AID', label: '基本救命術', ask: '下次要上的日期', rule: '每 2 年要有 8 小時以上', source: '管理辦法第 4 條', every_years: 2, open_days: 60,
    todo: '上完把證明交給居托中心，時數也算進在職訓練' },
  { kind: 'INSURANCE', label: '責任保險', ask: '保單到期日', rule: '收托期間都要有保險', source: '管理辦法第 4 條', open_days: 30,
    todo: '到期前續保，保單影本交給居托中心（很多中心會統一辦團保）' },
  { kind: 'QUASI_PUBLIC', label: '準公共契約', ask: '契約到期日', rule: '有簽準公共才需要，通常 2 年一期', source: '準公共服務作業要點', open_days: 60,
    todo: '到期前重新簽署合作契約交回' },
];
export const DOC_KINDS = DOC_RULES.map((r) => r.kind);

export interface TaskRule { label: string; days: number; hours?: number; source: string; docs: string[]; needs_child: boolean }
export const TASK_RULES: Record<TaskKind, TaskRule> = {
  START: { label: '開始收托，向居托中心報備', days: 7, source: '管理辦法第 16 條', needs_child: true,
    docs: ['托育服務契約書影本', '家長及幼兒個人資料同意書', '寶寶家庭資料表（正本）', '收托兒童健康狀況表', '兒童資料卡'] },
  SUBSIDY: { label: '提醒家長申請準公共補助', days: 15, source: '準公共服務作業要點第 14 點', needs_child: true,
    docs: ['補助申請表（父母分開填寫、都要簽章）', '幼兒和父母的身分證明（戶口名簿或戶籍謄本）', '托育契約書', '郵局帳戶封面（用悠遊付的，再加收款碼截圖）', '最新年度所得稅核定通知書（沒有就免附）', '中低收、低收或弱勢證明（有的話）', '第 2 個孩子以上：胎次證明'] },
  END: { label: '結束收托，向居托中心報備', days: 7, source: '管理辦法第 16 條', needs_child: true,
    docs: ['結束收托異動通報單（保母和家長都要簽章）'] },
  CHANGE: { label: '收托時間或費用有變動，向居托中心報備', days: 7, source: '管理辦法第 16 條', needs_child: true,
    docs: ['收托異動通報單', '重新簽訂或改過簽章的契約書影本'] },
  SUBSIDY_CHANGE: { label: '通報補助異動', days: 15, source: '托育費用補助異動通報單注意事項', needs_child: true,
    docs: ['托育費用補助異動通報單（父母都要簽章，保母也要簽章）', '提醒家長：停托後未滿 2 歲，要到區公所重新申請育兒津貼'] },
  CARD_REVIEW: { label: '半年到了，更新兒童資料卡', days: 14, source: '兒童資料卡備註：至少每半年檢視更新', needs_child: true,
    docs: ['量身高、體重並填寫', '跟家長核對過敏、疾病史、緊急聯絡人有沒有變', '簽名'] },
  INFECTION: { label: '孩子得了傳染病，通報居托中心', days: 2, hours: 48, source: '各縣市規定（臺北市：知悉 48 小時內）', needs_child: true,
    docs: ['依居托中心的方式通報（電話或通報單）'] },
};

/**
 * 臺北市居家托育人員輔導管理原則（110 年 6 月）的記分。只有臺北市有這張表；其他縣市各有規定。
 * A whole year's points add up: 3 or more stops new matches for 3 months.
 */
export const TAIPEI_POINTS: Partial<Record<DocKind | TaskKind, number>> = { TRAINING: 1, HEALTH_CHECK: 2, START: 2, END: 2, CHANGE: 2, INFECTION: 2 };
export const pointsFor = (city: string | null | undefined, kind: DocKind | TaskKind) => (city === '臺北市' ? TAIPEI_POINTS[kind] ?? null : null);

export const NATIONAL_NOTE = '《兒童托育服務法》115 年 5 月公布，會有全國一致的保母違規記點，但施行日期和各項點數還沒公告。現在仍照各縣市的規定。';

/** Words in a health record or a sick-leave note that mean an illness the centre has to hear about. */
export const INFECTION_WORDS = ['腸病毒', '手足口', '流感', '諾羅', '輪狀病毒', '水痘', '麻疹', '百日咳', '猩紅熱', '結核', '新冠', '確診', '傳染病', '疱疹性咽峽炎', '皰疹性咽峽炎', 'RSV'];
export const infectionIn = (text: string | null | undefined) => INFECTION_WORDS.find((w) => (text || '').toUpperCase().includes(w.toUpperCase())) || null;

const dayStart = (date: string) => Date.parse(`${date}T00:00:00+08:00`);
/** Whole days from `today` (YYYY-MM-DD, Taipei) to a date; 0 = today, negative = past. */
export const daysUntil = (today: string, date: string) => Math.round((dayStart(date) - dayStart(today)) / DAY);
export const addYears = (date: string, n: number) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() + n); return d.toISOString().slice(0, 10); };

export interface DocState { kind: DocKind; due_date: string | null; hours: number | null; year: number | null }
export interface DocView extends DocRule { due_date: string | null; hours: number | null; days_left: number | null; urgency: Urgency; status: string; points: number | null }

export function docView(rule: DocRule, s: DocState | undefined, today: string, city?: string | null): DocView {
  const base = { ...rule, due_date: s?.due_date || null, hours: null as number | null, points: pointsFor(city, rule.kind) };
  if (rule.kind === 'TRAINING') {
    const year = Number(today.slice(0, 4));
    const hours = s && s.year === year ? s.hours ?? 0 : null;
    const left = daysUntil(today, `${year}-12-31`);
    if (hours === null) return { ...base, days_left: left, urgency: 'UNSET', status: '還沒填寫今年的時數' };
    const short = TRAINING_HOURS - hours;
    if (short <= 0) return { ...base, hours, days_left: left, urgency: 'DONE', status: `今年 ${hours} 小時，夠了` };
    return { ...base, hours, days_left: left, urgency: left <= 30 ? 'URGENT' : left <= rule.open_days ? 'SOON' : 'OK', status: `今年 ${hours} 小時，還差 ${short} 小時，年底前要補齊` };
  }
  if (!s?.due_date) return { ...base, days_left: null, urgency: 'UNSET', status: '還沒填寫日期' };
  const left = daysUntil(today, s.due_date);
  if (left < 0) return { ...base, days_left: left, urgency: 'OVERDUE', status: `過期 ${-left} 天了` };
  const urgency: Urgency = left <= 14 ? 'URGENT' : left <= rule.open_days ? 'SOON' : 'OK';
  const status = left === 0 ? '今天到期' : rule.kind === 'REGISTRATION' && urgency !== 'OK' ? `還有 ${left} 天到期，現在可以申請換發` : `還有 ${left} 天`;
  return { ...base, days_left: left, urgency, status };
}

export interface TaskState { kind: TaskKind; happened_at: Date; due_at: Date; done_at: Date | null; skipped_at: Date | null }
export function taskUrgency(t: TaskState, now: Date): { urgency: Urgency; status: string; hours_left: number } {
  const hours = Math.floor((t.due_at.getTime() - now.getTime()) / 3600_000);
  if (t.done_at) return { urgency: 'DONE', status: '已送出', hours_left: hours };
  if (t.skipped_at) return { urgency: 'DONE', status: '不用送出', hours_left: hours };
  if (hours < 0) return { urgency: 'OVERDUE', status: `超過期限 ${Math.ceil(-hours / 24)} 天了，請盡快補交`, hours_left: hours };
  if (hours < 48) return { urgency: 'URGENT', status: hours < 24 ? `今天內要送出（剩 ${Math.max(1, hours)} 小時）` : '明天到期', hours_left: hours };
  return { urgency: 'SOON', status: `還有 ${Math.floor(hours / 24)} 天`, hours_left: hours };
}

export const dueAt = (kind: TaskKind, happened: Date) => new Date(happened.getTime() + (TASK_RULES[kind].hours ? TASK_RULES[kind].hours! * 3600_000 : TASK_RULES[kind].days * DAY));

/** Days before a date on which a LINE reminder goes out: once each, never daily. */
export const DOC_REMIND_ON = [90, 30, 7, 0];
/** 在職訓練: the first of the last three months, while hours are short. */
export const TRAINING_REMIND_ON = ['10-01', '11-01', '12-01'];

/** Whether today is a day to send the caregiver one reminder card, given what is open. */
export function remindToday(docs: DocView[], tasks: Array<{ created_on: string; hours_left: number; open: boolean }>, today: string): boolean {
  if (docs.some((d) => d.kind !== 'TRAINING' && d.days_left !== null && DOC_REMIND_ON.includes(d.days_left))) return true;
  if (docs.some((d) => d.kind === 'TRAINING' && (d.urgency === 'SOON' || d.urgency === 'URGENT') && TRAINING_REMIND_ON.includes(today.slice(5)))) return true;
  // A new thing to send the morning after it came up, then two days before and on the last day.
  return tasks.some((t) => t.open && (daysUntil(t.created_on, today) === 1 || (t.hours_left >= 0 && [0, 2].includes(Math.floor(t.hours_left / 24)))));
}
