import { OBSWebSocket, EventSubscription } from 'obs-websocket-js';
import type { ObsAdapter, ObsAdapterEvent, ObsAdapterSnapshot } from '@laos/contracts';

export interface LiveObsOptions {
  host?: string;
  port?: number;
  password?: string;
  /** Cap reconnect delay (ms). Spec: 10s. */
  maxBackoffMs?: number;
}

/**
 * Real OBS WebSocket v5 adapter. Credentials stay server-side.
 * Does not start/stop recording on connect; does not buffer commands while disconnected.
 */
export class LiveObsAdapter implements ObsAdapter {
  private obs = new OBSWebSocket();
  private connected = false;
  private stale = false;
  private currentScene: string | null = null;
  private scenes: string[] = [];
  private inputs: string[] = [];
  private inputMute: Record<string, boolean> = {};
  private recordingActive = false;
  private recordingPaused = false;
  private recordingTimecode: string | null = null;
  private recordingDurationMs = 0;
  private streamingActive = false;
  private listeners = new Set<(event: ObsAdapterEvent) => void>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private backoffMs = 500;
  private readonly maxBackoffMs: number;
  private readonly url: string;
  private readonly password: string | undefined;
  private intentionalDisconnect = false;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: LiveObsOptions = {}) {
    const host = options.host ?? '127.0.0.1';
    const port = options.port ?? 4455;
    this.url = `ws://${host}:${port}`;
    this.password = options.password || undefined;
    this.maxBackoffMs = options.maxBackoffMs ?? 10_000;

    this.obs.on('ConnectionClosed', () => {
      this.connected = false;
      this.emit({ type: 'disconnected', reason: 'closed' });
      this.emitSnapshot();
      if (!this.intentionalDisconnect) {
        this.scheduleReconnect();
      }
    });

    this.obs.on('CurrentProgramSceneChanged', (data) => {
      this.currentScene = data.sceneName;
      this.emitSnapshot();
    });

    this.obs.on('RecordStateChanged', () => {
      void this.refreshRecordStatus();
    });

    this.obs.on('InputMuteStateChanged', (data) => {
      this.inputMute[data.inputName] = data.inputMuted;
      this.emitSnapshot();
    });

    this.obs.on('StreamStateChanged', (data) => {
      this.streamingActive = Boolean(data.outputActive);
      this.emitSnapshot();
    });

    this.obs.on('SceneListChanged', () => {
      void this.refreshScenes();
    });
  }

  async connect(): Promise<void> {
    this.intentionalDisconnect = false;
    await this.tryConnect();
  }

  async disconnect(): Promise<void> {
    this.intentionalDisconnect = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    try {
      await this.obs.disconnect();
    } catch {
      // ignore
    }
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
      recordingTimecode: this.recordingTimecode,
      recordingDurationMs: this.recordingDurationMs,
      streamingActive: this.streamingActive,
    };
  }

  async listScenes(): Promise<string[]> {
    this.assertConnected();
    await this.refreshScenes();
    return [...this.scenes];
  }

  async listInputs(): Promise<string[]> {
    this.assertConnected();
    await this.refreshInputs();
    return [...this.inputs];
  }

  async setCurrentProgramScene(sceneName: string): Promise<void> {
    this.assertConnected();
    await this.obs.call('SetCurrentProgramScene', { sceneName });
    this.currentScene = sceneName;
    this.emitSnapshot();
  }

  async startRecord(): Promise<void> {
    this.assertConnected();
    await this.obs.call('StartRecord');
    await this.refreshRecordStatus();
  }

  async stopRecord(): Promise<void> {
    this.assertConnected();
    await this.obs.call('StopRecord');
    await this.refreshRecordStatus();
  }

  async pauseRecord(): Promise<void> {
    this.assertConnected();
    await this.obs.call('PauseRecord');
    await this.refreshRecordStatus();
  }

  async resumeRecord(): Promise<void> {
    this.assertConnected();
    await this.obs.call('ResumeRecord');
    await this.refreshRecordStatus();
  }

  async setInputMute(inputName: string, muted: boolean): Promise<void> {
    this.assertConnected();
    await this.obs.call('SetInputMute', { inputName, inputMuted: muted });
    this.inputMute[inputName] = muted;
    this.emitSnapshot();
  }

  async getRecordingDurationMs(): Promise<number> {
    await this.refreshRecordStatus();
    return this.recordingDurationMs;
  }

  onEvent(handler: (event: ObsAdapterEvent) => void): () => void {
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }

  private async tryConnect(): Promise<void> {
    try {
      await this.obs.connect(this.url, this.password, {
        rpcVersion: 1,
        eventSubscriptions:
          EventSubscription.Scenes |
          EventSubscription.Inputs |
          EventSubscription.Outputs |
          EventSubscription.General,
      });
      this.connected = true;
      this.stale = false;
      this.backoffMs = 500;
      await this.refreshAll();
      this.startPolling();
      this.emitSnapshot();
    } catch {
      this.connected = false;
      this.stale = true;
      this.emit({ type: 'stale', stale: true });
      this.emitSnapshot();
      this.scheduleReconnect();
      // Do not throw on initial connect failure — server stays up in degraded mode.
    }
  }

  private scheduleReconnect(): void {
    if (this.intentionalDisconnect || this.reconnectTimer) return;
    const delay = this.backoffMs;
    this.backoffMs = Math.min(this.backoffMs * 2, this.maxBackoffMs);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.tryConnect();
    }, delay);
  }

  private startPolling(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    // Keep recording duration fresh while connected.
    this.pollTimer = setInterval(() => {
      if (this.connected && this.recordingActive) {
        void this.refreshRecordStatus();
      }
    }, 1000);
  }

  private async refreshAll(): Promise<void> {
    await Promise.all([
      this.refreshScenes(),
      this.refreshInputs(),
      this.refreshRecordStatus(),
      this.refreshStreamStatus(),
    ]);
  }

  private async refreshScenes(): Promise<void> {
    const list = await this.obs.call('GetSceneList');
    this.scenes = list.scenes
      .map((s) => String((s as { sceneName?: string }).sceneName ?? ''))
      .filter(Boolean);
    this.currentScene = list.currentProgramSceneName ?? this.currentScene;
  }

  private async refreshInputs(): Promise<void> {
    const list = await this.obs.call('GetInputList');
    this.inputs = list.inputs
      .map((i) => String((i as { inputName?: string }).inputName ?? ''))
      .filter(Boolean);
    const mute: Record<string, boolean> = {};
    await Promise.all(
      this.inputs.map(async (name) => {
        try {
          const m = await this.obs.call('GetInputMute', { inputName: name });
          mute[name] = Boolean(m.inputMuted);
        } catch {
          // Some inputs do not support mute.
        }
      }),
    );
    this.inputMute = mute;
  }

  private async refreshRecordStatus(): Promise<void> {
    try {
      const status = await this.obs.call('GetRecordStatus');
      this.recordingActive = Boolean(status.outputActive);
      this.recordingPaused = Boolean(status.outputPaused);
      this.recordingTimecode = status.outputTimecode ?? null;
      this.recordingDurationMs = Math.max(0, Math.floor(Number(status.outputDuration ?? 0)));
      this.emitSnapshot();
    } catch {
      // leave prior values
    }
  }

  private async refreshStreamStatus(): Promise<void> {
    try {
      const status = await this.obs.call('GetStreamStatus');
      this.streamingActive = Boolean(status.outputActive);
    } catch {
      // leave prior
    }
  }

  private assertConnected(): void {
    if (!this.connected) {
      throw new Error('OBS not connected');
    }
  }

  private emitSnapshot(): void {
    this.emit({ type: 'snapshot', snapshot: this.getSnapshot() });
  }

  private emit(event: ObsAdapterEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}
