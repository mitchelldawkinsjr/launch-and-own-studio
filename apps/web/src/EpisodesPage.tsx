import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { EpisodeSchema, CueSchema, type Episode, type EpisodeSection, SCENE_KEYS } from '@laos/contracts';
import { bootstrapAdmin, getToken, setToken } from './api';
import './EpisodesPage.css';

type Item = { id: string; title: string; updatedAt: number };
const MAX_JSON_BODY = 1_048_576;
// Spec: 25 MiB compressed ZIP; server bodyLimit is 36 MiB for base64 JSON.
const MAX_ZIP = 25 * 1024 * 1024;

function newSection(): EpisodeSection {
  return { id: 'section-' + uid(), title: 'New section', mode: 'scripted', spokenText: '', notes: '', cues: [] };
}
function uid(): string {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  a[6] = (a[6] & 15) | 64;
  a[8] = (a[8] & 63) | 128;
  const h = Array.from(a, n => n.toString(16).padStart(2, '0')).join('');
  return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
}
function newEpisode(): Episode {
  return { schemaVersion: 1, id: 'episode-' + uid(), title: 'Untitled episode', youtube: { title: '', description: '' }, sections: [newSection()] };
}
function validate(raw: unknown): Episode {
  const result = EpisodeSchema.safeParse(raw);
  if (!result.success) throw new Error(result.error.issues.map(i => i.path.join('.') + ': ' + i.message).join('\n'));
  if (new Set(result.data.sections.map(s => s.id)).size !== result.data.sections.length) throw new Error('Section IDs must be unique.');
  return result.data;
}
async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = getToken();
  if (token) headers.set('Authorization', 'Bearer ' + token);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(path, { ...init, headers, signal: controller.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(res.status === 409 ? 'Recording active — stop recording before modifying episodes.' : res.status + ' ' + (await res.text()).slice(0, 500));
    return res;
  } finally { window.clearTimeout(timer); }
}
async function json<T>(path: string, init?: RequestInit): Promise<T> {
  return (await request(path, init)).json() as Promise<T>;
}
function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}

