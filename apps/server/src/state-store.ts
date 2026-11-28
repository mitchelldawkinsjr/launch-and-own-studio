import {
  createInitialSnapshot,
  type ObsAdapterSnapshot,
  type StateSnapshot,
} from '@laos/contracts';

type Listener = (snapshot: StateSnapshot) => void;

export class StateStore {
  private snapshot: StateSnapshot;
  private listeners = new Set<Listener>();

  constructor(initial?: Partial<StateSnapshot>) {
    this.snapshot = createInitialSnapshot(initial);
  }

  get(): StateSnapshot {
    return {
      ...this.snapshot,
      serverTimeMs: Date.now(),
      obs: { ...this.snapshot.obs, inputMute: { ...this.snapshot.obs.inputMute } },
      session: { ...this.snapshot.session },
      prompter: { ...this.snapshot.prompter },
      overlay: {
        ...this.snapshot.overlay,
        payload: this.snapshot.overlay.payload
          ? { ...this.snapshot.overlay.payload }
          : null,
      },
      lastCueResult: this.snapshot.lastCueResult
        ? { ...this.snapshot.lastCueResult }
        : null,
    };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Apply a mutator and bump revision. Returns new snapshot. */
  update(mutator: (draft: StateSnapshot) => void): StateSnapshot {
    const draft = this.get();
    mutator(draft);
    draft.revision += 1;
    draft.serverTimeMs = Date.now();
    this.snapshot = draft;
    for (const listener of this.listeners) {
      listener(this.get());
    }
    return this.get();
  }

  applyObsSnapshot(obs: ObsAdapterSnapshot): StateSnapshot {
    return this.update((draft) => {
      draft.obs = {
        connected: obs.connected,
        stale: obs.stale,
        currentScene: obs.currentScene,
        scenes: [...obs.scenes],
        inputMute: { ...obs.inputMute },
        recordingActive: obs.recordingActive,
        recordingPaused: obs.recordingPaused,
        recordingTimecode: obs.recordingTimecode,
        recordingDurationMs: obs.recordingDurationMs,
        streamingActive: obs.streamingActive,
      };
    });
  }

  /** Process restart policy: pause prompter, clear overlays. */
  resetTransient(): StateSnapshot {
    return this.update((draft) => {
      draft.prompter.playing = false;
      draft.overlay.visible = false;
      draft.overlay.kind = null;
      draft.overlay.payload = null;
      draft.overlay.expiresAt = null;
      draft.overlay.generation += 1;
    });
  }
}
