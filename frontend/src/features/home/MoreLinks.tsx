import React from 'react';
import { useNavigate } from 'react-router-dom';
import { CareIcon, CareIconName } from '../../components/ui';

interface Item { to: string; label: string; hint: string; icon: CareIconName; onClick?: () => void }

/** Destinations that are not in the bottom navigation, as one raised list. */
export const MoreLinks: React.FC<{ showInvitations: boolean; childQuery?: string; onAddChild?: () => void; onEditChild?: () => void }> = ({ showInvitations, childQuery = '', onAddChild, onEditChild }) => {
  const navigate = useNavigate();
  const items: Item[] = [
    ...(showInvitations ? [{ to: '/paperwork', label: '文件與期限', hint: '要交給居托中心的文件、換證和體檢日期', icon: 'journal' as CareIconName }] : []),
    { to: `/arrangements${childQuery}`, label: '臨托・延托・夜托', hint: '先跟對方說好，對方在 LINE 上就能回覆', icon: 'calendar' },
    { to: `/medication${childQuery}`, label: '餵藥單', hint: '家長填寫劑量和時間，餵完按一下回報', icon: 'medicine' },
    { to: `/foods${childQuery}`, label: '副食品試吃', hint: '吃過什麼、哪些要留意', icon: 'baby-food' },
    { to: `/development${childQuery}`, label: '發展小問題', hint: '免費發展篩檢前，先想想平常的樣子', icon: 'growth' },
    { to: `/calendar${childQuery}`, label: '月曆與月報', hint: '每天的紀錄、這個月的成長', icon: 'calendar' },
    ...(showInvitations ? [{ to: '/invitations', label: '照護邀請', hint: '傳連結給家長，核對後啟用', icon: 'profile' as CareIconName }] : []),
    ...(showInvitations ? [{ to: '/partners', label: '夥伴保母', hint: '和另一位保母一起照顧，寶寶全部共用', icon: 'profile' as CareIconName }] : []),
    ...(showInvitations ? [{ to: '/line-group', label: 'LINE 群組', hint: '提醒發到家長和保母的群組', icon: 'message' as CareIconName }] : []),
    { to: `/notices${childQuery}`, label: '通知項目', hint: '哪些紀錄要馬上用 LINE 通知', icon: 'message' },
    ...(showInvitations ? [{ to: '/holidays', label: '假日與縣市', hint: '國定假日、颱風假、你自己的休假', icon: 'calendar' as CareIconName }] : []),
    { to: '/billing/plan', label: '收費方式與契約', hint: '契約照片、收費項目、補助與試算', icon: 'download' },
    ...(showInvitations ? [{ to: '/visit-pack', label: '訪視資料', hint: '居托中心來看時，整理成一份 PDF', icon: 'journal' as CareIconName }] : []),
    { to: `/ledger${childQuery}`, label: '紀錄驗證', hint: '核對紀錄有沒有被修改過', icon: 'confirm' },
    ...(onEditChild ? [{ to: '#edit-child', label: '寶寶資料', hint: '修改名字、生日', icon: 'profile' as CareIconName, onClick: onEditChild }] : []),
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
