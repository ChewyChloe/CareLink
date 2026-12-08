import React, { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { BottomSheet } from './BottomSheet';
import { CareIcon, CareIconName } from './CareIcon';

/** The round profile sticker in a page header. Opens the places that are not in the bottom bar. */
export const ProfileButton: React.FC = () => {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { search } = useLocation();
  const { user } = useAuth();
  const childId = new URLSearchParams(search).get('child_id');
  const q = childId ? `?child_id=${encodeURIComponent(childId)}` : '';
  const isCaregiver = Boolean(user?.grants?.some((g) => g.role === 'CAREGIVER'));
  const items: Array<{ to: string; label: string; icon: CareIconName }> = [
    { to: `/calendar${q}`, label: '月曆與月報', icon: 'calendar' },
    ...(isCaregiver ? [{ to: '/invitations', label: '照護邀請', icon: 'profile' as CareIconName }] : []),
    ...(isCaregiver ? [{ to: '/line-group', label: 'LINE 群組', icon: 'message' as CareIconName }] : []),
    { to: `/notices${q}`, label: '通知項目', icon: 'message' },
    { to: `/billing/plan${q}`, label: '收費方式與契約', icon: 'billing' },
    { to: `/billing${q}`, label: '費用帳務', icon: 'nav-billing' },
    ...(isCaregiver ? [{ to: '/children?add=1', label: '新增寶寶', icon: 'add' as CareIconName }] : []),
    { to: '/my-data', label: '隱私與資料', icon: 'profile' },
  ];
  return (
    <>
      <button
        type="button"
        aria-label="我的"
        title="我的"
        onClick={() => setOpen(true)}
        className="w-14 h-14 rounded-full bg-accent-soft inline-flex items-center justify-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
      >
        <CareIcon name="profile" size={40} />
      </button>
      <BottomSheet open={open} onClose={() => setOpen(false)} title="我的">
        <nav aria-label="其他功能" className="flex flex-col pb-2">
          {items.map((it, i) => (
            <button
              key={it.to}
              type="button"
              onClick={() => { setOpen(false); navigate(it.to); }}
              className={'min-h-[60px] flex items-center gap-3 text-left text-[18px] text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink ' + (i ? 'border-t border-rule' : '')}
            >
              <CareIcon name={it.icon} size={38} />
              <span className="flex-1">{it.label}</span>
              <span aria-hidden className="text-ink-2 text-[20px]">›</span>
            </button>
          ))}
        </nav>
      </BottomSheet>
    </>
  );
};
