import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { SCENE_KEYS, type DeviceRole } from '@laos/contracts';
import {
  createPairCode,
  ensureSession,
  fetchSettings,
  listDevices,
  revokeDevice,
  saveSettings,
  testObs,
} from './api';

type DeviceRow = {
  id: string;
  role: DeviceRole;
  label: string;
  createdAt: number;
  expiresAt: number | null;
  revokedAt: number | null;
};

export function SettingsPage() {
  const [mappings, setMappings] = useState<Record<string, string>>({});
  const [scenes, setScenes] = useState<string[]>([]);
  const [inputs, setInputs] = useState<string[]>([]);
  const [mic, setMic] = useState('');
  const [diyUrl, setDiyUrl] = useState('https://onboard.360web.cloud');
  const [offerPrice, setOfferPrice] = useState(299);
  const [status, setStatus] = useState<string | null>(null);
  const [obsMeta, setObsMeta] = useState<string>('');
  const [pairRole, setPairRole] = useState<Exclude<DeviceRole, 'admin'>>('studio');
  const [pairCode, setPairCode] = useState<string | null>(null);
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [dataDir, setDataDir] = useState('');
  const [dbPath, setDbPath] = useState('');

  async function loadDevices() {
    try {
      setDevices(await listDevices());
    } catch {
      setDevices([]);
    }
  }

  async function load() {
    await ensureSession();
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
    setDataDir(settings.dataDir ?? '');
    setDbPath(settings.dbPath ?? '');
    await loadDevices();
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
              await ensureSession();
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

      <section>
        <h2>Storage &amp; backup</h2>
        <p className="muted">
          Copy these paths when idle (no active recording). No cloud sync. Set <code>DATA_DIR</code> in{' '}
          <code>.env</code> before start to move storage.
        </p>
        <p className="backup-path">DATA_DIR: {dataDir || '—'}</p>
        <p className="backup-path">SQLite: {dbPath || '—'}</p>
      </section>

      <section>
        <h2>LAN pairing</h2>
        <p className="muted">
          Create a six-digit code on the Mac, then enter it on Chromebook Studio or Fire remote. Codes expire in
          five minutes. Admin bootstrap is loopback-only.
        </p>
        <div className="row">
          <select
            aria-label="Pair role"
            value={pairRole}
            onChange={(e) => setPairRole(e.target.value as Exclude<DeviceRole, 'admin'>)}
          >
            <option value="studio">studio</option>
            <option value="prompter">prompter</option>
            <option value="remote">remote</option>
            <option value="overlay">overlay</option>
          </select>
          <button
            type="button"
            onClick={() => {
              void createPairCode(pairRole, pairRole)
                .then((created) => {
                  setPairCode(created.code);
                  setStatus(`Pair code ${created.code} (role ${pairRole}) — enter on the device`);
                })
                .catch((err) => setStatus(String(err)));
            }}
          >
            Create code
          </button>
        </div>
        {pairCode ? <p className="notice">Active code: <strong>{pairCode}</strong></p> : null}
        <h3>Devices</h3>
        <ul className="device-list">
          {devices.map((d) => (
            <li key={d.id}>
              <span>
                {d.label} · {d.role}
                {d.revokedAt ? ' · revoked' : ''}
              </span>
              {!d.revokedAt ? (
                <button
                  type="button"
                  className="danger"
                  onClick={() => {
                    void revokeDevice(d.id)
                      .then(() => loadDevices())
                      .then(() => setStatus(`Revoked ${d.label}`))
                      .catch((err) => setStatus(String(err)));
                  }}
                >
                  Revoke
                </button>
              ) : null}
            </li>
          ))}
          {!devices.length ? <li className="muted">No devices listed.</li> : null}
        </ul>
      </section>
    </div>
  );
}
