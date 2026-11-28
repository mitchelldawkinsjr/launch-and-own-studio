import { useEffect, useMemo, useState } from 'react';
import { PublicOverlayPayloadSchema, type PublicOverlayPayload } from '@laos/contracts';
import { qrMatrix } from './overlay-qr';
import './OverlayPage.css';

function QrGraphic({ value }: { value: string }) {
  const matrix = useMemo(() => qrMatrix(value), [value]);
  if (!matrix) return null;
  const size = matrix.length + 8;
  const path = matrix.flatMap((row, y) => row.flatMap((on, x) =>
    on ? ['M' + (x + 4) + ' ' + (y + 4) + 'h1v1h-1z'] : []
  )).join('');
  return <svg className="capture-qr-code" role="img" aria-label="Scan to open Launch & Own"
    viewBox={'0 0 ' + size + ' ' + size} shapeRendering="crispEdges">
    <rect width={size} height={size} fill="white"/>
    <path fill="black" d={path}/>
  </svg>;
}

export function OverlayPage() {
  const [payload, setPayload] = useState<PublicOverlayPayload | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('obs-capture');
    let stopped = false, pollTimer = 0, expiryTimer = 0, staleTimer = 0;
    let request: AbortController | null = null;
    function clear() {
      window.clearTimeout(expiryTimer);
      window.clearTimeout(staleTimer);
      if (!stopped) setPayload(null);
    }
    async function poll() {
      if (stopped) return;
      request = new AbortController();
      const timeout = window.setTimeout(() => request?.abort(), 1200);
      try {
        const res = await fetch('/api/overlay/public', { cache: 'no-store', signal: request.signal });
        if (!res.ok) throw new Error('Overlay unavailable');
        const p = PublicOverlayPayloadSchema.parse(await res.json());
        if (stopped) return;
        clear();
        if (p.visible && p.kind && (p.expiresAt === null || p.expiresAt > Date.now())) {
          setPayload(p);
          staleTimer = window.setTimeout(clear, 1800);
          if (p.expiresAt !== null) expiryTimer = window.setTimeout(clear, Math.max(0, p.expiresAt - Date.now()));
        }
      } catch { clear(); }
      finally {
        window.clearTimeout(timeout);
        if (!stopped) pollTimer = window.setTimeout(poll, 350);
      }
    }
    void poll();
    return () => {
      stopped = true; request?.abort(); window.clearTimeout(pollTimer);
      window.clearTimeout(expiryTimer); window.clearTimeout(staleTimer);
      root.classList.remove('obs-capture');
    };
  }, []);

  if (!payload?.visible || !payload.kind) return <div className="capture-layer" aria-hidden="true"/>;
  const kind = payload.kind;
  const title = payload.title || ({ lowerThird: 'Launch & Own Academy', cta: 'Launch your website', qr: 'Scan to get started', subscribe: 'Subscribe for more tutorials' }[kind]);
  const subtitle = payload.subtitle || ({ lowerThird: 'Build it. Launch it. Own it.', cta: 'Free DIY option available', qr: 'Open the Launch & Own website', subscribe: 'Build and launch your own website' }[kind]);
  const url = payload.url && qrMatrix(payload.url) ? payload.url : null;
  return <div className="capture-layer">
    <div className={'capture-card capture-' + kind} data-overlay={kind}>
      <div className="capture-copy">
        <div className="capture-brand"><span className="capture-mark" aria-hidden="true">L&amp;O</span> LAUNCH &amp; OWN</div>
        <div className="capture-title">{title}</div>
        <div className="capture-subtitle">{subtitle}</div>
        {url && (kind === 'cta' || kind === 'qr') && <div className="capture-url">{url}</div>}
      </div>
      {url && (kind === 'cta' || kind === 'qr') && <QrGraphic value={url}/>}
    </div>
  </div>;
}
