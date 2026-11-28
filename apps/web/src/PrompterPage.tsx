import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { prompterEngine } from '@laos/prompter-engine';
import { bootstrapAdmin, fetchState, getToken, sendCommand, setToken } from './api';
import { useStudioState } from './useStudioState';

export function PrompterPage() {
  const { state, refresh } = useStudioState(500);
  const [spoken, setSpoken] = useState('Bootstrap and load an episode to begin.');
  const words = useMemo(() => prompterEngine.tokenize(spoken), [spoken]);
  const anchor = state?.prompter.anchorWord ?? 0;

  useEffect(() => {
    void (async () => {
      if (!getToken()) {
        const boot = await bootstrapAdmin();
        setToken(boot.token);
      }
      const snap = await fetchState();
      // Episode text hydration lands via /api/episodes when Track C server routes exist
      if (snap.session.episodeId) {
        const res = await fetch(`/api/episodes/${snap.session.episodeId}`, {
          headers: { Authorization: `Bearer ${getToken()}` },
        });
        if (res.ok) {
          const ep = (await res.json()) as {
            sections: { id: string; spokenText: string }[];
          };
          const section =
            ep.sections.find((s) => s.id === snap.session.sectionId) ?? ep.sections[0];
          if (section) setSpoken(section.spokenText);
        }
      }
      await refresh();
    })();
  }, [state?.session.episodeId, state?.session.sectionId]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        void sendCommand(state?.prompter.playing ? 'prompter.pause' : 'prompter.play');
      }
      if (e.code === 'ArrowRight') void sendCommand('section.next');
      if (e.code === 'ArrowLeft') void sendCommand('section.previous');
      if (e.code === 'ArrowUp')
        void sendCommand('prompter.setSpeed', { wpm: Math.min(240, (state?.prompter.wpm ?? 140) + 10) });
      if (e.code === 'ArrowDown')
        void sendCommand('prompter.setSpeed', { wpm: Math.max(60, (state?.prompter.wpm ?? 140) - 10) });
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state]);

  const fontPx = state?.prompter.fontPx ?? 48;
  const width = state?.prompter.textWidth ?? 55;

  return (
    <div className="prompter" style={{ ['--prompter-font' as string]: `${fontPx}px` }}>
      <header className="studio-top">
        <h1>Prompter</h1>
        <nav>
          <Link to="/studio">Studio</Link>
          <Link to="/episodes">Episodes</Link>
        </nav>
      </header>
      <p className="muted">
        {state?.prompter.playing ? 'Playing' : 'Paused'} · {state?.prompter.wpm ?? 140} WPM · section{' '}
        {state?.session.sectionId ?? '—'}
      </p>
      <div className="prompter-column" style={{ width: `${width}%` }}>
        <p className="prompter-text">
          {words.map((w, i) => (
            <span key={`${i}-${w}`} className={i === anchor ? 'guide' : i < anchor ? 'passed' : ''}>
              {w}{' '}
            </span>
          ))}
        </p>
      </div>
      <div className="row">
        <button type="button" onClick={() => void sendCommand('prompter.play')}>
          Play
        </button>
        <button type="button" onClick={() => void sendCommand('prompter.pause')}>
          Pause
        </button>
        <button type="button" onClick={() => void sendCommand('section.previous')}>
          Prev
        </button>
        <button type="button" onClick={() => void sendCommand('section.next')}>
          Next
        </button>
      </div>
    </div>
  );
}
