import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { importEpisodeZip, parseEpisodeJson } from './index.js';

const sample = {
  schemaVersion: 1,
  id: 'academy-001',
  title: 'Test',
  sections: [
    {
      id: 'hook',
      title: 'Hook',
      mode: 'scripted',
      spokenText: 'Hello',
      notes: '',
      cues: [],
    },
  ],
};

describe('episode package', () => {
  it('parses valid episode and rejects bad version', () => {
    expect(parseEpisodeJson(sample).id).toBe('academy-001');
    expect(() => parseEpisodeJson({ ...sample, schemaVersion: 9 })).toThrow();
  });

  it('imports safe ZIP and rejects traversal', async () => {
    const zip = new JSZip();
    zip.file('episode.json', JSON.stringify(sample));
    const ok = await importEpisodeZip(await zip.generateAsync({ type: 'uint8array' }));
    expect(ok.episode.id).toBe('academy-001');

    const bad = new JSZip();
    bad.file('../evil.json', '{}');
    bad.file('episode.json', JSON.stringify(sample));
    await expect(importEpisodeZip(await bad.generateAsync({ type: 'uint8array' }))).rejects.toThrow(
      /Unsafe path|Unexpected file/,
    );
  });

  it('rejects unexpected files', async () => {
    const zip = new JSZip();
    zip.file('episode.json', JSON.stringify(sample));
    zip.file('payload.exe', 'MZ');
    await expect(importEpisodeZip(await zip.generateAsync({ type: 'uint8array' }))).rejects.toThrow(
      /Unexpected file/,
    );
  });
});
