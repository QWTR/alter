// How this ALTTER is reachable from the internet, and the choice of how: a free quick link (changes on restart),
// your own VPS (permanent), or a permanent link hosted by ALTTER (paid). Used by chat sharing and workspace invites.
import { useState } from 'react';
import { BadgeCheck, ChevronRight, Globe, Loader2, Server, Zap } from 'lucide-react';
import { api, invalidate, useData } from '../api';
import { useT } from '../i18n';
import { navigate } from '../router';

export type WayMode = 'quick' | 'relay' | 'hosted';
interface Tunnel { running: boolean; url: string | null; error?: string; mode?: string }
interface Remote { mode: string; relayUrl: string; hasRelayKey: boolean; hasHosted: boolean }

export const kindKey = (mode?: string) => (mode === 'quick' ? 'session.kindQuick' : mode === 'hosted' ? 'session.kindHosted' : 'session.kindVps');

/** The link status line, and the three ways when there is no link yet (or the owner wants another kind). */
export function ShareWays({ active = true, onLeave, compact }: { active?: boolean; onLeave?: () => void; compact?: boolean }) {
  const t = useT();
  const { data: tunnel } = useData<Tunnel>(active ? '/api/tunnel' : null, 4000);
  const { data: remote } = useData<Remote>(active ? '/api/remote' : null, 10_000);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [change, setChange] = useState(false);

  const go = async (mode: WayMode) => {
    // a permanent kind that is not set up yet: its settings (address & key, or buying the hosted link)
    if ((mode === 'relay' && !(remote?.relayUrl && remote.hasRelayKey)) || (mode === 'hosted' && !remote?.hasHosted)) {
      if (mode !== remote?.mode) await api('/api/remote', { method: 'PUT', body: { mode } }).catch(() => {});
      onLeave?.();
      return navigate('/settings?tab=internet');
    }
    setBusy(true);
    setErr('');
    try {
      if (mode !== tunnel?.mode || mode !== remote?.mode) {
        await api('/api/tunnel', { method: 'DELETE' }).catch(() => {});
        await api('/api/remote', { method: 'PUT', body: { mode } });
        invalidate('/api/remote');
      }
      const r = await api<{ url: string | null; error?: string }>('/api/tunnel', { method: 'POST' });
      if (!r.url) setErr(r.error ?? 'error');
      setChange(false);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      invalidate('/api/tunnel');
      invalidate('/api/status');
      setBusy(false);
    }
  };

  const up = !!tunnel?.url;
  return (
    <div className="share-ways">
      {up && !change ? (
        <div className="row small" style={{ gap: 8 }}>
          <Globe size={14} />
          <span className="grow muted">{t(kindKey(tunnel!.mode))}</span>
          <button type="button" className="btn ghost sm" onClick={() => setChange(true)}>{t('session.change')}</button>
        </div>
      ) : (
        <>
          <div className="small muted">{busy || (tunnel?.running && !up) ? <span className="row" style={{ gap: 6 }}><Loader2 className="spin" size={14} />{t('net.connecting')}</span> : t('session.pick')}</div>
          {([['quick', Zap], ['relay', Server], ['hosted', BadgeCheck]] as const).map(([m, Icon]) => (
            <button type="button" key={m} className={`share-way${up && tunnel?.mode === m ? ' on' : ''}`} disabled={busy} onClick={() => go(m)}>
              <Icon size={16} />
              <span className="grow"><b>{t(`session.way.${m}`)}</b>{!compact && <span className="small muted">{t(`session.way.${m}Hint`)}</span>}</span>
              <ChevronRight size={14} />
            </button>
          ))}
          {err && (
            <div className="small muted">
              {t('session.tunnelFail')}{' '}
              <a href="#/settings?tab=internet" onClick={() => onLeave?.()}>{t('net.openSettings')}</a>
            </div>
          )}
        </>
      )}
    </div>
  );
}
