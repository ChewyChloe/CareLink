import {
  applyNoticeChange, applyRateChanges, decodeRateChanges, encodeRateChanges, noticeLabels, parseAddChild, parseDaysOff,
  parseInviteParents, parseNoticeSettings, parseRatePlanChange,
} from './settings-command';
import { SettingsCommandService, isPriceMessage } from './settings-command.service';
import { RATE_PLAN_TEMPLATES } from '../billing/rate-plan';

const now = new Date('2026-12-08T03:00:00Z'); // 2026-12-08 11:00 Taipei

describe('settings said in a LINE message', () => {
  it('reads 新增寶寶 with and without a birth date', () => {
    expect(parseAddChild('新增寶寶 湯圓')).toEqual({ alias: '湯圓' });
    expect(parseAddChild('新增寶寶湯圓 生日 2025/3/2')).toEqual({ alias: '湯圓', birthDate: '2025-03-02' });
    expect(parseAddChild('加一個寶寶叫湯圓（2025-03-02 出生）')).toEqual({ alias: '湯圓', birthDate: '2025-03-02' });
    expect(parseAddChild('新增寶寶')).toBeNull();
    expect(parseAddChild('11:40 喝奶 150')).toBeNull();
  });

  it('reads 邀請家長, with the child named or not', () => {
    expect(parseInviteParents('邀請家長')).toEqual({ named: null });
    expect(parseInviteParents('邀請湯圓的家長')).toEqual({ named: '湯圓' });
    expect(parseInviteParents('湯圓邀請爸媽')).toEqual({ named: '湯圓' });
    expect(parseInviteParents('邀請')).toBeNull();
  });

  it('reads days off, ranges across the new year, working days and taking one back', () => {
    expect(parseDaysOff('12/24 休假', now)).toEqual({ dates: ['2026-12-24'], isHoliday: true });
    expect(parseDaysOff('12/24-12/26 休', now)!.dates).toEqual(['2026-12-24', '2026-12-25', '2026-12-26']);
    expect(parseDaysOff('明天休息', now)).toEqual({ dates: ['2026-12-09'], isHoliday: true });
    expect(parseDaysOff('12/30-1/2 休假', now)!.dates).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(parseDaysOff('1/3 休假', now)!.dates).toEqual(['2027-01-03']);
    expect(parseDaysOff('12/24 照常上班', now)!.isHoliday).toBe(false);
    expect(parseDaysOff('取消 12/24 休假', now)!.isHoliday).toBeNull();
    // The child staying home is not the caregiver's day off.
    expect(parseDaysOff('湯圓明天請假', now)).toBeNull();
  });

  it('reads which records are sent at once, and leaves other uses of 通知 alone', () => {
    expect(parseNoticeSettings('喝奶也要通知')).toEqual({ on: ['FEED'], off: [] });
    expect(parseNoticeSettings('喝奶不用通知，體溫要馬上通知')).toEqual({ on: ['TEMPERATURE'], off: ['FEED'] });
    expect(parseNoticeSettings('換尿布、喝奶都不要通知')).toEqual({ on: [], off: ['FEED', 'DIAPER'] });
    expect(parseNoticeSettings('通知項目')).toEqual({ on: null, off: null });
    expect(parseNoticeSettings('已通知家長')).toBeNull();
    expect(applyNoticeChange(['HEALTH', 'TEMPERATURE'], { on: ['FEED'], off: ['TEMPERATURE'] })).toEqual(['FEED', 'HEALTH']);
    expect(noticeLabels(['HEALTH', 'TEMPERATURE'])).toEqual(['體溫（37.5 度以上）', '生病受傷']);
  });

  it('reads prices only when the sentence says which price, carrying the subject to the next clause', () => {
    expect(parseRatePlanChange('月費改成 20,000 元')).toEqual({ ma: '20000' });
    expect(parseRatePlanChange('臨托平日每小時 196，一天 1300')).toEqual({ tw: '196', twd: '1300' });
    expect(parseRatePlanChange('臨托假日一天 2000')).toEqual({ thd: '2000' });
    expect(parseRatePlanChange('夜托 19:00-07:00 平日 1500')).toEqual({ ns: '19:00', ne: '07:00', nw: '1500' });
    expect(parseRatePlanChange('月費 19000，日托 8:00-18:00，週一到週五')).toEqual({ ma: '19000', ms: '08:00', me: '18:00', wd: '12345' });
    expect(parseRatePlanChange('副食費每天 200')).toEqual({ mpd: '200' });
    expect(parseRatePlanChange('湯圓 11:40 喝奶 150')).toBeNull();
  });

  it('tells a request for care on a day from a price', () => {
    for (const t of ['今天延托 30 分鐘', '延托 120 分鐘', '明天夜托 19:00-07:00', '明天臨托，9點到3點']) expect(isPriceMessage(t, now)).toBe(false);
    for (const t of ['夜托平日 1500', '延托每小時196', '月費 19000']) expect(isPriceMessage(t, now)).toBe(true);
  });

  it('puts the changes into the plan and keeps the rest', () => {
    const c = { ma: '20000', ms: '07:30', wd: '123456', mpd: '150' };
    expect(decodeRateChanges(encodeRateChanges(c))).toEqual(c);
    const p = applyRateChanges(RATE_PLAN_TEMPLATES.NEW_BABY, c);
    expect(p.monthly).toEqual({ ...RATE_PLAN_TEMPLATES.NEW_BABY.monthly, amount: 20000, start: '07:30', weekdays: [1, 2, 3, 4, 5, 6] });
    expect(p.meals).toEqual({ mode: 'PER_DAY', weekday: 150, holiday: 200 });
    expect(p.overtime_hourly).toBe(RATE_PLAN_TEMPLATES.NEW_BABY.overtime_hourly);
    expect(RATE_PLAN_TEMPLATES.NEW_BABY.monthly.amount).toBe(19000);
  });
});

