import { useCallback, useEffect, useState } from 'react';

// Small loader: shows cached data instantly, refreshes in the background.
export function useLoad<T>(key: string, load: () => Promise<T>) {
  const cacheKey = 'shero:' + key;
  const [data, setData] = useState<T | null>(() => {
    try { const c = localStorage.getItem(cacheKey); return c ? JSON.parse(c) as T : null; } catch { return null; }
  });
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    try {
      const d = await load(); setData(d); setError('');
      try { localStorage.setItem(cacheKey, JSON.stringify(d)); } catch { /* storage full or blocked */ }
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load. Pull to refresh.'); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey]);
  useEffect(() => { refresh(); }, [refresh]);
  return { data, error, refresh };
}
