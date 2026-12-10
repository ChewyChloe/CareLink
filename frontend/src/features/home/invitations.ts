export interface Invitation { id: string; status: string; target_role: string; accepted_by: string | null; expires_at: string }

export const roleLabel = (role: string) => (role === 'CAREGIVER' ? '保母' : role === 'GUARDIAN' ? '家長' : role);

/**
 * Human status for an invitation; a PENDING one past its expiry is shown as expired.
 * `attention` marks the one state the caregiver has to act on; `done` marks an active one.
 */
export function invitationStatus(inv: Invitation, now = new Date()): { label: string; attention?: boolean; done?: boolean; hint: string } {
  const expired = new Date(inv.expires_at).getTime() <= now.getTime();
  switch (inv.status) {
    case 'PENDING':
      return expired
        ? { label: '已過期', hint: '沒有人接受這個連結，需要的話請重新建立' }
        : { label: '等待接受', hint: '家長還沒打開連結接受' };
    case 'ACCEPTED':
      return expired
        ? { label: '已過期', hint: '未在期限內啟用，需要的話請重新邀請' }
        : { label: '待你啟用', attention: true, hint: '家長已接受。請先和家長確認核對碼一致，再啟用' };
    case 'ACTIVE':
      return { label: '已啟用', done: true, hint: '這位家長已經看得到孩子的日誌' };
    case 'EXPIRED':
      return { label: '已過期', hint: '連結已失效' };
    case 'REVOKED':
    case 'CANCELLED':
      return { label: '已作廢', hint: '這個連結已經不能用了' };
    default:
      return { label: '狀態不明', hint: '請重新整理確認最新狀態' };
  }
}

export const formatDateTime = (iso: string) =>
  new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