describe('SettingsCommandService', () => {
  const kid = { id: 'c1', displayAlias: '湯圓' };
  const base = { userId: 'u1', children: [kid], inGroup: false, now };
  const prisma: any = {
    accessGrant: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(1) },
    child: { findMany: jest.fn(), update: jest.fn() },
    childRatePlan: { findUnique: jest.fn().mockResolvedValue({ plan: RATE_PLAN_TEMPLATES.NEW_BABY }) },
  };
  const children = { createChild: jest.fn().mockResolvedValue({ id: 'c2' }) };
  const invitations = { createInvitation: jest.fn().mockResolvedValue({ inviteUrl: '/accept-invite?token=abc' }) };
  const calendar = { setOverride: jest.fn().mockResolvedValue({}) };
  const bills = { getPlan: jest.fn(), savePlan: jest.fn() };
  const svc = new SettingsCommandService(prisma, children as any, invitations as any, calendar as any, bills as any);

  beforeEach(() => jest.clearAllMocks());

  it('adds a baby even when the caregiver has none yet, and only in a private chat', async () => {
    const r = await svc.handle({ ...base, children: [], text: '新增寶寶 小米 生日 2025/3/2' });
    expect(children.createChild).toHaveBeenCalledWith('u1', '小米', '2025-03-02');
    expect(r!.text).toContain('已新增寶寶「小米」');
    expect(r!.text).toContain('邀請小米的家長');
    const g = await svc.handle({ ...base, inGroup: true, text: '新增寶寶 小米' });
    expect(g!.text).toContain('私訊');
    expect(children.createChild).toHaveBeenCalledTimes(1);
  });

  it('does not add the same name twice', async () => {
    prisma.accessGrant.findMany.mockResolvedValueOnce([{ child: { display_alias: '湯圓' } }]);
    const r = await svc.handle({ ...base, text: '新增寶寶 湯圓' });
    expect(r!.text).toContain('已經有叫「湯圓」');
    expect(children.createChild).not.toHaveBeenCalled();
  });

  it('gives an invitation link for the one child', async () => {
    const r = await svc.handle({ ...base, text: '邀請家長' });
    expect(invitations.createInvitation).toHaveBeenCalledWith('u1', { childId: 'c1', targetRole: 'GUARDIAN', sharedVia: 'COPY_LINK' });
    expect(r!.text).toContain('accept-invite?token=abc');
    expect(r!.text).toContain('核對碼');
  });

  it('sets each day off through the calendar', async () => {
    const r = await svc.handle({ ...base, text: '12/24-12/26 休假' });
    expect(calendar.setOverride).toHaveBeenCalledTimes(3);
    expect(calendar.setOverride).toHaveBeenCalledWith('u1', '2026-12-25', true);
    expect(r!.text).toBe('已設定12/24（四）到12/26（六）（3 天）休假');
  });

  it('says a parent cannot set days off', async () => {
    calendar.setOverride.mockRejectedValueOnce(Object.assign(new Error('只有保母可以設定假日'), { status: 403 }));
    const r = await svc.handle({ ...base, text: '明天休假' });
    expect(r!.text).toBe('只有保母可以設定休假日喔');
  });

  it('changes the notice list of the child', async () => {
    prisma.child.findMany.mockResolvedValueOnce([{ id: 'c1', display_alias: '湯圓', notice_types: null }]);
    const r = await svc.handle({ ...base, text: '喝奶也要通知' });
    expect(prisma.child.update).toHaveBeenCalledWith({ where: { id: 'c1' }, data: { notice_types: ['FEED', 'TEMPERATURE', 'HEALTH'] } });
    expect(r!.text).toContain('湯圓：喝奶、體溫（37.5 度以上）、生病受傷');
  });

  it('shows a price change as a card and saves it only on 確認修改', async () => {
    const r = await svc.handle({ ...base, text: '月費 20000' });
    expect(r!.flex!.alt).toBe('湯圓的收費方式要這樣修改嗎？');
    const json = JSON.stringify(r!.flex!.contents);
    expect(json).toContain('19,000 元 → 20,000 元');
    expect(json).toContain('action=rate_plan&c=c1&k=ma:20000');
    expect(bills.savePlan).not.toHaveBeenCalled();

    bills.getPlan.mockResolvedValueOnce({ plan: RATE_PLAN_TEMPLATES.NEW_BABY, template: 'NEW_BABY' });
    const said = await svc.confirmRatePlan('u1', 'c1', 'ma:20000');
    expect(bills.savePlan).toHaveBeenCalledWith('u1', 'c1', 'NEW_BABY', expect.objectContaining({ monthly: expect.objectContaining({ amount: 20000 }) }));
    expect(said).toContain('已改好：月費 20,000 元');
  });

  it('leaves care requests and ordinary records to the rest of the worker', async () => {
    expect(await svc.handle({ ...base, text: '今天延托 30 分鐘' })).toBeNull();
    expect(await svc.handle({ ...base, text: '11:40 喝奶 150' })).toBeNull();
    expect(await svc.handle({ ...base, children: [], text: '11:40 喝奶 150' })).toBeNull();
  });
});

