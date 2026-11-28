import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { exportEpisodeZip, importEpisodeZip, parseEpisodeJson } from './index.js';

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

  it('rejects unexpected files and fake image extensions', async () => {
    const zip = new JSZip();
    zip.file('episode.json', JSON.stringify(sample));
    zip.file('payload.exe', 'MZ');
    await expect(importEpisodeZip(await zip.generateAsync({ type: 'uint8array' }))).rejects.toThrow(
      /Unexpected file/,
    );

    const fake = new JSZip();
    fake.file('episode.json', JSON.stringify(sample));
    fake.file('assets/x.png', 'not-a-png');
    await expect(importEpisodeZip(await fake.generateAsync({ type: 'uint8array' }))).rejects.toThrow(
      /magic mismatch/,
    );
  });

  it('roundtrips ZIP export/import with PNG asset', async () => {
    const png = Uint8Array.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
    ]);
    const exported = await exportEpisodeZip(parseEpisodeJson(sample), [
      { path: 'assets/logo.png', bytes: png },
    ]);
    const imported = await importEpisodeZip(exported);
    expect(imported.episode.id).toBe('academy-001');
    expect(imported.assets).toHaveLength(1);
    expect(imported.assets[0]?.digest).toMatch(/^[a-f0-9]{64}$/);
  });
});
