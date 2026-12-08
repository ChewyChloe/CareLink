import { afterEnd, parseArrangementAsk } from './arrangement-ask';

const now = new Date('2026-12-08T13:00:00+08:00');

describe('延托 / 臨托 / 夜托 in a LINE message', () => {
  it.each([
    ['延托 30 分鐘', { kind: 'OVERTIME', care_date: '2026-12-08', extra_minutes: 30 }],
    ['今天延托半小時', { kind: 'OVERTIME', care_date: '2026-12-08', extra_minutes: 30 }],
    ['明天延托1小時', { kind: 'OVERTIME', care_date: '2026-12-09', extra_minutes: 60 }],
    ['今天延托到7點半', { kind: 'OVERTIME', care_date: '2026-12-08', end_time: '19:30' }],
    ['延托到18:30', { kind: 'OVERTIME', care_date: '2026-12-08', end_time: '18:30' }],
    ['12/13 臨托 9點到3點', { kind: 'TEMP', care_date: '2026-12-13', start_time: '09:00', end_time: '15:00' }],
    ['後天夜托', { kind: 'NIGHT', care_date: '2026-12-10' }],
    ['延托', { kind: 'OVERTIME', care_date: '2026-12-08' }],
  ])('%s', (text, want) => expect(parseArrangementAsk(text, now)).toEqual(want));

  it('is not about other messages', () => {
    expect(parseArrangementAsk('11:40 喝奶 150', now)).toBeNull();
  });

  it('adds the minutes to the usual pickup time', () => {
    expect(afterEnd('18:00', 30)).toBe('18:30');
    expect(afterEnd('17:45', 90)).toBe('19:15');
    expect(afterEnd('23:30', 60)).toBeNull();
  });
});