describe('instant notices follow the child list', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { worthNotice, noticeTypesOf } = require('../notifications/event-notice');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { noticeFace } = require('../line/flex/event-notice-flex.builder');

  it('keeps the old default when nothing was set', () => {
    expect(noticeTypesOf({ notice_types: null })).toEqual(['HEALTH', 'TEMPERATURE']);
    expect(worthNotice('FEED', {}, noticeTypesOf({}))).toBe(false);
    expect(worthNotice('TEMPERATURE', { value_celsius: 36.8 })).toBe(false);
    expect(worthNotice('TEMPERATURE', { value_celsius: 38 })).toBe(true);
  });

  it('sends milk at once when the list has it, and turns temperature off', () => {
    const types = noticeTypesOf({ notice_types: ['FEED', 'HEALTH'] });
    expect(worthNotice('FEED', { amount: 150 }, types)).toBe(true);
    expect(worthNotice('TEMPERATURE', { value_celsius: 39 }, types)).toBe(false);
    const face = noticeFace({ childAlias: '湯圓', eventType: 'FEED', time: '11:40', payload: { amount: 150, amount_unit: 'ml' }, recordedBy: '保母' });
    expect(face.title).toBe('湯圓的喝奶');
    expect(face.detail[0]).toContain('150');
    expect(face.sticker).toBe('milk');
  });
});

