import { describe, expect, it } from 'vitest';
import { prompterEngine, displayCursor } from './index.js';

describe('prompterEngine', () => {
  it('tokenizes words', () => {
    expect(prompterEngine.tokenize('Hello  world')).toEqual(['Hello', 'world']);
  });

  it('preserves fractional word progress over 250ms intervals', () => {
    const words = Array.from({length: 20}, (_, i) => String(i));
    let anchorWord = 0;
    for (let tick = 0; tick < 20; tick++) {
      anchorWord = prompterEngine.advance({words, anchorWord, elapsedMs:250, wpm:120}).anchorWord;
    }
    expect(anchorWord).toBe(10);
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

describe('display cursor', () => {
  const base = { wordCount: 20, anchorWord: 4, anchorTimeMs: 1000, serverTimeMs: 2000,
    clientElapsedMs: 500, wpm: 120, playing: true, manualDemo: false };
  it('interpolates from server time, not the local wall clock', () => {
    expect(displayCursor(base)).toBe(7);
    expect(displayCursor({...base, clientElapsedMs: 250})).toBe(6.5);
  });
  it('freezes paused and manual demonstrations', () => {
    expect(displayCursor({...base, playing: false})).toBe(4);
    expect(displayCursor({...base, manualDemo: true})).toBe(4);
  });
  it('clamps end and protects future anchors and empty sections', () => {
    expect(displayCursor({...base, clientElapsedMs: 60_000})).toBe(20);
    expect(displayCursor({...base, anchorTimeMs: 9000})).toBe(4);
    expect(displayCursor({...base, wordCount: 0})).toBe(0);
  });
  it('preserves a server-materialized pause/speed anchor', () => {
    expect(displayCursor({...base, anchorWord: 7, anchorTimeMs: 2500, serverTimeMs: 2500,
      clientElapsedMs: 0, wpm: 180})).toBe(7);
  });
});
