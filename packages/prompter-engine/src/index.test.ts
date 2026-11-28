import { describe, expect, it } from 'vitest';
import { prompterEngine } from './index.js';

describe('prompterEngine', () => {
  it('tokenizes words', () => {
    expect(prompterEngine.tokenize('Hello  world')).toEqual(['Hello', 'world']);
  });

  it('advances by WPM and clamps at end', () => {
    const words = prompterEngine.tokenize('one two three four five six');
    // 120 wpm = 2 words/sec → 1000ms from 0 → ~2 words
    const mid = prompterEngine.advance({ words, anchorWord: 0, elapsedMs: 1000, wpm: 120 });
    expect(mid.anchorWord).toBe(2);
    expect(mid.atEnd).toBe(false);
    const end = prompterEngine.advance({ words, anchorWord: 0, elapsedMs: 60_000, wpm: 120 });
    expect(end.atEnd).toBe(true);
    expect(end.anchorWord).toBe(words.length);
  });
});
