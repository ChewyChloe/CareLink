/** Shapes returned by GET /api/children/overview. */
export interface ChildOverviewItem {
  id: string;
  nickname: string;
  ageText: string;
  role: string;
  scopes: string[];
  todayCareStatus: string;
  latestEventText?: string | null;
  todayRecordCount: number;
  pendingHandoffCount: number;
  avatarUrl?: string | null;
}

export interface SupplyTask {
  id: string;
  childId: string;
  childName: string;
  itemName: string;
  quantity?: string | null;
  dueAt?: string | null;
  status: string;
}

export interface PlannedPickup {
  id: string;
  childId: string;
  childName: string;
  occurredAt: string;
  pickupTime?: string | null;
  person?: string | null;
  note?: string | null;
}

export interface RemindersData {
  supplyTasks: SupplyTask[];
  plannedPickups: PlannedPickup[];
}

export interface OverviewResponse {
  children?: ChildOverviewItem[];
  reminders?: RemindersData;
}

/** Synthetic data for ?demo=true / ?preview=true. Not real children. */
export const DEMO_OVERVIEW: Required<OverviewResponse> = {
  children: [
    { id: 'demo_ty', nickname: '湯圓', ageText: '1歲3個月', role: 'CAREGIVER', scopes: ['CARE_WRITE', 'CARE_READ'], todayCareStatus: '今日照護中', latestEventText: '13:10 開始午睡', todayRecordCount: 4, pendingHandoffCount: 0, avatarUrl: null },
    { id: 'demo_xc', nickname: '張忱恩', ageText: '1歲3個月', role: 'CAREGIVER', scopes: ['CARE_WRITE', 'CARE_READ'], todayCareStatus: '今日照護中', latestEventText: '12:30 用餐 (副食)', todayRecordCount: 5, pendingHandoffCount: 1, avatarUrl: null },
  ],
  reminders: {
    supplyTasks: [{ id: 'task_1', childId: 'demo_ty', childName: '湯圓', itemName: '尿布 NB 號', quantity: '1包', status: 'PENDING' }],
    plannedPickups: [{ id: 'pickup_1', childId: 'demo_ty', childName: '湯圓', occurredAt: '2026-09-17T18:00:00.000Z', pickupTime: '18:00', person: '媽媽' }],
  },
};
