import type { CareRecord } from '../../lib/care-display';

export type { CareRecord };

export interface TimelineChild {
  id: string;
  displayAlias: string;
  role: string;
  scopes: string[];
}

export interface RevisionItem {
  id: string;
  revision_no: number;
  occurred_at: string;
  payload: Record<string, any>;
  action: string;
  reason?: string | null;
  confirmed_by: string;
  confirmed_at: string;
}

/** Shape of GET /api/children/:id/summary (and of confirmedSummary() for preview). */
export interface DailySummaryMetrics {
  date: string;
  total_records: number;
  feed_count: number;
  total_feed_amount_ml: number;
  sleep_segments: number;
  total_sleep_minutes: number;
  sleep_duration_text: string;
  diaper_count: number;
  bowel_movement_count: number;
  latest_temperature?: number | null;
}

export interface TimelineResponse {
  items?: any[];
  parent_read_status?: { viewed: boolean; viewed_at?: string | null };
}

export interface GuardianNote {
  id: string;
  child_id: string;
  author_user_id: string;
  instruction_type: string;
  content: string;
  created_at: string;
  revoked_at?: string | null;
}

export const isGuardianRole = (role?: string) => role === 'GUARDIAN' || role === 'PARENT';

export function toRecord(it: any): CareRecord {
  return {
    event_id: it.event_id,
    revision_no: it.revision_no,
    event_type: it.event_type,
    temporal_status: it.temporal_status,
    occurred_at: it.occurred_at,
    payload: it.payload || {},
    status: it.status,
    action: it.action,
    reason: it.reason,
    confirmed_by: it.confirmed_by,
    confirmed_at: it.confirmed_at,
    duration_text: it.duration_text,
    source_type: it.source_type,
    source_message_id: it.source_message_id,
    guardian_instruction_id: it.guardian_instruction_id,
    provenance_text: it.provenance_text,
    photos: Array.isArray(it.photos) ? it.photos : [],
  };
}
