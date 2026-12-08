import { clockTime } from './mock-care-extraction.provider';

describe('clockTime', () => {
  it('always gives Arabic digits', () => {
    expect(clockTime('十一點半')).toBe('11:30');
    expect(clockTime('十點')).toBe('10:00');
    expect(clockTime('十二點')).toBe('12:00');
    expect(clockTime('兩點半')).toBe('02:30');
    expect(clockTime('七點')).toBe('19:00');
    expect(clockTime('六點半')).toBe('18:30');
    expect(clockTime('11:40')).toBe('11:40');
    expect(clockTime('11點40')).toBe('11:40');
    expect(clockTime('9點')).toBe('09:00');
  });
});
