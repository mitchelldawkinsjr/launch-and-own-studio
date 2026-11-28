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
