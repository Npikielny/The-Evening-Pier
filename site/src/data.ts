import { useEffect, useState } from 'react';

export type Loaded<T> = { state: 'loading' } | { state: 'missing' } | { state: 'ready'; value: T };

const cache = new Map<string, Promise<unknown>>();

export const dataUrl = (path: string) => `data/${path}`;

async function load(url: string) {
  const reply = await fetch(url);
  if (!reply.ok) throw new Error(`${url}: ${reply.status}`);
  return reply.json();
}

/** Load JSON once per visit. Pass null to wait. A failure is tried again next time. */
export function useJson<T>(url: string | null): Loaded<T> {
  const [result, setResult] = useState<{ url: string | null; loaded: Loaded<T> }>({ url: null, loaded: { state: 'loading' } });
  useEffect(() => {
    if (!url) return;
    let current = true;
    if (!cache.has(url)) cache.set(url, load(url));
    cache.get(url)!.then(
      (value) => current && setResult({ url, loaded: { state: 'ready', value: value as T } }),
      () => { cache.delete(url); if (current) setResult({ url, loaded: { state: 'missing' } }); },
    );
    return () => { current = false; };
  }, [url]);
  return result.url === url ? result.loaded : { state: 'loading' };
}

export const useData = <T,>(path: string | null) => useJson<T>(path && dataUrl(path));
