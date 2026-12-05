import type { Tone } from '../../components/ui';

export interface Invitation { id: string; status: string; target_role: string; accepted_by: string | null; expires_at: string }

export const roleLabel = (role: string) => (role === 'CAREGIVER' ? '保母' : role === 'GUARDIAN' ? '家長' : role);

/** Human status for an invitation; a PENDING one past its expiry is shown as expired. */
export function invitationStatus(inv: Invitation, now = new Date()): { label: string; tone: Tone; icon: string; hint: string } {
  const expired = new Date(inv.expires_at).getTime() <= now.getTime();
  switch (inv.status) {
    case 'PENDING':
      return expired
        ? { label: '已過期', tone: 'neutral', icon: 'timer_off', hint: '沒有人接受這個連結，需要的話請重新建立。' }
        : { label: '等待接受', tone: 'secondary', icon: 'hourglass_top', hint: '保母還沒打開連結接受。' };
    case 'ACCEPTED':
      return expired
        ? { label: '已過期', tone: 'neutral', icon: 'timer_off', hint: '未在期限內啟用，需要的話請重新邀請。' }
        : { label: '待你啟用', tone: 'primary', icon: 'how_to_reg', hint: '保母已接受。請先和保母核對下方核對碼，再啟用。' };
    case 'ACTIVE':
      return { label: '已啟用', tone: 'success', icon: 'check_circle', hint: '這位保母已經可以查看與記錄。' };
    case 'EXPIRED':
      return { label: '已過期', tone: 'neutral', icon: 'timer_off', hint: '連結已失效。' };
    case 'REVOKED':
      return { label: '已撤銷', tone: 'error', icon: 'block', hint: '這個邀請已被撤銷。' };
    default:
      return { label: '狀態不明', tone: 'neutral', icon: 'help', hint: '請重新整理確認最新狀態。' };
  }
}

export const formatDateTime = (iso: string) =>
  new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
