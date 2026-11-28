import { describe, expect, it } from 'vitest';
import { MockObsAdapter } from './mock.js';

describe('MockObsAdapter', () => {
  it('does not start recording on connect', async () => {
    const obs = new MockObsAdapter();
    await obs.connect();
    expect(obs.getSnapshot().recordingActive).toBe(false);
    expect(obs.getSnapshot().connected).toBe(true);
  });

  it('switches scenes and records duration without pause time', async () => {
    const obs = new MockObsAdapter();
    await obs.connect();
    await obs.setCurrentProgramScene('Talking Head');
    expect(obs.getSnapshot().currentScene).toBe('Talking Head');

    await obs.startRecord();
    await new Promise((r) => setTimeout(r, 30));
    await obs.pauseRecord();
    const paused = await obs.getRecordingDurationMs();
    await new Promise((r) => setTimeout(r, 40));
    await obs.resumeRecord();
    const after = await obs.getRecordingDurationMs();
    expect(after).toBeGreaterThanOrEqual(paused);
    expect(after - paused).toBeLessThan(35);

    await obs.stopRecord();
    expect(obs.getSnapshot().recordingActive).toBe(false);
  });

  it('rejects unknown scene', async () => {
    const obs = new MockObsAdapter();
    await obs.connect();
    await expect(obs.setCurrentProgramScene('Nope')).rejects.toThrow(/Unknown scene/);
  });
});
