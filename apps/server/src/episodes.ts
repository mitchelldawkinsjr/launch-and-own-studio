import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Episode } from '@laos/contracts';
import { parseEpisodeJson, importEpisodeZip } from '@laos/episode';
import type { Db } from './db.js';

export function listEpisodes(db: Db): { id: string; title: string; updatedAt: number }[] {
  const rows = db.raw
    .prepare(`SELECT id, json, updated_at FROM episodes ORDER BY updated_at DESC`)
    .all() as unknown as { id: string; json: string; updated_at: number }[];
  return rows.map((r) => {
    const ep = JSON.parse(r.json) as Episode;
    return { id: r.id, title: ep.title, updatedAt: r.updated_at };
  });
}

export function getEpisode(db: Db, id: string): Episode | null {
  const row = db.raw.prepare(`SELECT json FROM episodes WHERE id = ?`).get(id) as unknown as
    | { json: string }
    | undefined;
  if (!row) return null;
  return parseEpisodeJson(JSON.parse(row.json));
}

export function saveEpisode(db: Db, episode: Episode): void {
  const parsed = parseEpisodeJson(episode);
  db.raw
    .prepare(
      `INSERT INTO episodes (id, schema_version, json, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET schema_version = excluded.schema_version, json = excluded.json, updated_at = excluded.updated_at`,
    )
    .run(parsed.id, parsed.schemaVersion, JSON.stringify(parsed), Date.now());
}

export async function importZipBuffer(db: Db, buffer: Uint8Array): Promise<Episode> {
  const result = await importEpisodeZip(buffer);
  saveEpisode(db, result.episode);
  return result.episode;
}

export function importSampleEpisode(db: Db): Episode {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(process.cwd(), 'sample-content/academy-001.json'),
    join(here, '../../../sample-content/academy-001.json'),
    join(here, '../../../../sample-content/academy-001.json'),
  ];
  const root = candidates.find((p) => {
    try {
      readFileSync(p);
      return true;
    } catch {
      return false;
    }
  });
  if (!root) throw new Error('sample-content/academy-001.json not found');
  const episode = parseEpisodeJson(JSON.parse(readFileSync(root, 'utf8')));
  saveEpisode(db, episode);
  return episode;
}
