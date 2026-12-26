import { addYears, daysUntil, DOC_RULES, docView, dueAt, infectionIn, pointsFor, remindToday, taskUrgency } from './rules';

const rule = (k: string) => DOC_RULES.find((r) => r.kind === k)!;
const T = '2026-12-25';

describe('文件與期限的規則', () => {
  it('天數以台北的日期算', () => {
    expect(daysUntil(T, '2026-12-25')).toBe(0);
    expect(daysUntil(T, '2027-01-01')).toBe(7);
    expect(daysUntil(T, '2026-12-24')).toBe(-1);
    expect(addYears('2025-02-28', 2)).toBe('2027-02-28');
  });

  it('登記證書：期滿前 3 個月內說可以申請換發', () => {
    expect(docView(rule('REGISTRATION'), { kind: 'REGISTRATION', due_date: '2027-06-30', hours: null, year: null }, T).urgency).toBe('OK');
    const soon = docView(rule('REGISTRATION'), { kind: 'REGISTRATION', due_date: '2027-03-01', hours: null, year: null }, T);
    expect(soon.urgency).toBe('SOON');
    expect(soon.status).toContain('現在可以申請換發');
    expect(docView(rule('REGISTRATION'), { kind: 'REGISTRATION', due_date: '2026-12-20', hours: null, year: null }, T).urgency).toBe('OVERDUE');
  });

  it('沒填寫日期就說還沒填寫，不亂猜', () => {
    expect(docView(rule('HEALTH_CHECK'), undefined, T).urgency).toBe('UNSET');
  });

  it('在職訓練：今年時數和 18 小時比；去年填寫的不算今年', () => {
    expect(docView(rule('TRAINING'), { kind: 'TRAINING', due_date: null, hours: 18, year: 2026 }, T).urgency).toBe('DONE');
    const short = docView(rule('TRAINING'), { kind: 'TRAINING', due_date: null, hours: 12, year: 2026 }, T);
    expect(short.urgency).toBe('URGENT');
    expect(short.status).toContain('還差 6 小時');
    expect(docView(rule('TRAINING'), { kind: 'TRAINING', due_date: null, hours: 20, year: 2025 }, T).urgency).toBe('UNSET');
    expect(docView(rule('TRAINING'), { kind: 'TRAINING', due_date: null, hours: 6, year: 2026 }, '2026-05-01').urgency).toBe('OK');
  });

  it('只有臺北市顯示記分', () => {
    expect(pointsFor('臺北市', 'START')).toBe(2);
    expect(pointsFor('臺北市', 'TRAINING')).toBe(1);
    expect(pointsFor('高雄市', 'START')).toBeNull();
    expect(pointsFor(null, 'START')).toBeNull();
    expect(pointsFor('臺北市', 'REGISTRATION')).toBeNull();
  });

  it('收托異動 7 日、補助 15 日、傳染病 48 小時', () => {
    const at = new Date('2026-12-01T01:00:00Z');
    expect(dueAt('START', at).toISOString()).toBe('2026-12-08T01:00:00.000Z');
    expect(dueAt('SUBSIDY', at).toISOString()).toBe('2026-12-16T01:00:00.000Z');
    expect(dueAt('INFECTION', at).toISOString()).toBe('2026-12-03T01:00:00.000Z');
  });

  it('報備的急迫程度', () => {
    const t = { kind: 'START' as const, happened_at: new Date('2026-12-01T00:00:00Z'), due_at: new Date('2026-12-08T00:00:00Z'), done_at: null, skipped_at: null };
    expect(taskUrgency(t, new Date('2026-12-02T00:00:00Z')).status).toBe('還有 6 天');
    expect(taskUrgency(t, new Date('2026-12-07T12:00:00Z')).urgency).toBe('URGENT');
    expect(taskUrgency(t, new Date('2026-12-10T00:00:00Z')).urgency).toBe('OVERDUE');
    expect(taskUrgency({ ...t, done_at: new Date() }, new Date('2026-12-10T00:00:00Z')).urgency).toBe('DONE');
  });

  it('從紀錄的字認出要通報的傳染病', () => {
    expect(infectionIn('醫生說是腸病毒')).toBe('腸病毒');
    expect(infectionIn('A 型流感確診')).toBe('流感');
    expect(infectionIn('rsv 住院')).toBe('RSV');
    expect(infectionIn('流鼻水、有點咳')).toBeNull();
    expect(infectionIn(null)).toBeNull();
  });

  it('不是每天提醒：只在新增隔天、到期前 2 天和當天，以及證件的 90、30、7、0 天', () => {
    const doc = (days: number) => docView(rule('INSURANCE'), { kind: 'INSURANCE', due_date: new Date(Date.parse(`${T}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10), hours: null, year: null }, T);
    expect(remindToday([doc(30)], [], T)).toBe(true);
    expect(remindToday([doc(29)], [], T)).toBe(false);
    expect(remindToday([doc(0)], [], T)).toBe(true);
    expect(remindToday([], [{ created_on: '2026-12-24', hours_left: 140, open: true }], T)).toBe(true);
    expect(remindToday([], [{ created_on: '2026-12-22', hours_left: 100, open: true }], T)).toBe(false);
    expect(remindToday([], [{ created_on: '2026-12-20', hours_left: 50, open: true }], T)).toBe(true);
    expect(remindToday([], [{ created_on: '2026-12-20', hours_left: 5, open: true }], T)).toBe(true);
    expect(remindToday([], [{ created_on: '2026-12-24', hours_left: 140, open: false }], T)).toBe(false);
  });

  it('在職訓練只在 10、11、12 月 1 日提醒，而且要還沒上滿', () => {
    const short = (today: string) => docView(rule('TRAINING'), { kind: 'TRAINING', due_date: null, hours: 10, year: 2026 }, today);
    expect(remindToday([short('2026-11-01')], [], '2026-11-01')).toBe(true);
    expect(remindToday([short('2026-11-02')], [], '2026-11-02')).toBe(false);
    const full = docView(rule('TRAINING'), { kind: 'TRAINING', due_date: null, hours: 18, year: 2026 }, '2026-11-01');
    expect(remindToday([full], [], '2026-11-01')).toBe(false);
  });
});
