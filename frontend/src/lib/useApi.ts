import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api';

export interface ApiState<T> {
  data: T | undefined;
  /** Only set when there is nothing to show; with data from before, `stale` is set instead. */
  error: ApiError | null;
  loading: boolean;
  /** The data shown is from an earlier load: the latest one failed (usually no connection). */
  stale: boolean;
  reload: () => void;
  setData: (updater: T | ((prev: T | undefined) => T)) => void;
}

/*
 * The last answer of each GET is kept for this session (in memory and sessionStorage, which LINE
 * clears when the app is closed), so a page opened without signal still shows what it showed last.
 */
const memory = new Map<string, unknown>();
const STORE = 'carelink-api-cache:';
const MAX_STORED = 200_000;

function cached<T>(path: string): T | undefined {
  if (memory.has(path)) return memory.get(path) as T;
  try {
    const raw = sessionStorage.getItem(STORE + path);
    if (raw) { const v = JSON.parse(raw) as T; memory.set(path, v); return v; }
  } catch { /* storage unavailable */ }
  return undefined;
}

function remember(path: string, value: unknown) {
  memory.set(path, value);
  try {
    const raw = JSON.stringify(value);
    if (raw.length <= MAX_STORED) sessionStorage.setItem(STORE + path, raw);
  } catch { /* full or unavailable: memory is enough */ }
}

/** Forget everything loaded: on logout, so the next person sees nothing of it. */
export function clearApiCache() {
  memory.clear();
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i);
      if (k?.startsWith(STORE)) sessionStorage.removeItem(k);
    }
  } catch { /* storage unavailable */ }
}

/** Loads a GET endpoint; pass null to wait (e.g. until a child is selected). */
export function useApi<T>(path: string | null): ApiState<T> {
  const [data, setDataState] = useState<T | undefined>(() => (path ? cached<T>(path) : undefined));
  const [error, setError] = useState<ApiError | null>(null);
  const [stale, setStale] = useState(false);
  const [loading, setLoading] = useState<boolean>(Boolean(path) && data === undefined);
  const [nonce, setNonce] = useState(0);
  const current = useRef(0);
  const hasData = useRef(data !== undefined);
  const lastPath = useRef(path);

  useEffect(() => {
    if (!path) { setLoading(false); return; }
    const id = ++current.current;
    const before = cached<T>(path);
    const samePath = lastPath.current === path;
    lastPath.current = path;
    // Another path (another child, another day): never show the previous one's data under it.
    if (before !== undefined) { setDataState(before); hasData.current = true; }
    else if (!samePath || !hasData.current) { setDataState(undefined); hasData.current = false; setStale(false); }
    setLoading(!hasData.current);
    setError(null);
    api<T>(path)
      .then((d) => {
        if (id !== current.current) return;
        remember(path, d);
        setDataState(d); hasData.current = true; setStale(false);
      })
      .catch((e: unknown) => {
        if (id !== current.current) return;
        const err = e instanceof ApiError ? e : new ApiError(String((e as Error)?.message || e), 0);
        // Something to show already: keep it, marked as from before, unless the server said no.
        if (hasData.current && err.offline) setStale(true);
        else setError(err);
      })
      .finally(() => { if (id === current.current) setLoading(false); });
  }, [path, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  // Back online: load again whatever failed or is from before.
  useEffect(() => {
    if (!error?.offline && !stale) return;
    const on = () => reload();
    window.addEventListener('online', on);
    return () => window.removeEventListener('online', on);
  }, [error, stale, reload]);

  const setData = useCallback((u: T | ((prev: T | undefined) => T)) => {
    setDataState((prev) => {
      const next = typeof u === 'function' ? (u as (p: T | undefined) => T)(prev) : u;
      if (path) remember(path, next);
      return next;
    });
  }, [path]);
  return { data, error, loading, stale, reload, setData };
}
