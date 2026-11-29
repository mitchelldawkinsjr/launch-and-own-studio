import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveEpisode } from './episodes.js';
import { displayCursor } from '@laos/prompter-engine';
import { MockObsAdapter } from '@laos/obs-adapter';
import { openDatabase } from './db.js';
import { StateStore } from './state-store.js';
import { CommandDispatcher } from './dispatcher.js';

describe('CommandDispatcher OBS workflow', () => {
  let dataDir: string | undefined;

  afterEach(() => {
    if (dataDir) rmSync(dataDir, { recursive: true, force: true });
  });

  it('runs recording workflow with stop confirmation and dedupes command ids', async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'laos-disp-'));
    const db = openDatabase(join(dataDir, 't.sqlite'));
    const store = new StateStore();
    const obs = new MockObsAdapter();
    await obs.connect();
    store.applyObsSnapshot(obs.getSnapshot());
    const dispatcher = new CommandDispatcher(store, obs, db);
    const deviceId = 'dev1';

    const startId = randomUUID();
    const start = await dispatcher.dispatch({
      deviceId,
      role: 'studio',
      raw: { commandId: startId, type: 'record.start', payload: {} },
    });
    expect(start.status).toBe('applied');
    expect(store.get().obs.recordingActive).toBe(true);

    const dup = await dispatcher.dispatch({
      deviceId,
      role: 'studio',
      raw: { commandId: startId, type: 'record.start', payload: {} },
    });
    expect(dup.message).toBe('deduped');

    const stopId = randomUUID();
    const stop1 = await dispatcher.dispatch({
      deviceId,
      role: 'studio',
      raw: { commandId: stopId, type: 'record.stop', payload: {} },
    });
    expect(stop1.confirmationToken).toBeTruthy();
    expect(store.get().obs.recordingActive).toBe(true);

    const stop2 = await dispatcher.dispatch({
      deviceId,
      role: 'studio',
      raw: {
        commandId: randomUUID(),
        type: 'record.stop',
        payload: {},
        confirmationToken: stop1.confirmationToken,
      },
    });
    expect(stop2.status).toBe('applied');
    expect(store.get().obs.recordingActive).toBe(false);

    // External scene change observed without adopting recording
    await obs.setCurrentProgramScene('Slides');
    store.applyObsSnapshot(obs.getSnapshot());
    expect(store.get().obs.currentScene).toBe('Slides');
    expect(store.get().obs.recordingActive).toBe(false);

    db.close();
  });

  it('maintains fractional playback through timer ticks, pause, speed, resume and section end', async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'laos-cursor-'));
    const db = openDatabase(join(dataDir, 't.sqlite'));
    const store = new StateStore();
    const obs = new MockObsAdapter();
    await obs.connect();
    const dispatcher = new CommandDispatcher(store, obs, db);
    saveEpisode(db, {schemaVersion:1,id:'cursor',title:'Cursor',sections:[
      {id:'script',title:'Script',mode:'scripted',spokenText:'one two three four five six seven eight',notes:'',cues:[]},
      {id:'demo',title:'Demo',mode:'manual-demo',spokenText:'manual demo',notes:'',cues:[]},
    ]});
    let now = 100000;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    const cmd = (type:string,payload:Record<string,unknown>={}) => dispatcher.dispatch({deviceId:'dev',role:'studio',raw:{commandId:randomUUID(),type,payload}});
    try {
      await cmd('episode.load',{episodeId:'cursor'});
      await cmd('prompter.setSpeed',{wpm:120});
      await cmd('prompter.play');
      const revision = store.get().revision;
      for(let i=0;i<5;i++){ now+=250; dispatcher.materializeCursor(); }
      expect(store.get().revision).toBe(revision);
      const before = store.get().prompter;
      expect(displayCursor({...before,wordCount:8,serverTimeMs:now,clientElapsedMs:0,manualDemo:false})).toBe(2.5);
      await cmd('prompter.pause');
      expect(store.get().prompter.anchorWord).toBe(2.5);
      now += 5000;
      await cmd('prompter.play');
      now += 250;
      await cmd('prompter.setSpeed',{wpm:180});
      expect(store.get().prompter.anchorWord).toBe(3);
      now += 500;
      await cmd('prompter.play'); // idempotent; must not reset elapsed time
      await cmd('prompter.pause');
      expect(store.get().prompter.anchorWord).toBe(4.5);
      await cmd('prompter.play');
      now += 2000;
      dispatcher.materializeCursor();
      expect(store.get().prompter.anchorWord).toBe(8);
      expect(store.get().prompter.playing).toBe(false);
      expect((await cmd('prompter.play')).status).toBe('rejected');
      await cmd('section.next');
      expect(store.get().session.sectionId).toBe('demo');
      expect((await cmd('prompter.play')).status).toBe('rejected');
      expect(store.get().prompter.playing).toBe(false);
    } finally { clock.mockRestore(); await obs.disconnect(); db.close(); }
  });

  it('rejects unavailable mapped scene', async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'laos-disp-'));
    const db = openDatabase(join(dataDir, 't.sqlite'));
    db.raw
      .prepare(
        `INSERT INTO scene_mappings (key, obs_scene_name) VALUES ('camera', 'Does Not Exist')
         ON CONFLICT(key) DO UPDATE SET obs_scene_name = excluded.obs_scene_name`,
      )
      .run();
    const store = new StateStore();
    const obs = new MockObsAdapter();
    await obs.connect();
    store.applyObsSnapshot(obs.getSnapshot());
    const dispatcher = new CommandDispatcher(store, obs, db);
    const result = await dispatcher.dispatch({
      deviceId: 'dev1',
      role: 'studio',
      raw: { commandId: randomUUID(), type: 'scene.set', payload: { sceneKey: 'camera' } },
    });
    expect(result.status).toBe('rejected');
    expect(result.errorCode).toBe('scene_unavailable');
    db.close();
  });

  it('persists chapter markers only on owned recording and rejects otherwise', async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'laos-disp-'));
    const db = openDatabase(join(dataDir, 't.sqlite'));
    const store = new StateStore();
    const obs = new MockObsAdapter();
    await obs.connect();
    store.applyObsSnapshot(obs.getSnapshot());
    const dispatcher = new CommandDispatcher(store, obs, db);

    const denied = await dispatcher.dispatch({
      deviceId: 'dev1',
      role: 'studio',
      raw: { commandId: randomUUID(), type: 'chapter.add', payload: { title: 'Nope' } },
    });
    expect(denied.status).toBe('rejected');
    expect(denied.errorCode).toBe('no_owned_recording');

    await dispatcher.dispatch({
      deviceId: 'dev1',
      role: 'studio',
      raw: { commandId: randomUUID(), type: 'record.start', payload: {} },
    });
    const added = await dispatcher.dispatch({
      deviceId: 'dev1',
      role: 'studio',
      raw: { commandId: randomUUID(), type: 'chapter.add', payload: { title: 'Demo' } },
    });
    expect(added.status).toBe('applied');
    const count = (
      db.raw.prepare(`SELECT COUNT(*) AS c FROM markers WHERE type = 'chapter'`).get() as {
        c: number | bigint;
      }
    ).c;
    expect(Number(count)).toBe(1);
    db.close();
  });
});
