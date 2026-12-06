import * as fs from 'fs';
import * as path from 'path';
import { decodeCsv, normalizeCity, parseClosurePage, parseOfficeCalendar, pickCalendarFiles } from './taiwan-calendar';

describe('office calendar (人事行政總處 辦公日曆表)', () => {
  // The real 2027 (民國 116) file as published on data.gov.tw.
  const days = parseOfficeCalendar(decodeCsv(fs.readFileSync(path.join(__dirname, 'fixtures/dgpa-116.csv'))));
  const day = (d: string) => days.find((x) => x.date === d);

  it('reads every date of the year', () => {
    expect(days).toHaveLength(365);
    expect(day('2027-01-01')).toEqual({ date: '2027-01-01', isHoliday: true, name: '開國紀念日' });
    expect(day('2027-01-04')).toMatchObject({ isHoliday: false });
    expect(day('2027-01-02')).toMatchObject({ isHoliday: true }); // Saturday
    expect(day('2027-02-09')).toMatchObject({ isHoliday: true, name: '補假' });
  });

  it('reads Big5 files too', () => {
    const big5 = Buffer.from([0xa6, 0xe8, 0xa4, 0xb8, 0xa4, 0xe9, 0xb4, 0xc1]); // 西元日期
    expect(decodeCsv(big5)).toBe('西元日期');
  });

  it('uses the latest plain file of each year', () => {
    const field = [{ name: '西元日期' }, { name: '是否放假' }];
    const list = [
      { resourceDescription: '114年中華民國政府行政機關辦公日曆表', resourceField: field, resourceDownloadUrl: 'a' },
      { resourceDescription: '114年中華民國政府行政機關辦公日曆表_Google行事曆專用', resourceField: [{ name: 'Subject' }], resourceDownloadUrl: 'g' },
      { resourceDescription: '114年中華民國政府行政機關辦公日曆表(1141020更新)', resourceField: field, resourceDownloadUrl: 'b' },
      { resourceDescription: '115年中華民國政府行政機關辦公日曆表', resourceField: field, resourceDownloadUrl: 'c' },
    ];
    expect(pickCalendarFiles(list, [2025, 2026, 2027]).map((f) => [f.year, f.url])).toEqual([[2025, 'b'], [2026, 'c']]);
  });
});

describe('typhoon closures (天然災害停止上班及上課情形)', () => {
  const row = (city: string, ...lines: string[]) =>
    `<TR><TD headers='city_Name' vAlign=center align=left width='18%'><FONT>${city}</FONT></TD><TD headers='StopWorkSchool_Info' vAlign=center align=left width='70%'>${lines.map((l) => `<FONT color=#FF0000>${l}</FONT><br>`).join('')}</TD></TR>`;
  const page = `<TABLE id="Table"><TR class="Table_Head"><TH>縣市名稱</TH><TH>是否停止上班上課情形</TH></TR><TBODY>
    ${row('臺北市', '今天停止上班、停止上課。', '明天照常上班、照常上課。')}
    ${row('新北市', '烏來區、石碇區今天停止上班、停止上課。', '明天(10月3日)停止上班、停止上課。')}
    ${row('台中市', '今天上午照常上班、照常上課，下午停止上班、停止上課。')}
    ${row('花蓮縣', '今天停止上班、停止上課。')}
    ${row('高雄市', '今天照常上班、照常上課。')}
  </TBODY></TABLE>`;

  it('reads each city, whole-day or partial, for today and tomorrow', () => {
    const c = parseClosurePage(page, '2026-10-02');
    const by = (city: string, date: string) => c.find((x) => x.city === city && x.date === date);
    expect(by('臺北市', '2026-10-02')).toMatchObject({ scope: 'FULL' });
    expect(by('臺北市', '2026-10-03')).toBeUndefined();
    expect(by('新北市', '2026-10-02')).toMatchObject({ scope: 'PARTIAL' });
    expect(by('新北市', '2026-10-03')).toMatchObject({ scope: 'FULL' });
    expect(by('臺中市', '2026-10-02')).toMatchObject({ scope: 'PARTIAL' }); // 台 read as 臺
    expect(by('花蓮縣', '2026-10-02')).toMatchObject({ scope: 'FULL' });
    expect(c.find((x) => x.city === '高雄市')).toBeUndefined();
  });

  it('a quiet day has no closures', () => {
    expect(parseClosurePage('<TABLE><TR><TD colspan=2><h2>無停班停課訊息。</h2></TD></TR></TABLE>', '2026-12-06')).toEqual([]);
  });

  it('city names', () => {
    expect(normalizeCity(' 台東縣 ')).toBe('臺東縣');
    expect(normalizeCity('火星市')).toBeNull();
  });
});
