import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { bootstrapAdmin, getToken, sendCommand, setToken } from './api';

interface EpisodeListItem {
  id: string;
  title: string;
  updatedAt: number;
}

export function EpisodesPage() {
  const [items, setItems] = useState<EpisodeListItem[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  async function authHeaders(): Promise<HeadersInit> {
    if (!getToken()) {
      const boot = await bootstrapAdmin();
      setToken(boot.token);
    }
    return { Authorization: `Bearer ${getToken()}`, 'Content-Type': 'application/json' };
  }

  async function reload() {
    const headers = await authHeaders();
    const res = await fetch('/api/episodes', { headers });
    if (!res.ok) throw new Error(`list ${res.status}`);
    setItems((await res.json()) as EpisodeListItem[]);
  }

  useEffect(() => {
    void reload().catch((e) => setMessage(String(e)));
  }, []);

  return (
    <div className="settings">
      <header className="studio-top">
        <h1>Episodes</h1>
        <nav>
          <Link to="/studio">Studio</Link>
          <Link to="/prompter">Prompter</Link>
        </nav>
      </header>
      {message ? <p className="notice">{message}</p> : null}
      <section>
        <h2>Library</h2>
        <ul>
          {items.map((ep) => (
            <li key={ep.id}>
              {ep.title}{' '}
              <button
                type="button"
                onClick={() =>
                  void sendCommand('episode.load', { episodeId: ep.id }).then(() =>
                    setMessage(`Loaded ${ep.id}`),
                  )
                }
              >
                Load
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => {
            void (async () => {
              const headers = await authHeaders();
              const res = await fetch('/api/episodes/sample', { method: 'POST', headers });
              setMessage(res.ok ? 'Sample imported' : `sample ${res.status}`);
              await reload();
            })();
          }}
        >
          Import sample
        </button>
      </section>
      <section>
        <h2>Import JSON</h2>
        <textarea
          rows={10}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          style={{ width: '100%', font: 'inherit' }}
        />
        <button
          type="button"
          onClick={() => {
            void (async () => {
              const headers = await authHeaders();
              const res = await fetch('/api/episodes', {
                method: 'POST',
                headers,
                body: draft,
              });
              setMessage(res.ok ? 'Saved' : await res.text());
              await reload();
            })();
          }}
        >
          Save JSON
        </button>
      </section>
    </div>
  );
}
