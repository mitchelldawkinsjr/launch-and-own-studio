import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Episode, StateSnapshot } from '@laos/contracts';
import { displayCursor, prompterEngine } from '@laos/prompter-engine';
import { bootstrapAdmin, getToken, sendCommand, setToken } from './api';
import './PrompterPage.css';

type Sample = { state: StateSnapshot; receivedAt: number };
type Loaded = { key: string; episode: Episode };
const FRESH_MS = 2500;

function authHeaders(): Record<string, string> {
  const token = getToken();
  return token ? { Authorization: 'Bearer ' + token } : {};
}

export function PrompterPage() {
  const [sample, setSample] = useState<Sample | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const [episodeError, setEpisodeError] = useState('');
  const [commandError, setCommandError] = useState('');
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState(false);
  const [activeWord, setActiveWord] = useState(0);
  const [atEnd, setAtEnd] = useState(false);
  const [minimal, setMinimal] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  const spans = useRef<Array<HTMLSpanElement | null>>([]);
  const positions = useRef<number[]>([]);
  const latest = useRef<Sample | null>(null);
  const inCommand = useRef(false);
  const lastPosition = useRef(0);
  const shownKey = useRef('');
  const state = sample?.state;
  const episodeId = state?.session.episodeId ?? '';
  const sectionId = state?.session.sectionId ?? '';
  const sectionKey = episodeId + '/' + sectionId;
  const episode = loaded?.key === episodeId ? loaded.episode : null;
  const section = episode?.sections.find(s => s.id === sectionId);
  const words = useMemo(() => prompterEngine.tokenize(section?.spokenText ?? ''), [section?.spokenText]);
  const manual = section?.mode === 'manual-demo' || state?.session.mode === 'manual-demo';

  // Single-flight state reads with timeout. Do not render stale samples indefinitely.
  useEffect(() => {
    let stopped = false;
    let timer = 0;
    let request: AbortController | null = null;
    async function poll() {
      if (stopped) return;
      request = new AbortController();
      const timeout = window.setTimeout(() => request?.abort(), 2000);
      try {
        const res = await fetch('/api/state', { headers: authHeaders(), signal: request.signal, cache: 'no-store' });
        if (!res.ok) throw new Error('State unavailable (' + res.status + ')');
        const value = await res.json() as StateSnapshot;
        if (!value.prompter || !value.session) throw new Error('Presenter state unavailable');
        if (stopped) return;
        const next = { state: value, receivedAt: performance.now() };
        latest.current = next;
        setSample(next);
        setFresh(true);
        setError('');
      } catch (e) {
        if (!stopped) {
          latest.current = null;
          setFresh(false);
          setError(e instanceof Error ? e.message : 'Connection lost');
        }
      } finally {
        window.clearTimeout(timeout);
        if (!stopped) timer = window.setTimeout(poll, 500);
      }
    }
    async function start() {
      try {
        // Prompter normally runs on the Mac; never attempt admin bootstrap from a LAN hostname.
        if (!getToken() && (location.hostname === '127.0.0.1' || location.hostname === 'localhost')) {
          const boot = await bootstrapAdmin();
          if (!stopped) setToken(boot.token);
        }
      } catch { /* Existing authenticated cookie can still satisfy the state request. */ }
      if (!stopped) void poll();
    }
    void start();
    return () => { stopped = true; window.clearTimeout(timer); request?.abort(); };
  }, []);

  // Load text independently, cancel old requests, and never display another episode's script.
  useEffect(() => {
    setLoaded(null);
    setEpisodeError('');
    if (!episodeId) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4000);
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/episodes/' + encodeURIComponent(episodeId), {
          headers: authHeaders(), signal: controller.signal, cache: 'no-store',
        });
        if (!res.ok) throw new Error('Episode unavailable (' + res.status + ')');
        const value = await res.json() as Episode;
        if (!cancelled) setLoaded({ key: episodeId, episode: value });
      } catch {
        if (!cancelled) setEpisodeError('Unable to load script. Reload this page or check the episode.');
      } finally { window.clearTimeout(timer); }
    })();
    return () => { cancelled = true; controller.abort(); window.clearTimeout(timer); };
  }, [episodeId]);

  // Measure text once per reflow; reading guide stays near top of narrow window.
  useLayoutEffect(() => {
    const viewport = scroll.current;
    if (!viewport) return;
    const measure = () => {
      const rect = viewport.getBoundingClientRect();
      const guide = viewport.clientHeight * 0.28;
      positions.current = spans.current.slice(0, words.length).map(el => {
        if (!el) return 0;
        return Math.max(0, el.getBoundingClientRect().top - rect.top + viewport.scrollTop
          + el.getBoundingClientRect().height / 2 - guide);
      });
    };
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(viewport);
    window.addEventListener('resize', measure);
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); };
  }, [sectionKey, words, state?.prompter.fontPx, state?.prompter.textWidth, minimal]);

  useEffect(() => {
    if (shownKey.current !== sectionKey) {
      shownKey.current = sectionKey;
      lastPosition.current = 0;
      setActiveWord(0);
      setAtEnd(false);
      if (scroll.current) scroll.current.scrollTop = 0;
    }
    if (!section || !words.length) return;
    let frame = 0;
    const tick = () => {
      const s = latest.current;
      const elapsed = s ? performance.now() - s.receivedAt : Infinity;
      const matches = s && s.state.session.episodeId === episodeId && s.state.session.sectionId === sectionId;
      if (matches && elapsed <= FRESH_MS) {
        const p = s.state.prompter;
        lastPosition.current = displayCursor({
          wordCount: words.length, anchorWord: p.anchorWord, anchorTimeMs: p.anchorTimeMs,
          serverTimeMs: s.state.serverTimeMs, clientElapsedMs: elapsed,
          wpm: p.wpm, playing: p.playing, manualDemo: manual,
        });
      } else if (elapsed > FRESH_MS) setFresh(false);
      const pos = lastPosition.current;
      const index = Math.min(words.length - 1, Math.floor(pos));
      setActiveWord(index);
      setAtEnd(pos >= words.length);
      const from = positions.current[index] ?? 0;
      const to = positions.current[index + 1] ?? from;
      if (scroll.current) scroll.current.scrollTop = from + (to - from) * (pos - Math.floor(pos));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [sectionKey, section, words, manual, episodeId, sectionId]);

  async function command(type: string, payload: Record<string, unknown> = {}) {
    const s = latest.current;
    if (inCommand.current || !s || performance.now() - s.receivedAt > FRESH_MS) return;
    inCommand.current = true;
    setBusy(true);
    setCommandError('');
    try {
      const result = await sendCommand(type, payload, { expectedRevision: s.state.revision });
      if (result.status !== 'applied') throw new Error(result.message || result.errorCode || result.status);
    } catch (e) {
      setCommandError((e instanceof Error ? e.message : 'Command failed') + ' — check state; not retried.');
    } finally {
      inCommand.current = false;
      setBusy(false);
    }
  }

  const enabled = fresh && !busy && !!section;
  useEffect(() => {
    function key(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (!enabled || e.repeat || e.altKey || e.ctrlKey || e.metaKey ||
          target?.closest('input,textarea,select,button,a,[contenteditable]')) return;
      const p = latest.current?.state.prompter;
      if (!p) return;
      const actions: Record<string, () => void> = {
        Space: () => { if (p.playing || (!manual && !atEnd)) void command(p.playing ? 'prompter.pause' : 'prompter.play'); },
        ArrowRight: () => void command('section.next'),
        ArrowLeft: () => void command('section.previous'),
        ArrowUp: () => void command('prompter.setSpeed', { wpm: Math.min(240, p.wpm + 10) }),
        ArrowDown: () => void command('prompter.setSpeed', { wpm: Math.max(60, p.wpm - 10) }),
      };
      const action = actions[e.code];
      if (action) { e.preventDefault(); action(); }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [enabled, manual, atEnd]);

  const p = state?.prompter;
  return (
    <div className={'prompter presenter-display' + (minimal ? ' compact' : '')}
      style={{ ['--prompter-font' as string]: (p?.fontPx ?? 48) + 'px' }}>
      <header className="presenter-header">
        <div><strong>{section?.title ?? 'Prompter'}</strong>
          <span className="presenter-status">{!fresh ? 'Disconnected' : manual ? 'Manual demo' : atEnd ? 'End of section' : p?.playing ? 'Playing' : 'Paused'} · {p?.wpm ?? 140} WPM</span>
        </div>
        <div className="row">
          {!minimal && <Link to="/studio">Studio</Link>}
          <button type="button" onClick={() => setMinimal(v => !v)}>{minimal ? 'Controls' : 'Compact'}</button>
        </div>
      </header>
      {(error || episodeError || commandError) && <p className="presenter-error" role="alert">{error || episodeError || commandError}</p>}
      {section?.notes && !minimal && <aside className="presenter-note">Presenter only: {section.notes}</aside>}
      {section?.cues.length ? <aside className="presenter-note">Cue: {section.cues.map(c => c.type === 'scene.set' ? 'Scene: ' + c.sceneKey : c.type).join(' · ')}</aside> : null}
      <div className="presenter-reading" ref={scroll} aria-label="Spoken script">
        <div className="prompter-column" style={{ width: (p?.textWidth ?? 55) + '%' }}>
          {section ? <p className="prompter-text">
            {words.map((word, i) => <span key={sectionKey + ':' + i}
              ref={el => { spans.current[i] = el; }}
              className={i === activeWord ? 'guide' : i < activeWord ? 'passed' : ''}>{word}{' '}</span>)}
          </p> : <p className="muted">Load an episode in Studio to begin.</p>}
        </div>
      </div>
      <footer className="presenter-controls">
        <div className="row">
          <button disabled={!enabled} onClick={() => void command('section.previous')}>Previous</button>
          <button disabled={!enabled || (!p?.playing && (manual || atEnd))} onClick={() => void command(p?.playing ? 'prompter.pause' : 'prompter.play')}>{p?.playing ? 'Pause' : 'Play'}</button>
          <button disabled={!enabled} onClick={() => void command('section.restart')}>Restart</button>
          <button disabled={!enabled} onClick={() => void command('section.next')}>Next</button>
        </div>
        {!minimal && <div className="presenter-settings">
          <label>Section <select disabled={!enabled} value={sectionId} onChange={e => void command('section.select', { sectionId: e.target.value })}>
            {episode?.sections.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select></label>
          <label>Speed <select disabled={!enabled} value={p?.wpm ?? 140} onChange={e => void command('prompter.setSpeed', { wpm: Number(e.target.value) })}>
            {Array.from(new Set([p?.wpm ?? 140, ...Array.from({length: 19}, (_, i) => 60 + i * 10)])).sort((a,b) => a-b).map(n => <option key={n}>{n}</option>)}
          </select></label>
          <label>Font <select disabled={!enabled} value={p?.fontPx ?? 48} onChange={e => void command('prompter.setFont', { fontPx: Number(e.target.value) })}>
            {Array.from(new Set([p?.fontPx ?? 48, ...Array.from({length: 15}, (_, i) => 24 + i * 4)])).sort((a,b) => a-b).map(n => <option key={n}>{n}</option>)}
          </select></label>
          <label>Width <select disabled={!enabled} value={p?.textWidth ?? 55} onChange={e => void command('prompter.setFont', { textWidth: Number(e.target.value) })}>
            {Array.from(new Set([p?.textWidth ?? 55, ...Array.from({length: 13}, (_, i) => 30 + i * 5)])).sort((a,b) => a-b).map(n => <option key={n}>{n}</option>)}
          </select></label>
        </div>}
      </footer>
    </div>
  );
}
