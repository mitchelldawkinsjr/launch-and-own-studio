import { z } from 'zod';
import { SceneKeySchema } from './episode.js';
import { CueModeSchema } from './cue.js';

export const CommandTypeSchema = z.enum([
  'scene.set',
  'record.start',
  'record.stop',
  'record.pause',
  'record.resume',
  'input.setMute',
  'prompter.play',
  'prompter.pause',
  'prompter.setSpeed',
  'prompter.setFont',
  'prompter.seek',
  'section.next',
  'section.previous',
  'section.restart',
  'section.select',
  'cue.apply',
  'cue.setMode',
  'overlay.show',
  'overlay.hide',
  'chapter.add',
  'retake.add',
  'episode.load',
]);
export type CommandType = z.infer<typeof CommandTypeSchema>;

export const ClientCommandSchema = z.object({
  commandId: z.string().uuid(),
  expectedRevision: z.number().int().nonnegative().optional(),
  type: CommandTypeSchema,
  payload: z.record(z.string(), z.unknown()).default({}),
  /** Required for record.stop after confirmation token issued */
  confirmationToken: z.string().min(8).max(128).optional(),
});
export type ClientCommand = z.infer<typeof ClientCommandSchema>;

export const CommandResultStatusSchema = z.enum([
  'accepted',
  'applied',
  'rejected',
  'unknown',
]);
export type CommandResultStatus = z.infer<typeof CommandResultStatusSchema>;

export const CommandResultSchema = z.object({
  commandId: z.string().uuid(),
  status: CommandResultStatusSchema,
  revision: z.number().int().nonnegative(),
  errorCode: z.string().optional(),
  message: z.string().optional(),
  /** Present when stop requires a second confirmed call */
  confirmationToken: z.string().optional(),
});
export type CommandResult = z.infer<typeof CommandResultSchema>;

/** Payload helpers for typed validation inside the dispatcher */
export const SceneSetPayloadSchema = z.object({ sceneKey: SceneKeySchema });
export const InputMutePayloadSchema = z.object({
  inputName: z.string().min(1).max(200),
  muted: z.boolean(),
});
export const PrompterSpeedPayloadSchema = z.object({
  wpm: z.number().int().min(60).max(240),
});
export const PrompterFontPayloadSchema = z.object({
  fontPx: z.number().int().min(24).max(80).optional(),
  textWidth: z.number().int().min(30).max(90).optional(),
});
export const PrompterSeekPayloadSchema = z.object({
  anchorWord: z.number().int().nonnegative(),
});
export const SectionSelectPayloadSchema = z.object({
  sectionId: z.string().min(1).max(64),
});
export const OverlayShowPayloadSchema = z.object({
  overlay: z.enum(['lowerThird', 'cta', 'qr', 'subscribe']),
  durationMs: z.number().int().positive().max(120_000).optional(),
  title: z.string().max(200).optional(),
  subtitle: z.string().max(200).optional(),
});
export const ChapterAddPayloadSchema = z.object({
  title: z.string().min(1).max(200),
});
export const EpisodeLoadPayloadSchema = z.object({
  episodeId: z.string().min(1).max(64),
});
export const CueSetModePayloadSchema = z.object({
  mode: CueModeSchema,
});