describe('notice settings in the app', () => {
  const rows: Record<string, any> = { c1: { notice_types: null } };
  const prisma: any = {
    accessGrant: { count: jest.fn(async ({ where }: any) => (where.user_id === 'u1' ? 1 : 0)) },
    child: {
      findUnique: jest.fn(async ({ where }: any) => rows[where.id]),
      update: jest.fn(async ({ where, data }: any) => { rows[where.id] = { ...rows[where.id], ...data }; }),
    },
  };
  const svc = new SettingsCommandService(prisma);

  it('lists every kind with the default on, and turns milk on and temperature off', async () => {
    const first = await svc.noticeSettings('u1', 'c1');
    expect(first.kinds.filter((k) => k.on).map((k) => k.key)).toEqual(['TEMPERATURE', 'HEALTH']);
    expect(first.kinds.find((k) => k.key === 'TEMPERATURE')!.hint).toBe('37.5 度以上才通知');
    await svc.setNoticeKind('u1', 'c1', 'FEED', true);
    const after = await svc.setNoticeKind('u1', 'c1', 'TEMPERATURE', false);
    expect(after.kinds.filter((k) => k.on).map((k) => k.key)).toEqual(['FEED', 'HEALTH']);
    expect(rows.c1.notice_types).toEqual(['FEED', 'HEALTH']);
  });

  it('turns both sleep records on together, and refuses someone without the child', async () => {
    await svc.setNoticeKind('u1', 'c1', 'SLEEP_START', true);
    expect(rows.c1.notice_types).toEqual(['FEED', 'SLEEP_START', 'SLEEP_END', 'HEALTH']);
    await expect(svc.noticeSettings('u2', 'c1')).rejects.toThrow('沒有這個孩子的照護權限');
    await expect(svc.setNoticeKind('u1', 'c1', 'NOPE', true)).rejects.toThrow('沒有這個通知項目');
  });
});

describe('safety checks', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { birthDateProblem } = require('./settings-command');

  it('refuses a birthday in the future or more than 12 years back', () => {
    expect(birthDateProblem('2026-12-08', now)).toBeNull();
    expect(birthDateProblem('2026-12-09', now)).toBe('生日是未來的日期');
    expect(birthDateProblem('2014-12-08', now)).toBeNull();
    expect(birthDateProblem('2014-12-07', now)).toBe('生日是 12 年以前');
  });

  it('does not add a baby with a future birthday from LINE', async () => {
    const children = { createChild: jest.fn() };
    const prisma: any = { accessGrant: { findMany: jest.fn().mockResolvedValue([]) } };
    const svc = new SettingsCommandService(prisma, children as any);
    const r = await svc.handle({ text: '新增寶寶 小米 生日 2027/3/2', userId: 'u1', children: [], inGroup: false, now });
    expect(r!.text).toContain('生日是未來的日期');
    expect(children.createChild).not.toHaveBeenCalled();
  });

  it('warns when fever notices are turned off by message', async () => {
    const prisma: any = {
      child: { findMany: jest.fn().mockResolvedValue([{ id: 'c1', display_alias: '湯圓', notice_types: null }]), update: jest.fn() },
    };
    const svc = new SettingsCommandService(prisma);
    const r = await svc.handle({ text: '體溫不用通知', userId: 'u1', children: [{ id: 'c1', displayAlias: '湯圓' }], inGroup: false, now });
    expect(r!.text).toContain('提醒：發燒之後不會馬上通知');
    expect(r!.text).toContain('傳「體溫要通知」');
    const quiet = await svc.handle({ text: '喝奶不用通知', userId: 'u1', children: [{ id: 'c1', displayAlias: '湯圓' }], inGroup: false, now });
    expect(quiet!.text).not.toContain('提醒');
  });
});
