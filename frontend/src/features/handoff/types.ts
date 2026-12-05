import type { Tone } from '../../components/ui';

export interface SupplyReminder {
  id: string;
  item_name: string;
  size?: string | null;
  quantity?: string | null;
  remaining_quantity?: string | null;
  status: string;
  due_at: string | null;
  assigned_to?: string;
  created_by?: string;
  packed_at?: string | null;
  received_at?: string | null;
  reminder_sent?: boolean;
  commerce_url?: string | null;
}

export interface SupplyDraft {
  id: string;
  item_name: string;
  size?: string | null;
  quantity?: string | null;
  remaining_quantity?: string | null;
  status: string;
  due_at?: string | null;
  urgency?: string;
  missing_fields?: string[];
  created_at?: string;
}

export interface RecommendedOption {
  type: string;
  title: string;
  badge: string;
  reason: string;
  product: {
    id: string;
    brand: string;
    productName: string;
    size?: string | null;
    price: number;
    unitPrice?: number | null;
    unitPriceUnit?: string;
    estimatedDelivery: string;
    merchant: string;
    url: string;
  };
}

export interface CommerceRecommendationResult {
  itemCategory?: string;
  size?: string | null;
  options?: RecommendedOption[];
  disclaimer?: string;
}

export type Role = 'CAREGIVER' | 'GUARDIAN' | string | undefined;

/** Item label with the size when there is one: 「尿布 · M 號」. */
export const itemTitle = (x: { item_name: string; size?: string | null }) =>
  x.size ? `${x.item_name} · ${x.size} 號` : x.item_name;

export function formatDue(due: string | null | undefined): string | null {
  if (!due) return null;
  const d = new Date(due);
  if (Number.isNaN(d.getTime())) return due;
  return new Intl.DateTimeFormat('zh-TW', {
    timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(d);
}

export const isOverdue = (due: string | null | undefined) => {
  if (!due) return false;
  const t = new Date(due).getTime();
  return Number.isFinite(t) && t < Date.now();
};

export interface StatusMeta { label: string; tone: Tone; icon: string; next: string }

/** Status chip text and who has to act next, from the viewer's point of view. */
export function statusMeta(status: string, role: Role): StatusMeta {
  const me = (r: string) => role === r;
  switch (status) {
    case 'PENDING':
      return { label: '待家長準備', tone: 'secondary', icon: 'schedule', next: me('GUARDIAN') ? '輪到你：備好後按「我已準備」' : '等家長準備中' };
    case 'PACKED':
      return { label: '家長已準備', tone: 'tertiary', icon: 'inventory_2', next: me('CAREGIVER') ? '輪到你：收到後按「確認收到」' : '等保母確認收到' };
    case 'RECEIVED':
      return { label: '保母已收到', tone: 'success', icon: 'check_circle', next: '交接完成' };
    case 'CANCELLED':
      return { label: '已取消', tone: 'neutral', icon: 'block', next: '這筆提醒已取消' };
    default:
      return { label: '狀態未知', tone: 'neutral', icon: 'help', next: '' };
  }
}

export const ITEM_SUGGESTIONS = ['尿布', '濕紙巾', '奶粉', '換洗衣物'];
