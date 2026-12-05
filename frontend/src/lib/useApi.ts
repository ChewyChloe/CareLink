import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api';

export interface ApiState<T> {
  data: T | undefined;
  error: ApiError | null;
  loading: boolean;
  reload: () => void;
  setData: (updater: T | ((prev: T | undefined) => T)) => void;
}

/** Loads a GET endpoint; pass null to wait (e.g. until a child is selected). */
export function useApi<T>(path: string | null): ApiState<T> {
  const [data, setDataState] = useState<T | undefined>(undefined);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(path));
  const [nonce, setNonce] = useState(0);
  const current = useRef(0);

  useEffect(() => {
    if (!path) { setLoading(false); return; }
    const id = ++current.current;
    setLoading(true);
    setError(null);
    api<T>(path)
      .then((d) => { if (id === current.current) setDataState(d); })
      .catch((e: unknown) => { if (id === current.current) setError(e instanceof ApiError ? e : new ApiError(String((e as Error)?.message || e), 0)); })
      .finally(() => { if (id === current.current) setLoading(false); });
  }, [path, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const setData = useCallback((u: T | ((prev: T | undefined) => T)) => {
    setDataState((prev) => (typeof u === 'function' ? (u as (p: T | undefined) => T)(prev) : u));
  }, []);
  return { data, error, loading, reload, setData };
}
