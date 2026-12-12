import React from 'react';
import { useNavigate } from 'react-router-dom';
import { CareIcon, CareIconName } from '../../components/ui';

interface Item { to: string; label: string; hint: string; icon: CareIconName; onClick?: () => void }

/** Destinations that are not in the bottom navigation, as one raised list. */
export const MoreLinks: React.FC<{ showInvitations: boolean; childQuery?: string; onAddChild?: () => void; onEditChild?: () => void }> = ({ showInvitations, childQuery = '', onAddChild, onEditChild }) => {
  const navigate = useNavigate();
  const items: Item[] = [
    { to: `/arrangements${childQuery}`, label: '臨托・延托・夜托', hint: '先跟對方說好，對方在 LINE 上就能回覆', icon: 'calendar' },
    { to: `/calendar${childQuery}`, label: '月曆與月報', hint: '每天記了什麼、這個月的成長', icon: 'calendar' },
    ...(showInvitations ? [{ to: '/invitations', label: '照護邀請', hint: '傳連結給家長，核對後啟用', icon: 'profile' as CareIconName }] : []),
    ...(showInvitations ? [{ to: '/partners', label: '夥伴保母', hint: '和另一位保母一起照顧，寶寶全部共用', icon: 'profile' as CareIconName }] : []),
    ...(showInvitations ? [{ to: '/line-group', label: 'LINE 群組', hint: '提醒發到家長和保母的群組', icon: 'message' as CareIconName }] : []),
    { to: `/notices${childQuery}`, label: '通知項目', hint: '哪些紀錄要馬上用 LINE 通知', icon: 'message' },
    ...(showInvitations ? [{ to: '/holidays', label: '假日與縣市', hint: '國定假日、颱風假、你自己的休假', icon: 'calendar' as CareIconName }] : []),
    { to: '/billing/plan', label: '收費方式與契約', hint: '紙本契約的照片與收費項目', icon: 'download' },
    ...(onEditChild ? [{ to: '#edit-child', label: '寶寶資料', hint: '改名字、生日', icon: 'profile' as CareIconName, onClick: onEditChild }] : []),
    ...(onAddChild ? [{ to: '#add-child', label: '新增寶寶', hint: '開始照顧新的寶寶', icon: 'add' as CareIconName, onClick: onAddChild }] : []),
  ];
  return (
    <nav aria-label="其他功能" className="rounded-card bg-paper-raised border border-rule px-4">
      {items.map((it, i) => (
        <button
          key={it.to}
          type="button"
          onClick={() => (it.onClick ? it.onClick() : navigate(it.to))}
          className={'w-full min-h-[64px] flex items-center gap-3 py-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink ' + (i ? 'dash-rule bg-top' : '')}
        >
          <CareIcon name={it.icon} size={36} />
          <span className="flex-1 min-w-0">
            <span className="block text-[17px] text-ink">{it.label}</span>
            <span className="block text-[14px] text-ink-2 truncate">{it.hint}</span>
          </span>
          <span aria-hidden className="text-[20px] text-ink-2">›</span>
        </button>
      ))}
    </nav>
  );
};
