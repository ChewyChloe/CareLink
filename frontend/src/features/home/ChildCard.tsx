import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui';
import type { ChildOverviewItem } from './types';

const linkClass =
  'h-11 inline-flex items-center text-[15px] text-accent underline underline-offset-4 decoration-accent/30 hover:decoration-accent ' +
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent rounded-control';

/** One child's day in a sentence, with the two things people do next and two quieter links. */
export const ChildCard: React.FC<{ child: ChildOverviewItem }> = ({ child }) => {
  const navigate = useNavigate();
  const q = `?child_id=${encodeURIComponent(child.id)}`;
  const canWrite = child.scopes?.includes('CARE_WRITE');
  const n = child.todayRecordCount;
  const status = child.todayCareStatus.replace(/^今日/, "");
  const day = n > 0 ? `${status}，今天記了 ${n} 筆。` : `${status}，今天還沒有紀錄。`;

  return (
    <article aria-label={child.nickname} className="flex flex-col gap-3">
      <header className="flex items-baseline gap-3">
        <h2 className="text-[26px] leading-9 text-ink">{child.nickname}</h2>
        {child.ageText && <span className="text-[15px] text-ink-2">{child.ageText}</span>}
      </header>
      <div className="text-[16px] leading-7 text-ink-2">
        <p>{day}</p>
        {child.latestEventText && <p>最近一筆是 {child.latestEventText}。</p>}
        {child.pendingHandoffCount > 0 && <p className="text-accent">交班有 {child.pendingHandoffCount} 項等處理。</p>}
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <Button variant="outline" onClick={() => navigate(`/timeline${q}`)}>看今天的日誌</Button>
        {canWrite && <Button variant="outline" onClick={() => navigate(`/entry${q}`)}>記一筆</Button>}
        <button type="button" className={linkClass} onClick={() => navigate(`/calendar${q}`)}>月曆</button>
        <button type="button" className={linkClass} onClick={() => navigate(`/reports${q}`)}>月報</button>
      </div>
    </article>
  );
};
