import { CareFact, dayFacts, DayFacts } from './day-facts';
import { ageMonths, DEV_STAGES, stageAt } from './dev-check';
import { foodList, foodsIn } from './foods';
import { findTrends } from './trends';

const day = (date: string, o: Partial<DayFacts> = {}): DayFacts => ({ date, milk_ml: 600, sleep_min: 120, diapers: 5, bowels: 1, hours: 9, open: false, ...o });
const dates = (n: number, last = '2026-12-18') => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${last}T00:00:00Z`) - (n - 1 - i) * 864e5).toISOString().slice(0, 10));
const run = (n: number, tail: Array<Partial<DayFacts>>) => { const ds = dates(n); return findTrends(ds.map((d, i) => day(d, tail[i - (n - tail.length)] || {})), '2026-12-18'); };
const metrics = (t: ReturnType<typeof run>) => t.items.map((i) => i.metric);
const at = (s: string) => new Date(`${s}:00+08:00`);
const fact = (type: string, when: string, payload: any = {}): CareFact => ({ id: `${type}${when}`, type, at: at(when), payload });

describe('a child against their own usual days', () => {
  it('says nothing while the days are the same, or there are too few', () => {
    expect(run(12, [])).toMatchObject({ status: 'READY', items: [] });
    expect(run(6, [{ milk_ml: 100 }, { milk_ml: 100 }])).toMatchObject({ status: 'LEARNING', items: [] });
  });

  it('milk needs two low days in a row, with the numbers in the words', () => {
    expect(metrics(run(12, [{ milk_ml: 300 }]))).toEqual([]);
    const t = run(12, [{ milk_ml: 400 }, { milk_ml: 380 }]);
    expect(t.items).toEqual([{ metric: 'MILK', title: '奶量連兩天比平常少', detail: '12/17 400 ml、12/18 380 ml，平常一天約 600 ml' }]);
  });

  it('a day with no milk written down is not a day without milk', () => {
    expect(metrics(run(12, [{ milk_ml: 0 }, { milk_ml: 0 }]))).toEqual([]);
  });

  it('sleep, diapers and bowel movements', () => {
    expect(metrics(run(12, [{ sleep_min: 60 }, { sleep_min: 50 }]))).toEqual(['SLEEP']);
    expect(metrics(run(12, [{ diapers: 2 }]))).toEqual(['DIAPER']);
    expect(metrics(run(12, [{ diapers: 3 }]))).toEqual([]);
    const none = run(12, [{ bowels: 0 }, { bowels: 0 }, { bowels: 0 }]);
    expect(none.items[0]).toMatchObject({ metric: 'BOWEL', title: '連續 3 個托育日沒有排便紀錄' });
    expect(none.items[0].detail).toContain('12/15');
    expect(metrics(run(12, [{ bowels: 0 }, { bowels: 0 }]))).toEqual([]);
  });

  it('a child who usually goes every third day is only noticed later', () => {
    const ds = dates(14);
    const every3 = (gap: number) => findTrends(ds.map((d, i) => day(d, { bowels: i < 14 - gap && i % 3 === 0 ? 1 : 0 })), '2026-12-18');
    expect(every3(1).items).toEqual([]);
    expect(findTrends(ds.map((d, i) => day(d, { bowels: [0, 3, 6, 9].includes(i) ? 1 : 0 })), '2026-12-18').items.map((i) => i.metric)).toEqual(['BOWEL']);
  });

  it('leaves out half days, the day not over yet, and old days', () => {
    expect(metrics(run(12, [{ milk_ml: 200, hours: 3 }, { milk_ml: 200, hours: 3 }]))).toEqual([]);
    expect(metrics(run(12, [{ milk_ml: 400 }, { milk_ml: 100, open: true }]))).toEqual([]);
    const old = dates(12).map((d, i) => day(d, i > 9 ? { milk_ml: 100, diapers: 1 } : {}));
    expect(findTrends(old, '2027-01-10').items).toEqual([]);
  });

  it('counts a day from the records: soiled diapers, sleep over midnight, no plans', () => {
    const d = dayFacts([
      fact('CHECK_IN', '2026-12-18T08:00'), fact('FEED', '2026-12-18T09:00', { amount: 150 }), fact('FEED', '2026-12-18T18:00', { amount: 150, temporal_status: 'PLANNED' }),
      fact('DIAPER', '2026-12-18T10:00', { condition: 'SOILED' }), fact('BOWEL_MOVEMENT', '2026-12-18T10:03'), fact('DIAPER', '2026-12-18T12:00', { condition: 'WET' }),
      fact('CHECK_OUT', '2026-12-18T17:30'), fact('SLEEP_START', '2026-12-18T23:00'), fact('SLEEP_END', '2026-12-19T01:00'),
    ]);
    expect(d[0]).toEqual({ date: '2026-12-18', milk_ml: 150, sleep_min: 60, diapers: 2, bowels: 1, hours: 9.5, open: false });
    expect(d[1]).toMatchObject({ date: '2026-12-19', sleep_min: 60 });
  });
});

describe('development stages', () => {
  it('ages in whole months, also from a long month', () => {
    expect(ageMonths('2026-06-24', '2026-12-24')).toBe(6);
    expect(ageMonths('2026-06-25', '2026-12-24')).toBe(5);
    expect(ageMonths('2026-08-31', '2027-02-28')).toBe(6);
  });
  it('covers 6 months to under 7 years without a gap, four questions each', () => {
    expect([5, 6, 9, 10, 17, 18, 24, 36, 60, 83, 84].map((m) => stageAt(m)?.stage ?? null)).toEqual([null, 1, 1, 2, 2, 3, 4, 5, 6, 6, null]);
    for (const s of DEV_STAGES) { expect(s.questions).toHaveLength(4); expect(s.askAt).toBeGreaterThanOrEqual(s.from); }
  });
});

describe('foods tried', () => {
  it('finds the foods in the words', () => {
    expect(foodsIn('南瓜雞肉粥半碗').sort()).toEqual(['南瓜', '米', '雞肉'].sort());
    expect(foodsIn('蛋黃泥')).toEqual(['蛋黃']);
    expect(foodsIn('地瓜葉')).toEqual(['地瓜葉']);
    expect(foodsIn('今天不吃蛋，吃了香蕉')).toEqual(['香蕉']);
  });

  it('lists each food once with its first day, and marks one with a reaction soon after', () => {
    const list = foodList([
      fact('MEAL', '2026-12-10T12:00', { description: '白粥' }), fact('MEAL', '2026-12-11T12:00', { description: '白粥' }), fact('MEAL', '2026-12-12T12:00', { description: '白粥' }), fact('MEAL', '2026-12-13T12:00', { description: '白粥' }),
      fact('MEAL', '2026-12-13T12:00', { description: '蒸蛋' }), fact('HEALTH', '2026-12-13T15:00', { condition: 'OTHER', description: '嘴巴旁邊紅疹' }),
      fact('MEAL', '2026-12-14T12:00', { description: '蘋果泥', completion: 'REFUSED' }),
    ], []);
    expect(list.map((f) => [f.food, f.status, f.times, f.first_on])).toEqual([['雞蛋', 'WATCH', 1, '2026-12-13'], ['米', 'TRIED', 4, '2026-12-10']]);
    expect(list[0]).toMatchObject({ allergen: true, reaction: { on: '2026-12-13', text: '嘴巴旁邊紅疹' } });
  });

  it('what someone marked wins, and "no rash" is not a rash', () => {
    const facts = [fact('MEAL', '2026-12-13T12:00', { description: '蒸蛋' }), fact('HEALTH', '2026-12-13T15:00', { condition: 'OTHER', description: '沒有紅疹' })];
    expect(foodList(facts, [])[0].status).toBe('NEW');
    expect(foodList(facts, [{ food: '雞蛋', status: 'OK', note: null }, { food: '花生', status: 'AVOID', note: '醫師說先不要' }]).map((f) => [f.food, f.status])).toEqual([['花生', 'AVOID'], ['雞蛋', 'OK']]);
  });
});
