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

/** Item label with the size when there is one: 「尿布 M 號」. */
export const itemTitle = (x: { item_name: string; size?: string | null }) =>
  x.size ? `${x.item_name} ${x.size} 號` : x.item_name;

/** 「需要 1 包，現有約 5 片」, or null when neither is known. */
export const amountText = (x: { quantity?: string | null; remaining_quantity?: string | null }, remainingWord = '現有') =>
  [x.quantity && `需要 ${x.quantity}`, x.remaining_quantity && `${remainingWord} ${x.remaining_quantity}`].filter(Boolean).join('，') || null;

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

export const ITEM_SUGGESTIONS = ['尿布', '濕紙巾', '奶粉', '換洗衣物'];
