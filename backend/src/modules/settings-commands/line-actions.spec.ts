import * as a from './line-actions';
import { parseRatePlanChange } from './settings-command';
import { LineActionsService } from './line-actions.service';

const now = new Date('2026-12-08T03:00:00Z');

describe('reading the rest of the settings from a message', () => {
  it('finds the record to change or take back, and leaves records being written alone', () => {
    expect(a.parseRecordEdit('刪掉 11:40 喝奶')).toEqual({ action: 'VOID', at: '11:40', types: ['FEED'] });
    expect(a.parseRecordEdit('剛剛那筆刪掉')).toEqual({ action: 'VOID', latest: true });
    expect(a.parseRecordEdit('11:40 喝奶改成 120')).toEqual({ action: 'CORRECT', at: '11:40', types: ['FEED'], newNumber: 120 });
    expect(a.parseRecordEdit('剛剛喝奶改成 11:50')).toEqual({ action: 'CORRECT', types: ['FEED'], latest: true, newTime: '11:50' });
    expect(a.parseRecordEdit('體溫改成 37.8')).toEqual({ action: 'CORRECT', types: ['TEMPERATURE'], newNumber: 37.8 });
    expect(a.parseRecordEdit('11:40 喝奶 150')).toBeNull();
  });

  it('reads a parent instruction and its kind', () => {
    expect(a.parseInstruction('交代：下午 3 點吃藥')).toEqual({ content: '下午 3 點吃藥', type: 'MEDICATION' });
    expect(a.parseInstruction('跟保母說爺爺會來接')).toEqual({ content: '爺爺會來接', type: 'PICKUP_NOTE' });
    expect(a.parseInstruction('保母好')).toBeNull();
  });

  it('reads the child staying home, not the caregiver\'s day off', () => {
    expect(a.parseAbsence('湯圓明天請假', now)).toEqual({ date: '2026-12-09', kind: null, receipt: false, clear: false });
    expect(a.parseAbsence('12/10 請病假，有收據', now)).toEqual({ date: '2026-12-10', kind: 'SICK', receipt: true, clear: false });
    expect(a.parseAbsence('湯圓明天發燒請假', now)!.kind).toBe('SICK');
    expect(a.parseAbsence('取消明天請假', now)!.clear).toBe(true);
    expect(a.parseAbsence('明天休假', now)).toBeNull();
    expect(a.parseAbsence('假日臨托', now)).toBeNull();
  });

  it('reads the bill commands, and the month', () => {
    expect(a.parseBill('寄出 12 月帳單', now)).toEqual({ op: 'send', period: '2026-12' });
    expect(a.parseBill('帳單沒問題', now)).toEqual({ op: 'confirm' });
    expect(a.parseBill('11月帳單已付 現金', now)).toEqual({ op: 'paid', period: '2026-11', method: 'CASH' });
    expect(a.parseBill('12月帳單加 端午禮金 2,000', now)).toEqual({ op: 'extra', period: '2026-12', label: '端午禮金', amount: 2000 });
    expect(a.periodOf(12, new Date('2027-01-05T03:00:00Z'))).toBe('2026-12');
    expect(a.parseBill('帳單呢', now)).toBeNull();
  });

  it('reads cash on the day, a short answer, and taking back a request', () => {
    expect(a.parseCash('12/5 臨托有收現金', now)).toEqual({ date: '2026-12-05', type: 'TEMP' });
    expect(a.parseArrangementAnswer('好')).toBe('ACCEPT');
    expect(a.parseArrangementAnswer('這次沒辦法')).toBe('DECLINE');
    expect(a.parseArrangementAnswer('好想睡')).toBeNull();
    expect(a.parseArrangementCancel('取消明天的延托', now)).toEqual({ date: '2026-12-09', kind: 'OVERTIME' });
  });

  it('reads the other settings', () => {
    expect(a.parsePlanCheck('跟紙本一樣')).toBe(true);
    expect(a.parseActivate('核對碼 A1B2C3')).toEqual({ code: 'a1b2c3' });
    expect(a.parseActivate('啟用家長')).toEqual({ code: null });
    expect(a.parseCity('我在台中')).toBe('台中');
    expect(a.parseDiaperCount('還有 15 片尿布')).toBe(15);
    expect(a.parseDiaperCount('換尿布')).toBeNull();
    expect(a.parseChildEdit('湯圓不托了')).toEqual({ op: 'archive', name: '湯圓' });
    expect(a.parseGroupCode('湯圓綁定群組')).toEqual({ named: '湯圓' });
    expect(a.parseGroupCode('綁定 123456')).toBeNull();
  });

  it('reads the rest of the prices, and keeps the bill and cash out of them', () => {
    expect(parseRatePlanChange('病假第 4 天起退一半')).toEqual({ sf: '4', sr: '0.5' });
    expect(parseRatePlanChange('病假每天 600')).toEqual({ sd: '600' });
    expect(parseRatePlanChange('改用舊寶寶範本')).toEqual({ tp: 'OLD_BABY' });
    expect(parseRatePlanChange('夜托隔天 8 點前另計')).toEqual({ mx: '08:00' });
    expect(parseRatePlanChange('12月帳單加 端午禮金 2000')).toBeNull();
    expect(parseRatePlanChange('今天延托收了現金')).toBeNull();
  });
});

describe('cash on the day', () => {
  it('marks each 延托 of that day as paid in cash', async () => {
    const bills: any = {
      month: jest.fn().mockResolvedValue({ bill: { lines: [{ key: 'OVERTIME:2026-12-08', date: '2026-12-08' }, { key: 'TEMP:2026-12-08', date: '2026-12-08' }] } }),
      setCash: jest.fn(),
    };
    const svc = new LineActionsService({} as any, undefined, bills);
    const r = await svc.handle({ text: '今天延托收了現金', userId: 'u1', children: [{ id: 'c1', displayAlias: '湯圓' }], inGroup: false, now });
    expect(bills.setCash).toHaveBeenCalledWith('u1', 'c1', '2026-12', 'OVERTIME:2026-12-08', true);
    expect(bills.setCash).toHaveBeenCalledTimes(1);
    expect(r!.text).toContain('收了現金');
  });
});
