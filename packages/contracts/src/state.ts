import { z } from 'zod';
import { SectionModeSchema } from './episode.js';

export const ObsStateSchema = z.object({
  connected: z.boolean(),
  stale: z.boolean(),
  currentScene: z.string().nullable(),
  scenes: z.array(z.string()),
  inputMute: z.record(z.string(), z.boolean()),
  recordingActive: z.boolean(),
  recordingPaused: z.boolean(),
  recordingTimecode: z.string().nullable(),
  recordingDurationMs: z.number().int().nonnegative(),
  streamingActive: z.boolean(),
});
export type ObsState = z.infer<typeof ObsStateSchema>;

export const SessionStateSchema = z.object({
  episodeId: z.string().nullable(),
  sectionId: z.string().nullable(),
  mode: SectionModeSchema.nullable(),
  status: z.enum(['idle', 'ready', 'active', 'ended']),
  cueMode: z.enum(['manual', 'assisted', 'automatic']).default('assisted'),
});
export type SessionState = z.infer<typeof SessionStateSchema>;

export const PrompterStateSchema = z.object({
  playing: z.boolean(),
  wpm: z.number().int().min(60).max(240),
  fontPx: z.number().int().min(24).max(80),
  textWidth: z.number().int().min(30).max(90),
  anchorWord: z.number().int().nonnegative(),
  anchorTimeMs: z.number().int().nonnegative(),
});
export type PrompterState = z.infer<typeof PrompterStateSchema>;

export const OverlayStateSchema = z.object({
  visible: z.boolean(),
  kind: z.enum(['lowerThird', 'cta', 'qr', 'subscribe']).nullable(),
  payload: z
    .object({
      title: z.string().max(200).optional(),
      subtitle: z.string().max(200).optional(),
      url: z.string().url().optional(),
    })
    .nullable(),
  expiresAt: z.number().int().nullable(),
  generation: z.number().int().nonnegative(),
});
export type OverlayState = z.infer<typeof OverlayStateSchema>;

export const LastCueResultSchema = z
  .object({
    sectionId: z.string(),
    status: z.enum(['ok', 'partial', 'failed']),
    message: z.string().optional(),
  })
  .nullable();

export const StateSnapshotSchema = z.object({
  revision: z.number().int().nonnegative(),
  serverTimeMs: z.number().int().nonnegative(),
  obs: ObsStateSchema,
  session: SessionStateSchema,
  prompter: PrompterStateSchema,
  overlay: OverlayStateSchema,
  lastCueResult: LastCueResultSchema,
});
export type StateSnapshot = z.infer<typeof StateSnapshotSchema>;

export function createInitialSnapshot(partial?: Partial<StateSnapshot>): StateSnapshot {
  return StateSnapshotSchema.parse({
    revision: 0,
    serverTimeMs: Date.now(),
    obs: {
      connected: false,
      stale: false,
      currentScene: null,
      scenes: [],
      inputMute: {},
      recordingActive: false,
      recordingPaused: false,
      recordingTimecode: null,
      recordingDurationMs: 0,
      streamingActive: false,
    },
    session: {
      episodeId: null,
      sectionId: null,
      mode: null,
      status: 'idle',
      cueMode: 'assisted',
    },
    prompter: {
      playing: false,
      wpm: 140,
      fontPx: 48,
      textWidth: 55,
      anchorWord: 0,
      anchorTimeMs: 0,
    },
    overlay: {
      visible: false,
      kind: null,
      payload: null,
      expiresAt: null,
      generation: 0,
    },
    lastCueResult: null,
    ...partial,
  });
}
