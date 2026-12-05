import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, ChildAvatar, Chip, Icon, IconBadge, Tone } from '../../components/ui';
import { cx } from '../../lib/cx';
import type { ChildOverviewItem } from './types';

const statusTone = (s: string): { tone: Tone; icon: string } => {
  if (s.includes('照護中')) return { tone: 'success', icon: 'favorite' };
  if (s.includes('已完成')) return { tone: 'tertiary', icon: 'home' };
  return { tone: 'neutral', icon: 'schedule' };
};

interface Shortcut { label: string; icon: string; tone: Tone; to: string }

export const ChildCard: React.FC<{ child: ChildOverviewItem }> = ({ child }) => {
  const navigate = useNavigate();
  const q = `?child_id=${encodeURIComponent(child.id)}`;
  const canWrite = child.scopes?.includes('CARE_WRITE');
  const shortcuts: Shortcut[] = [
    { label: '今日日誌', icon: 'auto_stories', tone: 'primary', to: `/timeline${q}` },
    ...(canWrite ? [{ label: '新增紀錄', icon: 'add_circle', tone: 'secondary' as Tone, to: `/entry${q}` }] : []),
    { label: '日曆', icon: 'calendar_month', tone: 'tertiary', to: `/calendar${q}` },
    { label: '報表', icon: 'bar_chart', tone: 'success', to: `/reports${q}` },
  ];
  const status = statusTone(child.todayCareStatus);

  return (
    <Card as="article" padded={false} aria-label={child.nickname} className="overflow-hidden">
      <div className="p-4 flex items-start gap-3">
        <ChildAvatar name={child.nickname} src={child.avatarUrl} size={56} />
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline gap-2 min-w-0">
            <h2 className="text-[19px] leading-7 text-on-surface truncate">{child.nickname}</h2>
            {child.ageText && <span className="text-[13px] text-on-surface-variant shrink-0">{child.ageText}</span>}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <Chip tone={status.tone} icon={status.icon}>{child.todayCareStatus}</Chip>
            {child.pendingHandoffCount > 0 && <Chip tone="secondary" icon="notifications">{child.pendingHandoffCount} 項提醒</Chip>}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[26px] leading-8 text-primary tabular-nums">{child.todayRecordCount}</p>
          <p className="text-[12px] text-on-surface-variant">今日紀錄</p>
        </div>
      </div>

      <div className="mx-4 mb-3 flex items-center gap-2 rounded-2xl bg-surface-container-low px-3 py-2.5 text-[14px] min-w-0">
        <Icon name="history" size={18} className="text-on-surface-variant" />
        {child.latestEventText ? (
          <p className="truncate text-on-surface"><span className="text-on-surface-variant">最近 </span>{child.latestEventText}</p>
        ) : (
          <p className="truncate text-on-surface-variant">今天還沒有紀錄</p>
        )}
      </div>

      <nav aria-label={`${child.nickname}的功能`} className={cx('grid border-t border-surface-container-high/70', shortcuts.length === 4 ? 'grid-cols-4' : 'grid-cols-3')}>
        {shortcuts.map((s) => (
          <button
            key={s.label}
            type="button"
            onClick={() => navigate(s.to)}
            className="min-h-[72px] flex flex-col items-center justify-center gap-1 py-2.5 transition-colors hover:bg-surface-container-low active:bg-surface-container focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
          >
            <IconBadge icon={s.icon} tone={s.tone} size="sm" />
            <span className="text-[13px] text-on-surface">{s.label}</span>
          </button>
        ))}
      </nav>
    </Card>
  );
};
