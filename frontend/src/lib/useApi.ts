import { useCallback, useEffect, useRef, useState } from "react";

/** Minimal data hook: loads on mount / when deps change, exposes reload. */
export function useApi<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fnRef.current());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { reload(); }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return { data, error, loading, reload, setData };
}

/** Reload consumers whenever any part of the app changes data. */
export const dataChanged = () => window.dispatchEvent(new Event("ss:data-changed"));
export function useDataChanged(cb: () => void) {
  useEffect(() => {
    window.addEventListener("ss:data-changed", cb);
    return () => window.removeEventListener("ss:data-changed", cb);
  }, [cb]);
}
