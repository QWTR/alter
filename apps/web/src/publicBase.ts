// The address other people can open: the internet link (quick link / own VPS / hosted link), never a local IP.
// When there is none yet, the owner's ALTTER opens one by itself (like pairing a phone does).
import { useEffect, useMemo, useRef } from 'react';
import { api, invalidate, useData, type Status } from './api';

const privateHost = (h: string) => /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h);

/** The base URL for links to send, or '' while the internet link is still opening. */
export function usePublicBase(active = true, auto = true): string {
  const { data: st } = useData<Status & { publicUrl?: string | null }>(active ? '/api/status' : null, 5000);
  const tried = useRef(false);
  const own = location.protocol === 'https:' && !privateHost(location.hostname) ? location.origin : '';
  const base = (st?.publicUrl || '').replace(/\/+$/, '') || own;
  useEffect(() => {
    if (!active || !auto || base || !st || st.you.kind !== 'computer' || tried.current) return;
    tried.current = true;
    api('/api/tunnel', { method: 'POST' }).catch(() => {}).finally(() => invalidate('/api/status'));
  }, [active, auto, base, st]);
  return useMemo(() => base, [base]);
}
