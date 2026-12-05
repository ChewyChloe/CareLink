import type { CareRecord, TimelineChild } from './types';

/** Synthetic data for ?preview=true / ?demo=true. The page labels it as synthetic. */
export const previewChild: TimelineChild = { id: 'demo_ty', displayAlias: '湯圓', role: 'CAREGIVER', scopes: ['CARE_WRITE'] };

export const previewItemsFor = (date: string): CareRecord[] => [
  {
    event_id: 'ev_1', revision_no: 1, event_type: 'FEED', temporal_status: 'ACTUAL', status: 'RECORDED',
    occurred_at: `${date}T11:40:00+08:00`, payload: { amount_ml: 150, milk_type: 'FORMULA', note: '吞嚥順暢無溢奶' },
  },
  {
    event_id: 'ev_2', revision_no: 1, event_type: 'SLEEP_START', temporal_status: 'ACTUAL', status: 'RECORDED',
    occurred_at: `${date}T13:10:00+08:00`, payload: { note: '聽輕音樂入睡' },
  },
  {
    event_id: 'ev_3', revision_no: 1, event_type: 'SLEEP_END', temporal_status: 'ACTUAL', status: 'RECORDED',
    occurred_at: `${date}T14:35:00+08:00`, payload: {}, duration_text: '本次午睡 1小時25分',
  },
  {
    event_id: 'ev_4', revision_no: 1, event_type: 'TEMPERATURE', temporal_status: 'ACTUAL', status: 'RECORDED',
    occurred_at: `${date}T15:20:00+08:00`, payload: { value_celsius: 36.5, measurement_site: '耳溫' },
  },
];
