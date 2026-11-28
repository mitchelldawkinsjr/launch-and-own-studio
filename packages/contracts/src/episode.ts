import { z } from 'zod';

export const SCENE_KEYS = [
  'starting',
  'camera',
  'teaching',
  'demo',
  'demoFull',
  'slides',
  'cta',
  'outro',
] as const;

export const SceneKeySchema = z.enum(SCENE_KEYS);
export type SceneKey = z.infer<typeof SceneKeySchema>;

export const CueSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('scene.set'), sceneKey: SceneKeySchema }),
  z.object({ type: z.literal('prompter.pause') }),
  z.object({ type: z.literal('prompter.play') }),
  z.object({
    type: z.literal('overlay.show'),
    overlay: z.enum(['lowerThird', 'cta', 'qr', 'subscribe']),
    durationMs: z.number().int().positive().max(120_000).optional(),
  }),
  z.object({ type: z.literal('overlay.hide') }),
  z.object({ type: z.literal('chapter.add'), title: z.string().min(1).max(200) }),
]);
export type Cue = z.infer<typeof CueSchema>;

export const SectionModeSchema = z.enum(['scripted', 'manual-demo']);
export type SectionMode = z.infer<typeof SectionModeSchema>;

export const EpisodeSectionSchema = z.object({
  id: z.string().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/),
  title: z.string().min(1).max(200),
  mode: SectionModeSchema,
  spokenText: z.string().max(50_000),
  notes: z.string().max(10_000).default(''),
  cues: z.array(CueSchema).max(50).default([]),
});
export type EpisodeSection = z.infer<typeof EpisodeSectionSchema>;

export const EpisodeSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/),
  title: z.string().min(1).max(200),
  youtube: z
    .object({
      title: z.string().max(200).optional(),
      description: z.string().max(5000).optional(),
    })
    .optional(),
  sections: z.array(EpisodeSectionSchema).min(1).max(200),
});
export type Episode = z.infer<typeof EpisodeSchema>;
