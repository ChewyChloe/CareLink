import React from 'react';
import { Button, Card, Chip, IconBadge } from '../../components/ui';
import { Invitation, formatDateTime, invitationStatus, roleLabel } from './invitations';

export const InvitationItem: React.FC<{ inv: Invitation; busy: boolean; onActivate?: () => void }> = ({ inv, busy, onActivate }) => {
  const st = invitationStatus(inv);
  const canActivate = inv.status === 'ACCEPTED' && st.label === '待你啟用' && onActivate;
  return (
    <Card as="article" className="flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <IconBadge icon={st.icon} tone={st.tone} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[16px] text-on-surface">{roleLabel(inv.target_role)}邀請</p>
            <Chip tone={st.tone}>{st.label}</Chip>
          </div>
          <p className="text-[13px] text-on-surface-variant mt-0.5">{st.hint}</p>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-[13px]">
        <div className="rounded-2xl bg-surface-container-low px-3 py-2">
          <dt className="text-on-surface-variant text-[12px]">有效至</dt>
          <dd className="text-on-surface">{formatDateTime(inv.expires_at)}</dd>
        </div>
        <div className="rounded-2xl bg-surface-container-low px-3 py-2">
          <dt className="text-on-surface-variant text-[12px]">接受帳號核對碼</dt>
          <dd className="text-on-surface tracking-wider">{inv.accepted_by ? inv.accepted_by.slice(-6) : '尚未接受'}</dd>
        </div>
      </dl>
      {canActivate && <Button icon="verified_user" onClick={onActivate} disabled={busy} block>核對後啟用</Button>}
    </Card>
  );
};
