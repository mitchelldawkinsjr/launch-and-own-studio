import { Link, Route, Routes } from 'react-router-dom';
import { useState } from 'react';
import type { StateSnapshot } from '@laos/contracts';
import { bootstrapAdmin, fetchState, setToken } from './api';
import { StudioPage } from './StudioPage';
import { SettingsPage } from './SettingsPage';

function Home() {
  const [token, setTok] = useState<string | null>(null);
  const [state, setState] = useState<StateSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function bootstrap() {
    setError(null);
    try {
      const data = await bootstrapAdmin();
      setTok(data.token);
      setToken(data.token);
      const snap = await fetchState();
      setState(snap);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'failed');
    }
  }

  return (
    <main className="app">
      <h1>Launch &amp; Own Studio</h1>
      <p className="lede">Local-first control center. Open Studio on the Chromebook after bootstrap.</p>
      <div className="row">
        <button type="button" onClick={() => void bootstrap()}>
          Bootstrap local admin
        </button>
        <Link className="button-link" to="/studio">
          Open Studio
        </Link>
        <Link className="button-link" to="/settings">
          Settings
        </Link>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {token ? <p className="muted">Session ready.</p> : null}
      {state ? <pre>{JSON.stringify(state, null, 2)}</pre> : <p className="muted">No state yet.</p>}
    </main>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/studio" element={<StudioPage />} />
      <Route path="/settings" element={<SettingsPage />} />
    </Routes>
  );
}
