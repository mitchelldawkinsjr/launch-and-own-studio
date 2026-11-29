import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { SCENE_KEYS } from '@laos/contracts';
import { bootstrapAdmin, fetchSettings, getToken, saveSettings, setToken, testObs } from './api';

export function SettingsPage() {
  const [mappings, setMappings] = useState<Record<string, string>>({});
  const [scenes, setScenes] = useState<string[]>([]);
  const [inputs, setInputs] = useState<string[]>([]);
  const [mic, setMic] = useState('');
  const [diyUrl, setDiyUrl] = useState('https://onboard.360web.cloud');
  const [offerPrice, setOfferPrice] = useState(299);
  const [status, setStatus] = useState<string | null>(null);
  const [obsMeta, setObsMeta] = useState<string>('');

  async function ensureAuth() {
    if (getToken()) return;
    const boot = await bootstrapAdmin();
    setToken(boot.token);
  }

  async function load() {
    await ensureAuth();
    const settings = await fetchSettings();
    setMappings(settings.sceneMappings);
    setScenes(settings.obsScenes);
    setInputs(settings.obsInputs);
    setMic(settings.micInputName ?? '');
    setDiyUrl(settings.diyUrl ?? 'https://onboard.360web.cloud');
    setOfferPrice(settings.offerPrice ?? 299);
    setObsMeta(
      `mock=${settings.obsMock} connected=${settings.obsConnected} lan=${settings.lanMode}`,
    );
  }

  useEffect(() => {
    void load().catch((err) => setStatus(String(err)));
  }, []);

  return (
    <div className="settings">
      <header className="studio-top">
        <h1>Settings</h1>
        <nav>
          <Link to="/studio">Studio</Link>
          <Link to="/">Home</Link>
        </nav>
      </header>
      <p className="muted">{obsMeta}</p>
      {status ? <p className="notice">{status}</p> : null}

      <section>
        <h2>OBS connection</h2>
        <button
          type="button"
          onClick={() => {
            void (async () => {
              await ensureAuth();
              const result = await testObs();
              setScenes(result.scenes);
              setInputs(result.inputs);
              setStatus(
                result.connected
                  ? `Connected · scene ${result.currentScene ?? 'none'} · ${result.scenes.length} scenes`
                  : 'Not connected (mock may still report simulated state)',
              );
            })();
          }}
        >
          Test OBS
        </button>
      </section>

      <section>
        <h2>Scene mapping</h2>
        <div className="mapping-grid">
          {SCENE_KEYS.map((key) => (
            <label key={key}>
              <span>{key}</span>
              <select
                value={mappings[key] ?? ''}
                onChange={(e) => setMappings((m) => ({ ...m, [key]: e.target.value }))}
              >
                <option value="">—</option>
                {scenes.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
                {mappings[key] && !scenes.includes(mappings[key]!) ? (
                  <option value={mappings[key]}>{mappings[key]} (missing)</option>
                ) : null}
              </select>
            </label>
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            void saveSettings({ sceneMappings: mappings, micInputName: mic || undefined })
              .then(() => setStatus('Mappings saved'))
              .catch((err) => setStatus(String(err)));
          }}
        >
          Save mappings
        </button>
      </section>

      <section>
        <h2>Microphone input</h2>
        <select value={mic} onChange={(e) => setMic(e.target.value)}>
          <option value="">—</option>
          {inputs.map((i) => (
            <option key={i} value={i}>
              {i}
            </option>
          ))}
        </select>
      </section>

      <section>
        <h2>Brand (CTA / QR)</h2>
        <p className="muted">
          Overlay graphics read these values. Default DIY URL and $299 offer; change only intentionally.
        </p>
        <label>
          DIY URL
          <input
            type="url"
            value={diyUrl}
            maxLength={512}
            onChange={(e) => setDiyUrl(e.target.value)}
            placeholder="https://onboard.360web.cloud"
          />
        </label>
        <label>
          Offer price (USD, whole dollars)
          <input
            type="number"
            min={1}
            max={100000}
            step={1}
            value={offerPrice}
            onChange={(e) => setOfferPrice(Number(e.target.value))}
          />
        </label>
        <p className="muted">Common values: 299 (default) or 399. Never put passwords or private URLs here.</p>
        <button
          type="button"
          onClick={() => {
            void saveSettings({ brand: { diyUrl, offerPrice } })
              .then(() => setStatus('Brand settings saved'))
              .catch((err) => setStatus(String(err)));
          }}
        >
          Save brand
        </button>
      </section>
    </div>
  );
}
