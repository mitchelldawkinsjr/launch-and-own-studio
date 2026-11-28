import { useEffect, useState } from 'react';
import type { PublicOverlayPayload } from '@laos/contracts';

export function OverlayPage() {
  const [payload, setPayload] = useState<PublicOverlayPayload | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function tick() {
      try {
        const res = await fetch('/api/overlay/public');
        if (!res.ok) return;
        const data = (await res.json()) as PublicOverlayPayload;
        if (!cancelled) setPayload(data);
      } catch {
        // stay transparent when disconnected
      }
    }
    void tick();
    const id = setInterval(() => void tick(), 500);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  if (!payload?.visible) {
    return <div className="overlay-root transparent" />;
  }

  return (
    <div className="overlay-root">
      <div className={`graphic ${payload.kind ?? ''}`}>
        <strong>{payload.title}</strong>
        {payload.subtitle ? <p>{payload.subtitle}</p> : null}
        {payload.url ? <p className="url">{payload.url}</p> : null}
      </div>
    </div>
  );
}
