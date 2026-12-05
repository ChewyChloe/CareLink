import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../lib/api';
import type { SupplyDraft, SupplyReminder } from './types';

interface Loaded { childId: string; reminders: SupplyReminder[]; drafts: SupplyDraft[] }

/**
 * Reminders + drafts for one child. Every response is tagged with the child it was
 * requested for and dropped if a newer request (or another child) has started since,
 * so a slow answer for a previous child can never replace the current child's list.
 */
export function useHandoffData(childId: string | undefined) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<{ childId: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const active = useRef(childId);
  active.current = childId;

  const load = useCallback(async (quiet = false) => {
    if (!childId || active.current !== childId) return;
    const version = ++generation.current;
    setBusy(true);
    if (!quiet) { setLoaded(null); setError(null); }
    try {
      const q = `child_id=${childId}`;
      const [reminders, drafts] = await Promise.all([
        api<SupplyReminder[]>(`/api/supply-reminders?${q}`),
        api<SupplyDraft[]>(`/api/supply-reminders/drafts?${q}`),
      ]);
      if (version !== generation.current || active.current !== childId) return;
      setError(null);
      setLoaded({ childId, reminders: Array.isArray(reminders) ? reminders : [], drafts: Array.isArray(drafts) ? drafts : [] });
    } catch (e) {
      if (version !== generation.current || active.current !== childId) return;
      const status = e instanceof ApiError ? e.status : 0;
      const message = status === 401 ? '登入已過期，請重新登入' : `交接資料載入失敗：${(e as Error).message || '請稍後再試'}`;
      setLoaded(null);
      setError({ childId, message });
    } finally {
      if (version === generation.current) setBusy(false);
    }
  }, [childId]);

  useEffect(() => {
    load();
    return () => { generation.current++; };
  }, [load]);

  const current = loaded && loaded.childId === childId ? loaded : null;
  const currentError = error && error.childId === childId ? error.message : null;
  return {
    reminders: current?.reminders ?? [],
    drafts: current?.drafts ?? [],
    ready: Boolean(current),
    error: currentError,
    busy,
    reload: () => load(false),
    refresh: () => load(true),
  };
}
