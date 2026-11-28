import { z } from 'zod';

/** Stable interface consumed by server and Track B live adapter. */
export const ObsAdapterSnapshotSchema = z.object({
  connected: z.boolean(),
  stale: z.boolean(),
  currentScene: z.string().nullable(),
  scenes: z.array(z.string()),
  inputs: z.array(z.string()),
  inputMute: z.record(z.string(), z.boolean()),
  recordingActive: z.boolean(),
  recordingPaused: z.boolean(),
  recordingTimecode: z.string().nullable(),
  recordingDurationMs: z.number().int().nonnegative(),
  streamingActive: z.boolean(),
});
export type ObsAdapterSnapshot = z.infer<typeof ObsAdapterSnapshotSchema>;

export type ObsAdapterEvent =
  | { type: 'snapshot'; snapshot: ObsAdapterSnapshot }
  | { type: 'disconnected'; reason?: string }
  | { type: 'stale'; stale: boolean };

export interface ObsAdapter {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  getSnapshot(): ObsAdapterSnapshot;
  listScenes(): Promise<string[]>;
  listInputs(): Promise<string[]>;
  setCurrentProgramScene(sceneName: string): Promise<void>;
  startRecord(): Promise<void>;
  stopRecord(): Promise<void>;
  pauseRecord(): Promise<void>;
  resumeRecord(): Promise<void>;
  setInputMute(inputName: string, muted: boolean): Promise<void>;
  getRecordingDurationMs(): Promise<number>;
  onEvent(handler: (event: ObsAdapterEvent) => void): () => void;
}
