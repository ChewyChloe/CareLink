import React from 'react';
import { Button, CareIcon } from '../../components/ui';
import { cx } from '../../lib/cx';
import { Invitation, formatDateTime, invitationStatus, roleLabel } from './invitations';

/** One invitation as a white card: who it was for, its state as a pill, and the activate action when due. */
export const InvitationItem: React.FC<{ inv: Invitation; busy: boolean; onActivate?: () => void; onCancel?: () => void }> = ({ inv, busy, onActivate, onCancel }) => {
  const st = invitationStatus(inv);
  const live = (inv.status === 'PENDING' || inv.status === 'ACCEPTED') && new Date(inv.expires_at).getTime() > Date.now();
  const canActivate = inv.status === 'ACCEPTED' && st.label === '待你啟用' && onActivate;
  const code = inv.accepted_by ? inv.accepted_by.slice(-6) : '';
  return (
    <li className="rounded-[20px] bg-paper-raised border border-rule px-4 py-4 flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <CareIcon name="nav-handoff" size={64} />
        <span className="w-px self-stretch bg-rule" aria-hidden />
        <div className="min-w-0 flex-1 flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[20px] text-ink font-heavy">{roleLabel(inv.target_role)}邀請</p>
            <span className={cx('h-7 px-3 rounded-full text-[14px] leading-7', st.done ? 'bg-ok-chip text-ok' : st.attention || inv.status === 'PENDING' ? 'bg-sun-mid text-ink' : 'bg-well-2 text-ink-2')}>{st.label}</span>
          </div>
          <p className="text-[15px] leading-6 text-ink-2">{st.hint}</p>
          {!canActivate && (
            <p className="text-[15px] text-ink-2 tabular-nums border-t border-rule pt-2 mt-1">
              有效至 {formatDateTime(inv.expires_at)}・{code ? <>核對碼 <span className="text-ink">{code}</span></> : '尚未接受'}
            </p>
          )}
        </div>
      </div>
      {canActivate && (
        <div className="flex flex-col gap-2 border-t border-rule pt-3">
          <p className="text-[15px] text-ink-2 tabular-nums">有效至 {formatDateTime(inv.expires_at)}</p>
          <div className="flex items-center gap-3">
            <span className="flex-1 min-w-0 h-12 rounded-full border border-rule bg-paper overflow-hidden flex items-center">
              <span className="h-full px-4 bg-well flex items-center text-[15px] text-ink-2">核對碼</span>
              <span className="flex-1 text-center text-[19px] text-ink font-heavy tracking-widest tabular-nums">{code}</span>
            </span>
            <Button onClick={onActivate} disabled={busy} className="shrink-0">核對後啟用</Button>
          </div>
        </div>
      )}
      {live && onCancel && (
        <button type="button" onClick={onCancel} disabled={busy}
          className="self-end min-h-[44px] px-2 text-[15px] text-ink-2 underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink rounded-control">
          作廢這個連結
        </button>
      )}
    </li>
  );
};
