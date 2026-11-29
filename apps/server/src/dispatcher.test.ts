import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { MockObsAdapter } from '@laos/obs-adapter';
import { openDatabase } from './db.js';
import { StateStore } from './state-store.js';
import { CommandDispatcher } from './dispatcher.js';
import { saveEpisode } from './episodes.js';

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

  it('sets cue mode and peeks pending cues without consuming them', async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'laos-disp-'));
    const db = openDatabase(join(dataDir, 't.sqlite'));
    saveEpisode(db, {
      schemaVersion: 1,
      id: 'cue-ep',
      title: 'Cues',
      sections: [
        {
          id: 's1',
          title: 'One',
          mode: 'scripted',
          spokenText: 'Hello world',
          notes: '',
          cues: [
            { type: 'scene.set', sceneKey: 'camera' },
            { type: 'overlay.show', overlay: 'cta', durationMs: 5000 },
          ],
        },
      ],
    });
    const store = new StateStore();
    const obs = new MockObsAdapter();
    await obs.connect();
    store.applyObsSnapshot(obs.getSnapshot());
    const dispatcher = new CommandDispatcher(store, obs, db);

    await dispatcher.dispatch({
      deviceId: 'dev1',
      role: 'studio',
      raw: { commandId: randomUUID(), type: 'episode.load', payload: { episodeId: 'cue-ep' } },
    });

    const mode = await dispatcher.dispatch({
      deviceId: 'dev1',
      role: 'studio',
      raw: { commandId: randomUUID(), type: 'cue.setMode', payload: { mode: 'assisted' } },
    });
    expect(mode.status).toBe('applied');
    expect(store.get().session.cueMode).toBe('assisted');

    const peek1 = dispatcher.peekPendingCues();
    expect(peek1.cues).toHaveLength(2);
    const peek2 = dispatcher.peekPendingCues();
    expect(peek2.cues).toHaveLength(2);

    await dispatcher.dispatch({
      deviceId: 'dev1',
      role: 'studio',
      raw: { commandId: randomUUID(), type: 'cue.setMode', payload: { mode: 'manual' } },
    });
    expect(dispatcher.peekPendingCues().cues).toHaveLength(0);

    db.close();
  });

  it('keeps fractional progress across short ticks and materializes on pause', async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'laos-disp-'));
    const db = openDatabase(join(dataDir, 't.sqlite'));
    saveEpisode(db, {
      schemaVersion: 1,
      id: 'cursor-ep',
      title: 'Cursor',
      sections: [
        {
          id: 's1',
          title: 'One',
          mode: 'scripted',
          spokenText: 'one two three four five six seven eight',
          notes: '',
          cues: [],
        },
      ],
    });
    const store = new StateStore();
    const obs = new MockObsAdapter();
    await obs.connect();
    store.applyObsSnapshot(obs.getSnapshot());
    store.update((d) => {
      d.session.episodeId = 'cursor-ep';
      d.session.sectionId = 's1';
      d.session.mode = 'scripted';
      d.prompter.wpm = 120;
      d.prompter.playing = true;
      d.prompter.anchorWord = 0;
      d.prompter.anchorTimeMs = 1_000_000;
    });
    const dispatcher = new CommandDispatcher(store, obs, db);
    const rev0 = store.get().revision;

    // Periodic tick must not churn revision or reset the clock.
    dispatcher.materializeCursor(false, 1_000_250);
    expect(store.get().prompter.anchorWord).toBe(0);
    expect(store.get().prompter.anchorTimeMs).toBe(1_000_000);
    expect(store.get().revision).toBe(rev0);

    // Forced materialize (pause/speed) commits 1.5s → 3 words at 120 WPM.
    dispatcher.materializeCursor(true, 1_001_500);
    expect(store.get().prompter.anchorWord).toBe(3);
    expect(store.get().prompter.anchorTimeMs).toBe(1_001_500);
    expect(store.get().prompter.playing).toBe(true);

    db.close();
  });
});
