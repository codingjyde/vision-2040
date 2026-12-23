import { useCallback, useEffect, useRef, useState } from 'react';

// The server renders Dashboard and Tasks as full HTML pages (no JSON API).
// Rendering them in a same-origin iframe keeps their forms, CSRF handling,
// assignee checks and Draft/Approved distinctions exactly as the server
// produces them. The probe fetch (credentials included) gives us loading
// and error states an iframe cannot reliably report on its own.
export function ServerFrame({ src, title, reloadKey, fetchFn }: {
  src: string; title: string; reloadKey?: number; fetchFn?: typeof fetch;
}) {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const fetchRef = useRef(fetchFn);
  fetchRef.current = fetchFn;
  const doFetch = useCallback((...args: Parameters<typeof fetch>) => (fetchRef.current ?? globalThis.fetch.bind(globalThis))(...args), []);

  useEffect(() => {
    let cancelled = false;
    setState('loading');
    void doFetch(src, { credentials: 'include' }).then((response) => {
      if (!cancelled) setState(response.ok ? 'ready' : 'error');
    }).catch(() => { if (!cancelled) setState('error'); });
    return () => { cancelled = true; };
  }, [src, reloadKey, doFetch]);

  if (state === 'loading') return <p className="note" role="status">Loading {title}…</p>;
  if (state === 'error') {
    return (
      <div>
        <p role="alert">Could not load {title}. Please try again.</p>
        <p style={{ marginTop: '0.5rem' }}><a href={src}>Open {title} in full page</a></p>
      </div>
    );
  }
  return (
    <div>
      <iframe className="server-frame" key={reloadKey ?? 0} src={src} title={title} />
      <p style={{ marginTop: '0.5rem' }}><a href={src}>Open {title} in full page</a></p>
    </div>
  );
}
