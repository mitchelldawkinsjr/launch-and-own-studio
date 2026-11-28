import type { PrompterEngine } from '@laos/contracts';

export const prompterEngine: PrompterEngine = {
  tokenize(spokenText: string): string[] {
    return spokenText.trim().length === 0 ? [] : spokenText.trim().split(/\s+/);
  },
  advance({ words, anchorWord, elapsedMs, wpm }) {
    if (words.length === 0) return { anchorWord: 0, atEnd: true };
    const wordsPerMs = wpm / 60_000;
    const advanced = Math.floor(elapsedMs * wordsPerMs);
    const next = Math.min(words.length, anchorWord + Math.max(0, advanced));
    return { anchorWord: next, atEnd: next >= words.length };
  },
};

export function wordsToMs(wordCount: number, wpm: number): number {
  return Math.round((wordCount / wpm) * 60_000);
}

/** Fractional display position from authoritative server anchor and monotonic client elapsed time.
 * A disconnected display freezes at its last fresh position; server owns pause/end state.
 */
export function displayCursor(args: {
  wordCount: number;
  anchorWord: number;
  anchorTimeMs: number;
  serverTimeMs: number;
  clientElapsedMs: number;
  wpm: number;
  playing: boolean;
  manualDemo: boolean;
}): number {
  const anchor = Math.max(0, Math.min(args.wordCount, args.anchorWord));
  const elapsed = args.playing && !args.manualDemo
    ? Math.max(0, args.serverTimeMs - args.anchorTimeMs + Math.max(0, args.clientElapsedMs))
    : 0;
  return Math.min(args.wordCount, anchor + elapsed * args.wpm / 60_000);
}
