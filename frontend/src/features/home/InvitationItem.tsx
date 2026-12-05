import React from 'react';
import { Button } from '../../components/ui';
import { cx } from '../../lib/cx';
import { Invitation, formatDateTime, invitationStatus, roleLabel } from './invitations';

/** One row of the invitation log: who it was for, its state in words, and the activate action when due. */
export const InvitationItem: React.FC<{ inv: Invitation; busy: boolean; onActivate?: () => void }> = ({ inv, busy, onActivate }) => {
  const st = invitationStatus(inv);
  const canActivate = inv.status === 'ACCEPTED' && st.label === '待你啟用' && onActivate;
  const code = inv.accepted_by ? inv.accepted_by.slice(-6) : '';
  return (
    <li className="py-3 flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[16px] text-ink">{roleLabel(inv.target_role)}邀請</p>
        <span className={cx('text-[15px] shrink-0', st.attention ? 'text-accent' : st.done ? 'text-ok' : 'text-ink-3')}>{st.label}</span>
      </div>
      <p className="text-[14px] text-ink-2">{st.hint}</p>
      <p className="text-[14px] text-ink-3 tabular-nums">
        有效至 {formatDateTime(inv.expires_at)}，{code ? <>核對碼 <span className="text-ink">{code}</span></> : '尚未接受'}
      </p>
      {canActivate && <Button onClick={onActivate} disabled={busy} className="mt-2 self-start">核對後啟用</Button>}
    </li>
  );
};
