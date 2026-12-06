import { useSyncExternalStore } from 'react';
import { api, ApiError } from './api';

/**
 * Records saved without signal wait here (localStorage, so closing LINE does not lose them) and are
 * sent when the connection is back. Each carries its own id as client_ref, so the server saves it
 * once even if a send succeeded but the answer was lost.
 */
export interface PendingRecord {
  id: string;
  userId: string;
  childId: string;
  childName: string;
  /** 喝奶, 體溫… for the list of what is waiting. */
  label: string;
  body: Record<string, unknown>;
  createdAt: string;
  /** Set when the server refused it (not a connection problem): shown, not retried by itself. */
  error?: string;
}

const KEY = 'carelink-outbox-v1';
const listeners = new Set<() => void>();
let snapshot: PendingRecord[] = load();
let flushing: Promise<{ sent: number; failed: number }> | null = null;

function load(): PendingRecord[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function save(next: PendingRecord[]) {
  snapshot = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* full: kept in memory */ }
  listeners.forEach((l) => l());
}

export const pendingRecords = () => snapshot;
export function subscribePending(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }
export const usePendingRecords = () => useSyncExternalStore(subscribePending, pendingRecords, pendingRecords);

export function newRecordId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const send = (r: Pick<PendingRecord, 'id' | 'childId' | 'body'>) =>
  api<{ event_id?: string } | undefined>(`/api/children/${r.childId}/events`, { method: 'POST', body: { ...r.body, client_ref: r.id }, retries: 1 });

/**
 * Saves a record now, or keeps it on the phone when there is no connection.
 * Resolves 'saved' or 'queued'; throws for anything the server refused.
 */
export async function saveRecord(r: Omit<PendingRecord, 'id' | 'createdAt'>): Promise<'saved' | 'queued'> {
  return (await saveRecordWithId(r)).how;
}

/** saveRecord, also giving the saved record's id (none when it was kept on the phone). */
export async function saveRecordWithId(r: Omit<PendingRecord, 'id' | 'createdAt'>): Promise<{ how: 'saved' | 'queued'; eventId?: string }> {
  const item: PendingRecord = { ...r, id: newRecordId(), createdAt: new Date().toISOString() };
  // Older records first: if some are waiting, this one waits behind them.
  if (snapshot.some((p) => p.userId === r.userId && !p.error)) { save([...snapshot, item]); void flushPending(r.userId); return { how: 'queued' }; }
  try {
    const res = await send(item);
    return { how: 'saved', eventId: res?.event_id };
  } catch (e) {
    if (e instanceof ApiError && e.offline) { save([...snapshot, item]); return { how: 'queued' }; }
    throw e;
  }
}

/** Sends what is waiting, oldest first; stops at the first connection problem. One run at a time. */
export function flushPending(userId: string | null | undefined): Promise<{ sent: number; failed: number }> {
  if (!userId) return Promise.resolve({ sent: 0, failed: 0 });
  if (flushing) return flushing;
  flushing = (async () => {
    let sent = 0, failed = 0;
    for (const r of snapshot.filter((p) => p.userId === userId && !p.error)) {
      try {
        await send(r);
        save(snapshot.filter((p) => p.id !== r.id));
        sent++;
      } catch (e) {
        if (!(e instanceof ApiError) || e.offline || e.status === 401 || e.status >= 500) break; // try later
        save(snapshot.map((p) => (p.id === r.id ? { ...p, error: e.message } : p)));
        failed++;
      }
    }
    return { sent, failed };
  })().finally(() => { flushing = null; });
  return flushing;
}

export function retryPending(id: string, userId: string) {
  save(snapshot.map((p) => (p.id === id ? { ...p, error: undefined } : p)));
  return flushPending(userId);
}

export function discardPending(id: string) { save(snapshot.filter((p) => p.id !== id)); }

/** For tests. */
export function resetOutbox() { flushing = null; save([]); }
