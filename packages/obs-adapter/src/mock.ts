import type { ObsAdapter, ObsAdapterEvent, ObsAdapterSnapshot } from '@laos/contracts';

const DEFAULT_SCENES = [
  'Starting Soon',
  'Talking Head',
  'Teaching',
  'Live Demo + Camera',
  'Full Demo',
  'Slides',
  'CTA',
  'Outro',
];

export interface MockObsOptions {
  scenes?: string[];
  inputs?: string[];
  failNext?: Partial<Record<'startRecord' | 'stopRecord' | 'setScene', boolean>>;
}

/**
 * In-memory OBS adapter for CI and demo mode.
 * Does not auto-start/stop recording on connect.
 */
export class MockObsAdapter implements ObsAdapter {
  private connected = false;
  private stale = false;
  private currentScene: string | null = null;
  private scenes: string[];
  private inputs: string[];
  private inputMute: Record<string, boolean> = {};
  private recordingActive = false;
  private recordingPaused = false;
  private recordingStartedAt: number | null = null;
  private pausedAccumulatedMs = 0;
  private pauseStartedAt: number | null = null;
  private streamingActive = false;
  private listeners = new Set<(event: ObsAdapterEvent) => void>();
  private failNext: MockObsOptions['failNext'];

  constructor(options: MockObsOptions = {}) {
    this.scenes = options.scenes ?? [...DEFAULT_SCENES];
    this.inputs = options.inputs ?? ['Mic/Aux'];
    this.failNext = options.failNext ?? {};
    for (const input of this.inputs) {
      this.inputMute[input] = false;
    }
  }

  async connect(): Promise<void> {
    this.connected = true;
    this.stale = false;
    if (!this.currentScene && this.scenes[0]) {
      this.currentScene = this.scenes[0];
    }
    this.emit({ type: 'snapshot', snapshot: this.getSnapshot() });
  }

  async disconnect(): Promise<void> {
    this.connected = false;
    this.emit({ type: 'disconnected', reason: 'client' });
  }

  getSnapshot(): ObsAdapterSnapshot {
    return {
      connected: this.connected,
      stale: this.stale,
      currentScene: this.currentScene,
      scenes: [...this.scenes],
      inputs: [...this.inputs],
      inputMute: { ...this.inputMute },
      recordingActive: this.recordingActive,
      recordingPaused: this.recordingPaused,
      recordingTimecode: this.formatTimecode(this.computeDurationMs()),
      recordingDurationMs: this.computeDurationMs(),
      streamingActive: this.streamingActive,
    };
  }

  async listScenes(): Promise<string[]> {
    this.assertConnected();
    return [...this.scenes];
  }

  async listInputs(): Promise<string[]> {
    this.assertConnected();
    return [...this.inputs];
  }

  async setCurrentProgramScene(sceneName: string): Promise<void> {
    this.assertConnected();
    if (this.failNext?.setScene) {
      this.failNext.setScene = false;
      throw new Error('mock setScene failure');
    }
    if (!this.scenes.includes(sceneName)) {
      throw new Error(`Unknown scene: ${sceneName}`);
    }
    this.currentScene = sceneName;
    this.emit({ type: 'snapshot', snapshot: this.getSnapshot() });
  }

  async startRecord(): Promise<void> {
    this.assertConnected();
    if (this.failNext?.startRecord) {
      this.failNext.startRecord = false;
      throw new Error('mock startRecord failure');
    }
    if (this.recordingActive) {
      return;
    }
    this.recordingActive = true;
    this.recordingPaused = false;
    this.recordingStartedAt = Date.now();
    this.pausedAccumulatedMs = 0;
    this.pauseStartedAt = null;
    this.emit({ type: 'snapshot', snapshot: this.getSnapshot() });
  }

  async stopRecord(): Promise<void> {
    this.assertConnected();
    if (this.failNext?.stopRecord) {
      this.failNext.stopRecord = false;
      throw new Error('mock stopRecord failure');
    }
    this.recordingActive = false;
    this.recordingPaused = false;
    this.recordingStartedAt = null;
    this.pausedAccumulatedMs = 0;
    this.pauseStartedAt = null;
    this.emit({ type: 'snapshot', snapshot: this.getSnapshot() });
  }

  async pauseRecord(): Promise<void> {
    this.assertConnected();
    if (!this.recordingActive || this.recordingPaused) {
      return;
    }
    this.recordingPaused = true;
    this.pauseStartedAt = Date.now();
    this.emit({ type: 'snapshot', snapshot: this.getSnapshot() });
  }

  async resumeRecord(): Promise<void> {
    this.assertConnected();
    if (!this.recordingActive || !this.recordingPaused) {
      return;
    }
    if (this.pauseStartedAt != null) {
      this.pausedAccumulatedMs += Date.now() - this.pauseStartedAt;
    }
    this.pauseStartedAt = null;
    this.recordingPaused = false;
    this.emit({ type: 'snapshot', snapshot: this.getSnapshot() });
  }

  async setInputMute(inputName: string, muted: boolean): Promise<void> {
    this.assertConnected();
    if (!(inputName in this.inputMute)) {
      throw new Error(`Unknown input: ${inputName}`);
    }
    this.inputMute[inputName] = muted;
    this.emit({ type: 'snapshot', snapshot: this.getSnapshot() });
  }

  async getRecordingDurationMs(): Promise<number> {
    return this.computeDurationMs();
  }

  onEvent(handler: (event: ObsAdapterEvent) => void): () => void {
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }

  /** Test helper: mark connection stale without disconnecting. */
  setStale(stale: boolean): void {
    this.stale = stale;
    this.emit({ type: 'stale', stale });
    this.emit({ type: 'snapshot', snapshot: this.getSnapshot() });
  }

  private computeDurationMs(): number {
    if (!this.recordingActive || this.recordingStartedAt == null) {
      return 0;
    }
    const pauseExtra =
      this.recordingPaused && this.pauseStartedAt != null
        ? Date.now() - this.pauseStartedAt
        : 0;
    return Math.max(0, Date.now() - this.recordingStartedAt - this.pausedAccumulatedMs - pauseExtra);
  }

  private formatTimecode(ms: number): string | null {
    if (!this.recordingActive) {
      return null;
    }
    const totalSec = Math.floor(ms / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  private assertConnected(): void {
    if (!this.connected) {
      throw new Error('OBS not connected');
    }
  }

  private emit(event: ObsAdapterEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}
