import { describe, expect, it, vi } from 'vitest';
import { LiveObsAdapter } from './live.js';

describe('LiveObsAdapter', () => {
  it('exposes disconnected snapshot before connect succeeds', () => {
    const live = new LiveObsAdapter({ host: '127.0.0.1', port: 59999, password: 'x' });
    const snap = live.getSnapshot();
    expect(snap.connected).toBe(false);
    expect(snap.recordingActive).toBe(false);
  });

  it('does not throw when connect fails to unreachable OBS', async () => {
    vi.useFakeTimers();
    const live = new LiveObsAdapter({
      host: '127.0.0.1',
      port: 59998,
      maxBackoffMs: 1000,
    });
    const connectPromise = live.connect();
    await vi.advanceTimersByTimeAsync(50);
    await connectPromise;
    expect(live.getSnapshot().connected).toBe(false);
    expect(live.getSnapshot().stale).toBe(true);
    await live.disconnect();
    vi.useRealTimers();
  });
});
