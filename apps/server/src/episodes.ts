import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Episode } from '@laos/contracts';
import {
  parseEpisodeJson,
  importEpisodeZip,
  exportEpisodeZip,
} from '@laos/episode';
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

function assetsDir(dataDir: string, episodeId: string): string {
  return join(dataDir, 'assets', episodeId);
}

export async function importZipBuffer(
  db: Db,
  buffer: Uint8Array,
  dataDir: string,
): Promise<Episode> {
  const result = await importEpisodeZip(buffer);
  saveEpisode(db, result.episode);
  const dir = assetsDir(dataDir, result.episode.id);
  mkdirSync(dir, { recursive: true });
  db.raw.prepare(`DELETE FROM asset_metadata WHERE episode_id = ?`).run(result.episode.id);
  for (const asset of result.assets) {
    const id = randomBytes(8).toString('hex');
    const safeName = asset.path.replace(/^assets\//, '').replace(/[^\w.-]+/g, '_');
    const filePath = join(dir, `${id}-${safeName}`);
    writeFileSync(filePath, asset.bytes);
    db.raw
      .prepare(
        `INSERT INTO asset_metadata (id, episode_id, file_path, digest) VALUES (?, ?, ?, ?)`,
      )
      .run(id, result.episode.id, filePath, asset.digest);
  }
  return result.episode;
}

export function listEpisodeAssets(
  db: Db,
  episodeId: string,
): { path: string; bytes: Uint8Array }[] {
  const rows = db.raw
    .prepare(`SELECT file_path, digest FROM asset_metadata WHERE episode_id = ?`)
    .all(episodeId) as unknown as { file_path: string; digest: string }[];
  const out: { path: string; bytes: Uint8Array }[] = [];
  for (const row of rows) {
    if (!existsSync(row.file_path)) continue;
    const bytes = new Uint8Array(readFileSync(row.file_path));
    const digest = createHash('sha256').update(bytes).digest('hex');
    if (digest !== row.digest) continue;
    const base = row.file_path.split(/[/\\]/).pop() ?? 'asset.bin';
    const name = base.replace(/^[a-f0-9]+-/, '');
    out.push({ path: `assets/${name}`, bytes });
  }
  return out;
}

export async function exportZipBuffer(db: Db, episodeId: string): Promise<Uint8Array | null> {
  const episode = getEpisode(db, episodeId);
  if (!episode) return null;
  return exportEpisodeZip(episode, listEpisodeAssets(db, episodeId));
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
