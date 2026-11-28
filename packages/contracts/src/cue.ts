import { z } from 'zod';
import { CueSchema } from './episode.js';

export const CueModeSchema = z.enum(['manual', 'assisted', 'automatic']);
export type CueMode = z.infer<typeof CueModeSchema>;

/** Actions automatic mode may never run. */
export const AUTOMATIC_CUE_DENYLIST = new Set([
  'record.start',
  'record.stop',
  'record.pause',
  'record.resume',
]);

export const CueExecutionPlanSchema = z.object({
  executionId: z.string().min(1),
  sectionId: z.string(),
  visit: z.number().int().nonnegative(),
  cues: z.array(CueSchema),
});
export type CueExecutionPlan = z.infer<typeof CueExecutionPlanSchema>;

export interface CueEngine {
  planForSection(args: {
    sectionId: string;
    visit: number;
    cues: z.infer<typeof CueSchema>[];
    mode: CueMode;
  }): CueExecutionPlan | null;
}
