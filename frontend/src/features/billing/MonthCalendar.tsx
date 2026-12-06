import React from 'react';
import { cx } from '../../lib/cx';
import { BillLine, DayCell } from './types';

const HEAD = ['日', '一', '二', '三', '四', '五', '六'];
const hm = (min: number) => { const m = ((min % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
export const stayText = (s: { start: number; end: number }) => `${hm(s.start)}–${s.end >= 1440 ? '隔天 ' : ''}${hm(s.end)}`;

/** The marks a day gets, in the order they are shown. */
export type Mark = { key: string; text: string; className: string; label: string };
export function marksFor(day: DayCell, lines: BillLine[]): Mark[] {
  const marks: Mark[] = [];
  const mine = lines.filter((l) => l.date === day.date);
  if (mine.some((l) => l.type === 'OVERTIME')) marks.push({ key: 'o', text: '延', className: 'bg-dot-orange/25', label: '延托' });
  if (mine.some((l) => l.type === 'TEMP' && !l.key.startsWith('MORNING'))) marks.push({ key: 't', text: '臨', className: 'bg-sky-soft', label: '臨托' });
  if (mine.some((l) => l.type === 'NIGHT')) marks.push({ key: 'n', text: '夜', className: 'bg-dot-blue/25', label: '夜托' });
  if (day.absence) marks.push(day.absence.kind === 'SICK'
    ? { key: 's', text: '病', className: 'bg-accent-soft', label: day.absence.receipt ? '病假（有收據）' : '病假' }
    : { key: 'p', text: '事', className: 'bg-well-2', label: '事假' });
  if (!day.stays.length && day.arrangements.length) marks.push({ key: 'a', text: '約', className: 'bg-sun-soft', label: '約好的托育' });
  return marks;
}

/**
 * The month at a glance: which days the child came, days off, leave and extra care. Tapping a day
 * shows how that day was charged.
 */
export const MonthCalendar: React.FC<{ period: string; days: DayCell[]; lines: BillLine[]; today: string; onPick: (d: DayCell) => void }> = ({ period, days, lines, today, onPick }) => {
  const lead = new Date(`${period}-01T00:00:00Z`).getUTCDay();
  return (
    <div className="rounded-[22px] bg-paper-raised border border-rule p-3">
      <div className="grid grid-cols-7 gap-1 text-center text-[13px] text-ink-2 mb-2" aria-hidden>
        {HEAD.map((h, i) => <span key={h} className={cx(i === 0 || i === 6 ? 'text-accent' : '')}>{h}</span>)}
      </div>
      <div role="group" aria-label={`${Number(period.slice(5))} 月`} className="grid grid-cols-7 gap-x-1 gap-y-2.5">
        {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} aria-hidden />)}
        {days.map((d) => {
          const n = Number(d.date.slice(8));
          const came = d.stays.length > 0;
          const marks = marksFor(d, lines);
          const said = [
            `${Number(d.date.slice(5, 7))}月${n}日`,
            d.holiday ? (d.holiday_name || '放假') : '',
            came ? `有來 ${d.stays.map(stayText).join('、')}` : '',
            ...marks.map((m) => m.label),
          ].filter(Boolean).join('，');
          return (
            <button
              key={d.date}
              type="button"
              aria-label={said}
              onClick={() => onPick(d)}
              className={cx(
                'relative min-h-[68px] rounded-[12px] px-0.5 pt-1.5 pb-1.5 flex flex-col items-center gap-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink',
                came ? 'bg-ok-soft' : d.holiday ? 'bg-well' : 'bg-paper',
                d.date === today && 'ring-2 ring-sun',
              )}
            >
              <span className={cx('text-[15px] leading-5', d.holiday ? 'text-accent' : 'text-ink', came && 'font-heavy')}>{n}</span>
              {came && <span className="text-[10px] leading-3 text-ink-2 tabular-nums">{hm(d.stays[0].start)}</span>}
              {marks.length > 0 && (
                <span className="flex flex-wrap justify-center gap-0.5">
                  {marks.slice(0, 2).map((m) => <span key={m.key} className={cx('rounded-full px-1 text-[11px] leading-4 text-ink', m.className)}>{m.text}</span>)}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <ul className="mt-4 flex flex-wrap gap-x-3 gap-y-1.5 text-[13px] text-ink-2" aria-label="圖例">
        <li className="flex items-center gap-1"><span className="w-3.5 h-3.5 rounded bg-ok-soft border border-rule" />有來</li>
        <li className="flex items-center gap-1"><span className="w-3.5 h-3.5 rounded bg-well border border-rule" />放假</li>
        {[['延', 'bg-dot-orange/25', '延托'], ['臨', 'bg-sky-soft', '臨托'], ['夜', 'bg-dot-blue/25', '夜托'], ['病', 'bg-accent-soft', '病假'], ['事', 'bg-well-2', '事假'], ['約', 'bg-sun-soft', '約好的']].map(([t, c, l]) => (
          <li key={t} className="flex items-center gap-1"><span className={cx('rounded-full px-1 text-[11px] leading-4 text-ink', c)}>{t}</span>{l}</li>
        ))}
      </ul>
    </div>
  );
};
