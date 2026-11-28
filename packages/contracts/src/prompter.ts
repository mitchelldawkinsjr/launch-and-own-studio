import { z } from 'zod';

/** Contract for Track C prompter-engine (server owns logical cursor). */
export const PrompterCursorSchema = z.object({
  sectionId: z.string().nullable(),
  anchorWord: z.number().int().nonnegative(),
  anchorTimeMs: z.number().int().nonnegative(),
  playing: z.boolean(),
  wpm: z.number().int().min(60).max(240),
});
export type PrompterCursor = z.infer<typeof PrompterCursorSchema>;

export interface PrompterEngine {
  tokenize(spokenText: string): string[];
  /** Words advanced after elapsedMs at wpm from anchorWord. */
  advance(args: {
    words: string[];
    anchorWord: number;
    elapsedMs: number;
    wpm: number;
  }): { anchorWord: number; atEnd: boolean };
}
