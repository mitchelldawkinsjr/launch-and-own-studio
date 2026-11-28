import { Link, Route, Routes } from 'react-router-dom';
import { useState } from 'react';
import type { StateSnapshot } from '@laos/contracts';
import { bootstrapAdmin, fetchState, setToken } from './api';
import { StudioPage } from './StudioPage';
import { SettingsPage } from './SettingsPage';
import { PrompterPage } from './PrompterPage';
import { EpisodesPage } from './EpisodesPage';
import { OverlayPage } from './OverlayPage';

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
      <p className="lede">Local-first control center for OBS, prompter, remote, and overlays.</p>
      <div className="row">
        <button type="button" onClick={() => void bootstrap()}>
          Bootstrap local admin
        </button>
        <Link className="button-link" to="/studio">
          Studio
        </Link>
        <Link className="button-link" to="/prompter">
          Prompter
        </Link>
        <Link className="button-link" to="/episodes">
          Episodes
        </Link>
        <Link className="button-link" to="/settings">
          Settings
        </Link>
        <a className="button-link" href="/remote/">
          Remote
        </a>
        <Link className="button-link" to="/overlay">
          Overlay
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
      <Route path="/prompter" element={<PrompterPage />} />
      <Route path="/episodes" element={<EpisodesPage />} />
      <Route path="/overlay" element={<OverlayPage />} />
    </Routes>
  );
}
