import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { SCENE_KEYS } from '@laos/contracts';
import { bootstrapAdmin, fetchSettings, getToken, saveSettings, setToken, testObs } from './api';

export function SettingsPage() {
  const [mappings, setMappings] = useState<Record<string, string>>({});
  const [scenes, setScenes] = useState<string[]>([]);
  const [inputs, setInputs] = useState<string[]>([]);
  const [mic, setMic] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [obsMeta, setObsMeta] = useState<string>('');
  const [diyUrl, setDiyUrl] = useState('');
  const [price, setPrice] = useState('');
  const [brandBusy, setBrandBusy] = useState(false);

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
    setDiyUrl(settings.brand.diyUrl);
    setPrice(String(settings.brand.offerPrice));
    setObsMeta(
      `mock=${settings.obsMock} connected=${settings.obsConnected} lan=${settings.lanMode}`,
    );
  }

  useEffect(() => {
    void load().catch((err) => setStatus(String(err)));
  }, []);

  async function saveBrand() {
    setBrandBusy(true);
    setStatus(null);
    try {
      await ensureAuth();
      await saveSettings({ brand: { diyUrl: diyUrl.trim(), offerPrice: Number(price) } });
      await load();
      setStatus('Brand saved. New CTA and QR graphics use these settings.');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Brand save failed');
    } finally { setBrandBusy(false); }
  }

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
            void saveSettings({ sceneMappings: mappings, micInputName: mic || undefined }).then(() =>
              setStatus('Settings saved'),
            );
          }}
        >
          Save mappings
        </button>
      </section>

      <section>
        <h2>Public brand &amp; CTA</h2>
        <p className="muted">These settings are used in recordings. Update the introductory offer manually; never enter passwords, private tokens or confidential URLs.</p>
        <form onSubmit={(e) => { e.preventDefault(); void saveBrand(); }}>
          <div className="mapping-grid">
            <label><span>Public DIY URL</span><input type="url" required maxLength={512} value={diyUrl} onChange={e => setDiyUrl(e.target.value)} disabled={brandBusy} /></label>
            <label><span>Offer (USD)</span><input type="number" required min={1} max={100000} step={1} value={price} onChange={e => setPrice(e.target.value)} disabled={brandBusy} /></label>
          </div>
          <button type="submit" disabled={brandBusy || !diyUrl || !price}>{brandBusy ? 'Saving…' : 'Save brand settings'}</button>
        </form>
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
    </div>
  );
}