export function EpisodesPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [draft, setDraft] = useState<Episode | null>(null);
  const [selected, setSelected] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState<boolean | null>(null);
  const [message, setMessage] = useState('');
  const [failure, setFailure] = useState('');
  const [raw, setRaw] = useState('');
  const [cueRaw, setCueRaw] = useState('');
  const [cueMode, setCueMode] = useState('scene.set');
  const [scene, setScene] = useState<(typeof SCENE_KEYS)[number]>('camera');
  const [overlay, setOverlay] = useState<'lowerThird'|'cta'|'qr'|'subscribe'>('cta');
  const [chapter, setChapter] = useState('');
  const lock = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const section = draft?.sections[selected];
  const mutable = recording === false && !busy;
  const canDiscard = () => !dirty || window.confirm('Discard unsaved episode changes?');
  function show(ep: Episode, changed = false) {
    setDraft(ep); setSelected(0); setDirty(changed); setRaw(''); setCueRaw('');
  }
  function change(patch: Partial<Episode>) {
    setDraft(prev => prev ? { ...prev, ...patch } : prev); setDirty(true);
  }
  function changeSection(patch: Partial<EpisodeSection>) {
    setDraft(prev => prev ? { ...prev, sections: prev.sections.map((s, i) => i === selected ? { ...s, ...patch } : s) } : prev);
    setDirty(true);
  }
  async function refresh() {
    const next = await json<Item[]>('/api/episodes');
    setItems(next);
  }
  async function checkRecording() {
    const state = await json<{ obs: { recordingActive: boolean } }>('/api/state');
    setRecording(state.obs.recordingActive);
    return state.obs.recordingActive;
  }
  async function run(fn: () => Promise<void>, write = false) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setFailure(''); setMessage('');
    try {
      if (write && await checkRecording()) throw new Error('Stop recording before changing episodes.');
      await fn();
    } catch (e) { setFailure(e instanceof Error ? e.message : 'Operation failed'); }
    finally { lock.current = false; setBusy(false); }
  }
  useEffect(() => {
    void run(async () => {
      if (!getToken() && (location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
        setToken((await bootstrapAdmin()).token);
      }
      await Promise.all([refresh(), checkRecording()]);
    });
    let stopped = false;
    let timer = 0;
    async function poll() {
      if (stopped) return;
      if (!lock.current) {
        try { await checkRecording(); } catch { if (!stopped) setRecording(null); }
      }
      if (!stopped) timer = window.setTimeout(poll, 1500);
    }
    timer = window.setTimeout(poll, 1500);
    return () => { stopped = true; clearTimeout(timer); };
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  async function save(ep: Episode) {
    const checked = validate(ep);
    const body = JSON.stringify(checked);
    if (new TextEncoder().encode(body).length > MAX_JSON_BODY) throw new Error('Episode exceeds current server request limit.');
    const saved = await json<Episode>('/api/episodes', { method: 'POST', body });
    show(saved); setMessage('Saved ' + saved.title); await refresh();
  }
  async function download(id: string, format: 'json'|'zip') {
    const res = await request('/api/episodes/' + encodeURIComponent(id) + '/export?format=' + format);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = id + '.' + format;
    document.body.appendChild(a); a.click(); a.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage('Exported saved episode.');
  }
  async function load(id: string) {
    if (!canDiscard()) return;
    await run(async () => {
      const result = await json<{ status: string; message?: string; errorCode?: string }>('/api/commands', {
        method: 'POST', body: JSON.stringify({ commandId: uid(), type: 'episode.load', payload: { episodeId: id } })
      });
      if (result.status !== 'applied') throw new Error(result.message || result.errorCode || 'Load not applied');
      setMessage('Loaded in Studio and Prompter.');
    }, true);
  }
  async function importFile(file: File) {
    if (!canDiscard()) return;
    if (/\.zip$/i.test(file.name)) {
      if (!window.confirm('Import ZIP? An existing episode with the same ID may be replaced.')) return;
      await run(async () => {
        if (file.size > MAX_ZIP) throw new Error('ZIP exceeds 25 MiB compressed limit.');
        const ep = await json<Episode>('/api/episodes/import', { method: 'POST',
          body: JSON.stringify({ zipBase64: base64(new Uint8Array(await file.arrayBuffer())) }) });
        show(ep); await refresh(); setMessage('Imported ZIP: ' + ep.title);
      }, true);
    } else if (/\.json$/i.test(file.name)) {
      await run(async () => {
        if (file.size > MAX_JSON_BODY) throw new Error('JSON file too large.');
        const ep = validate(JSON.parse(await file.text()));
        if (items.some(i => i.id === ep.id) && !window.confirm('Replace existing episode with this ID when saved?')) return;
        show(ep, true); setMessage('JSON validated. Review and save to import.');
      }, true);
    } else setFailure('Choose a .json or .zip file.');
  }
  function move(delta: number) {
    if (!draft || selected + delta < 0 || selected + delta >= draft.sections.length) return;
    const sections = [...draft.sections];
    [sections[selected], sections[selected + delta]] = [sections[selected + delta], sections[selected]];
    change({ sections }); setSelected(selected + delta);
  }
  function addCue() {
    if (!section) return;
    try {
      const candidate = cueMode === 'scene.set' ? { type: cueMode, sceneKey: scene }
        : cueMode === 'overlay.show' ? { type: cueMode, overlay, durationMs: 10000 }
        : cueMode === 'chapter.add' ? { type: cueMode, title: chapter.trim() }
        : { type: cueMode };
      const cue = CueSchema.parse(candidate);
      if (section.cues.length >= 50) throw new Error('Maximum 50 cues per section.');
      changeSection({ cues: [...section.cues, cue] }); setChapter(''); setFailure('');
    } catch (e) { setFailure(e instanceof Error ? e.message : 'Invalid cue'); }
  }

  return <main className="settings episode-editor">
    <header className="studio-top"><div><h1>Episode library</h1><p className="muted">Scripts, production cues and reusable episode packages.</p></div>
      <nav><Link to="/studio">Studio</Link><Link to="/prompter">Prompter</Link></nav></header>
    {recording !== false && <p className="notice" role="status">{recording ? 'Recording in progress. Editing and imports are locked.' : 'Checking recording status. Editing is locked until confirmed.'}</p>}
    {failure && <p className="error episode-message" role="alert">{failure}</p>}
    {message && <p className="notice" role="status">{message}</p>}
    <div className="episode-layout">
      <section className="episode-library">
        <h2>Saved episodes</h2>
        <div className="row">
          <button disabled={!mutable} onClick={() => { if (canDiscard()) show(newEpisode(), true); }}>New</button>
          <button disabled={!mutable} onClick={() => { if (canDiscard() && window.confirm('Import sample? Existing sample may be replaced.')) void run(async () => {
            show(await json<Episode>('/api/episodes/sample', {method:'POST'})); await refresh(); setMessage('Sample imported.');
          }, true); }}>Sample</button>
          <button disabled={!mutable} onClick={() => fileInput.current?.click()}>Import file</button>
          <input ref={fileInput} type="file" accept=".json,.zip,application/json,application/zip" hidden onChange={e => {
            const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f);
          }} />
        </div>
        {items.map(ep => <div className="episode-item" key={ep.id}>
          <strong>{ep.title}</strong><small>{ep.id}</small>
          <div className="row">
            <button disabled={busy} onClick={() => { if (canDiscard()) void run(async () => show(validate(await json('/api/episodes/' + encodeURIComponent(ep.id))))); }}>Open</button>
            <button disabled={!mutable} onClick={() => void load(ep.id)}>Load</button>
            <button disabled={busy} onClick={() => void run(() => download(ep.id, 'json'))}>JSON</button>
            <button disabled={busy} onClick={() => void run(() => download(ep.id, 'zip'))}>ZIP</button>
          </div>
        </div>)}
        {!items.length && <p className="muted">Create an episode or import the sample.</p>}
        <p className="muted">ZIP upload supports up to 25 MiB compressed. Export includes saved assets; duplicating a script does not copy assets.</p>
      </section>
      <section className="episode-workspace">
        {draft ? <>
          <div className="row"><h2>{dirty ? 'Unsaved episode' : 'Saved episode'}</h2>
            <button disabled={!mutable || !dirty} onClick={() => void run(() => save(draft), true)}>Save</button>
            <button disabled={!mutable} onClick={() => show({ ...draft, id: 'episode-' + uid(), title: (draft.title + ' (copy)').slice(0,200) }, true)}>Duplicate script</button>
          </div>
          <fieldset disabled={!mutable}>
            <label>Episode title<input value={draft.title} maxLength={200} onChange={e => change({ title: e.target.value })}/></label>
            <label>YouTube title<input value={draft.youtube?.title ?? ''} maxLength={200} onChange={e => change({ youtube: { ...draft.youtube, title:e.target.value } })}/></label>
            <label>YouTube description<textarea rows={3} maxLength={5000} value={draft.youtube?.description ?? ''} onChange={e => change({ youtube:{ ...draft.youtube, description:e.target.value } })}/></label>
            <h2>Sections</h2>
            <div className="episode-sections">
              {draft.sections.map((s,i) => <button className={selected===i?'active':''} key={s.id + i} type="button" onClick={() => {setSelected(i);setCueRaw('');}}>{i+1}. {s.title || 'Untitled'}</button>)}
            </div>
            <div className="row">
              <button disabled={draft.sections.length>=200} onClick={() => {change({sections:[...draft.sections,newSection()]});setSelected(draft.sections.length);}}>Add section</button>
              <button disabled={selected===0} onClick={() => move(-1)}>Move up</button>
              <button disabled={selected===draft.sections.length-1} onClick={() => move(1)}>Move down</button>
              <button disabled={draft.sections.length===1} onClick={() => {if(window.confirm('Remove this section?')){change({sections:draft.sections.filter((_,i)=>i!==selected)});setSelected(Math.max(0,selected-1));}}}>Remove</button>
            </div>
            {section && <>
              <label>Section title<input maxLength={200} value={section.title} onChange={e=>changeSection({title:e.target.value})}/></label>
              <label>Mode<select value={section.mode} onChange={e=>changeSection({mode:e.target.value==='manual-demo'?'manual-demo':'scripted'})}><option value="scripted">Scripted</option><option value="manual-demo">Manual demonstration (pause)</option></select></label>
              <label>Spoken script<textarea rows={9} maxLength={50000} value={section.spokenText} onChange={e=>changeSection({spokenText:e.target.value})}/></label>
              <label>Presenter-only notes<textarea rows={3} maxLength={10000} value={section.notes} onChange={e=>changeSection({notes:e.target.value})}/></label>
              <h2>Ordered production cues</h2>
              {section.cues.map((c,i)=><div className="episode-cue" key={i}><code>{JSON.stringify(c)}</code><div className="row">
                <button disabled={!i} aria-label="Move cue up" onClick={()=>{const a=[...section.cues];[a[i-1],a[i]]=[a[i],a[i-1]];changeSection({cues:a});}}>↑</button>
                <button disabled={i===section.cues.length-1} aria-label="Move cue down" onClick={()=>{const a=[...section.cues];[a[i+1],a[i]]=[a[i],a[i+1]];changeSection({cues:a});}}>↓</button>
                <button onClick={()=>changeSection({cues:section.cues.filter((_,j)=>i!==j)})}>Remove</button></div></div>)}
              <div className="row">
                <select aria-label="Cue type" value={cueMode} onChange={e=>setCueMode(e.target.value)}>
                  {['scene.set','prompter.pause','prompter.play','overlay.show','overlay.hide','chapter.add'].map(t=><option key={t}>{t}</option>)}
                </select>
                {cueMode==='scene.set'&&<select aria-label="Scene" value={scene} onChange={e=>setScene(e.target.value as typeof scene)}>{SCENE_KEYS.map(t=><option key={t}>{t}</option>)}</select>}
                {cueMode==='overlay.show'&&<select aria-label="Graphic" value={overlay} onChange={e=>setOverlay(e.target.value as typeof overlay)}>{['lowerThird','cta','qr','subscribe'].map(t=><option key={t}>{t}</option>)}</select>}
                {cueMode==='chapter.add'&&<input aria-label="Chapter title" maxLength={200} value={chapter} onChange={e=>setChapter(e.target.value)}/>}
                <button onClick={addCue}>Add cue</button>
              </div>
              <details><summary>Advanced cue JSON</summary><textarea rows={5} value={cueRaw} onChange={e=>setCueRaw(e.target.value)} aria-label="Cue JSON"/>
                <button onClick={()=>setCueRaw(JSON.stringify(section.cues,null,2))}>Copy cues to editor</button>
                <button onClick={()=>{try{const a=JSON.parse(cueRaw);if(!Array.isArray(a)||a.length>50)throw new Error('Expected array of up to 50 cues');changeSection({cues:a.map(c=>CueSchema.parse(c))});setFailure('');}catch(e){setFailure(String(e));}}}>Apply cue JSON</button></details>
            </>}
          </fieldset>
        </> : <p>Select a saved episode or create one to edit.</p>}
        <details><summary>Import or edit complete JSON</summary>
          <textarea rows={9} value={raw} onChange={e=>setRaw(e.target.value)} aria-label="Episode JSON" disabled={!mutable}/>
          <div className="row"><button disabled={!draft||!mutable} onClick={()=>setRaw(JSON.stringify(draft,null,2))}>Copy draft to JSON</button>
            <button disabled={!mutable} onClick={()=>{try{const ep=validate(JSON.parse(raw));if(canDiscard()&&(!items.some(i=>i.id===ep.id)||window.confirm('Replace existing episode when saved?')))show(ep,true);}catch(e){setFailure(String(e));}}}>Validate and edit</button></div>
        </details>
      </section>
    </div>
  </main>;
}
