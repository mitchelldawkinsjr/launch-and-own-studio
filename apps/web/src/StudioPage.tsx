import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { SCENE_KEYS, type SceneKey } from '@laos/contracts';
import { ensureSession, fetchPendingCues, fetchSettings, sendCommand } from './api';
import { useStudioState } from './useStudioState';

const SCENE_BUTTON_LABELS: Record<SceneKey, string> = {
  starting: 'Starting Soon',
  camera: 'Talking Head',
  teaching: 'Teaching',
  demo: 'Live Demo',
  demoFull: 'Full Demo',
  slides: 'Slides',
  cta: 'CTA',
  outro: 'Outro',
};

function formatDuration(ms: number): string {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function StudioPage() {
  const { state, error, refresh } = useStudioState(1000);
  const [message, setMessage] = useState<string | null>(null);
  const [pendingStop, setPendingStop] = useState<string | null>(null);
  const [mappings, setMappings] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const commandBusy = useRef(false);
  const [graphicSeconds, setGraphicSeconds] = useState(10);
  const [graphicTitle, setGraphicTitle] = useState('');
  const [graphicSubtitle, setGraphicSubtitle] = useState('');
  const [pendingCues, setPendingCues] = useState<unknown[]>([]);
  const [pendingMeta, setPendingMeta] = useState('');
  const stale = Boolean(error || state?.obs.stale) || !state?.obs.connected;
  const controlsDisabled = stale || busy;
  const graphicsDisabled = Boolean(error) || !state || busy;

  async function reloadPending() {
    try {
      const pending = await fetchPendingCues();
      setPendingCues(pending.cues);
      if (pending.mode === 'manual') {
        setPendingMeta('Manual mode — cues are not suggested or applied.');
      } else if (pending.cues.length) {
        setPendingMeta(`${pending.cues.length} pending cue(s) for this section visit`);
      } else if (pending.alreadyApplied) {
        setPendingMeta('Cues already applied for this section visit');
      } else {
        setPendingMeta('No pending cues');
      }
    } catch {
      setPendingCues([]);
      setPendingMeta('');
    }
  }

  useEffect(() => {
    void (async () => {
      try {
        await ensureSession();
        const settings = await fetchSettings();
        setMappings(settings.sceneMappings);
        await refresh();
        await reloadPending();
      } catch (err) {
        setMessage(err instanceof Error ? err.message : 'init failed');
      }
    })();
  }, []);

  useEffect(() => {
    if (!state?.session.sectionId && !state?.session.cueMode) return;
    void reloadPending();
  }, [state?.session.sectionId, state?.session.cueMode, state?.revision]);

  const activeKey = useMemo(() => {
    if (!state?.obs.currentScene) return null;
    const entry = Object.entries(mappings).find(([, name]) => name === state.obs.currentScene);
    return (entry?.[0] as SceneKey | undefined) ?? null;
  }, [state, mappings]);

  async function run(
    type: string,
    payload: Record<string, unknown> = {},
    confirmationToken?: string,
  ) {
    if (commandBusy.current) return;
    commandBusy.current = true;
    setBusy(true);
    setMessage(null);
    try {
      await ensureSession();
      const result = await sendCommand(type, payload, {
        confirmationToken,
        expectedRevision: state?.revision,
      });
      if (result.confirmationToken) {
        setPendingStop(result.confirmationToken);
        setMessage('Confirm stop recording');
      } else {
        setPendingStop(null);
        setMessage(`${result.status}${result.message ? `: ${result.message}` : ''}`);
      }
      await refresh();
      await reloadPending();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'command failed');
    } finally {
      commandBusy.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="studio">
      <header className="studio-top">
        <div>
          <h1>Studio</h1>
          <p className="status-line">
            {state?.obs.connected ? 'OBS connected' : 'OBS disconnected'}
            {state?.obs.stale ? ' · stale' : ''}
            {state?.obs.recordingActive
              ? ` · REC ${state.obs.recordingPaused ? 'PAUSED ' : ''}${formatDuration(state.obs.recordingDurationMs)}`
              : ' · idle'}
          </p>
        </div>
        <nav>
          <Link to="/settings">Settings</Link>
          <Link to="/">Home</Link>
        </nav>
      </header>

      {error ? <p className="error">{error}</p> : null}
      {message ? <p className="notice">{message}</p> : null}

      <section>
        <h2>Scenes</h2>
        <div className="scene-grid">
          {SCENE_KEYS.map((key) => {
            const mapped = mappings[key];
            const available = Boolean(mapped && state?.obs.scenes.includes(mapped));
            return (
              <button
                key={key}
                type="button"
                className={activeKey === key ? 'active' : ''}
                disabled={controlsDisabled || !available}
                onClick={() => void run('scene.set', { sceneKey: key })}
              >
                {SCENE_BUTTON_LABELS[key]}
                {!available ? ' (unavailable)' : ''}
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <h2>Recording & audio</h2>
        <div className="row">
          <button type="button" disabled={controlsDisabled} onClick={() => void run('record.start')}>
            Start
          </button>
          <button type="button" disabled={controlsDisabled} onClick={() => void run('record.pause')}>
            Pause
          </button>
          <button type="button" disabled={controlsDisabled} onClick={() => void run('record.resume')}>
            Resume
          </button>
          <button
            type="button"
            className="danger"
            disabled={controlsDisabled}
            onClick={() => void run('record.stop', {}, pendingStop ?? undefined)}
          >
            {pendingStop ? 'Confirm Stop' : 'Stop'}
          </button>
          <button
            type="button"
            disabled={controlsDisabled}
            onClick={() => {
              const input = Object.keys(state?.obs.inputMute ?? {})[0];
              if (!input) {
                setMessage('No muteable input');
                return;
              }
              const muted = Boolean(state?.obs.inputMute[input]);
              void run('input.setMute', { inputName: input, muted: !muted });
            }}
          >
            Toggle mic mute
          </button>
          <button
            type="button"
            disabled={controlsDisabled}
            onClick={() => void run('chapter.add', { title: 'Chapter' })}
          >
            Chapter
          </button>
          <button type="button" disabled={controlsDisabled} onClick={() => void run('retake.add')}>
            Retake
          </button>
        </div>
      </section>

      <section>
        <h2>Production graphics</h2>
        <p role="status" className="muted">
          {state?.overlay.visible ? `On screen: ${state.overlay.kind}` : 'No active graphic'}
        </p>
        <div className="mapping-grid">
          <label>
            <span>Duration</span>
            <select
              value={graphicSeconds}
              onChange={(e) => setGraphicSeconds(Number(e.target.value))}
            >
              {[5, 10, 15, 30, 60, 120].map((n) => (
                <option key={n} value={n}>
                  {n} seconds
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Public title (optional)</span>
            <input
              maxLength={200}
              value={graphicTitle}
              onChange={(e) => setGraphicTitle(e.target.value)}
              placeholder="Use brand default"
            />
          </label>
          <label>
            <span>Public subtitle (optional)</span>
            <input
              maxLength={200}
              value={graphicSubtitle}
              onChange={(e) => setGraphicSubtitle(e.target.value)}
              placeholder="Use brand default"
            />
          </label>
        </div>
        <p className="muted">
          Title and subtitle appear in the recording. CTA uses the saved offer price by default.
        </p>
        <div className="scene-grid">
          {(
            [
              ['lowerThird', 'Lower third'],
              ['cta', 'CTA'],
              ['qr', 'QR code'],
              ['subscribe', 'Subscribe'],
            ] as const
          ).map(([kind, label]) => (
            <button
              key={kind}
              type="button"
              disabled={graphicsDisabled}
              aria-pressed={state?.overlay.visible === true && state.overlay.kind === kind}
              className={state?.overlay.visible && state.overlay.kind === kind ? 'active' : ''}
              onClick={() =>
                void run('overlay.show', {
                  overlay: kind,
                  durationMs: graphicSeconds * 1000,
                  ...(graphicTitle.trim() ? { title: graphicTitle.trim() } : {}),
                  ...(graphicSubtitle.trim() ? { subtitle: graphicSubtitle.trim() } : {}),
                })
              }
            >
              Show {label}
            </button>
          ))}
          <button
            type="button"
            disabled={graphicsDisabled}
            onClick={() => void run('overlay.hide')}
          >
            Hide overlay
          </button>
        </div>
        <p className="muted">OBS browser source: http://127.0.0.1:3000/overlay (1920 × 1080).</p>
      </section>

      <section>
        <h2>Episode & cues</h2>
        <p className="muted">
          Episode: {state?.session.episodeId ?? 'none'} · Section: {state?.session.sectionId ?? 'none'}
          {state?.lastCueResult
            ? ` · Last cue: ${state.lastCueResult.status}${state.lastCueResult.message ? ` (${state.lastCueResult.message})` : ''}`
            : ''}
        </p>
        <div className="mapping-grid">
          <label>
            <span>Cue mode</span>
            <select
              aria-label="Cue mode"
              value={state?.session.cueMode ?? 'assisted'}
              disabled={controlsDisabled}
              onChange={(e) => void run('cue.setMode', { mode: e.target.value })}
            >
              <option value="manual">Manual (no cues)</option>
              <option value="assisted">Assisted (preview + Apply)</option>
              <option value="automatic">Automatic (forward only)</option>
            </select>
          </label>
        </div>
        <p className="muted" role="status">
          {pendingMeta}
        </p>
        {pendingCues.length ? (
          <pre className="cue-preview" aria-label="Pending cues">
            {JSON.stringify(pendingCues, null, 2)}
          </pre>
        ) : null}
        <div className="row">
          <button type="button" disabled={controlsDisabled} onClick={() => void run('section.previous')}>
            Previous
          </button>
          <button type="button" disabled={controlsDisabled} onClick={() => void run('section.next')}>
            Next
          </button>
          <button
            type="button"
            disabled={
              controlsDisabled ||
              state?.session.cueMode === 'manual' ||
              state?.session.cueMode === 'automatic' ||
              !pendingCues.length
            }
            onClick={() => void run('cue.apply')}
          >
            Apply cue
          </button>
        </div>
        <p className="muted">
          Assisted never auto-fires. Automatic runs allowlisted cues only on explicit Next, never on reconnect.
        </p>
      </section>
    </div>
  );
}
