import { useEffect, useState } from 'react';
import type { StateSnapshot } from '@laos/contracts';

export function App() {
  const [token, setToken] = useState<string | null>(null);
  const [state, setState] = useState<StateSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function bootstrap() {
    setError(null);
    const res = await fetch('/api/bootstrap');
    if (!res.ok) {
      setError(`bootstrap ${res.status}`);
      return;
    }
    const data = (await res.json()) as { token: string };
    setToken(data.token);
  }

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      const res = await fetch('/api/state', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        if (!cancelled) setError(`state ${res.status}`);
        return;
      }
      const snap = (await res.json()) as StateSnapshot;
      if (!cancelled) setState(snap);
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <main className="app">
      <h1>Launch &amp; Own Studio</h1>
      <p className="lede">React/Vite scaffold — authenticated mock state for Track A.</p>
      <button type="button" onClick={() => void bootstrap()}>
        Bootstrap local admin
      </button>
      {error ? <p className="error">{error}</p> : null}
      {state ? (
        <pre>{JSON.stringify(state, null, 2)}</pre>
      ) : (
        <p className="muted">No state yet.</p>
      )}
    </main>
  );
}
