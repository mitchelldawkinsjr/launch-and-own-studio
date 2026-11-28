import JSZip from 'jszip';
import { EpisodeSchema, type Episode } from '@laos/contracts';

const MAX_COMPRESSED = 25 * 1024 * 1024;
const MAX_EXPANDED = 75 * 1024 * 1024;
const MAX_ENTRIES = 100;
const ASSET_EXT = /\.(png|jpe?g|webp)$/i;

export function parseEpisodeJson(input: unknown): Episode {
  return EpisodeSchema.parse(input);
}

export interface ZipImportResult {
  episode: Episode;
  assets: { path: string; bytes: Uint8Array }[];
}

export async function importEpisodeZip(buffer: ArrayBuffer | Uint8Array): Promise<ZipImportResult> {
  const bytes = buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : buffer;
  if (bytes.byteLength > MAX_COMPRESSED) {
    throw new Error('ZIP exceeds 25 MiB compressed limit');
  }
  const zip = await JSZip.loadAsync(bytes, { createFolders: false });
  const names = Object.keys(zip.files);
  if (names.length > MAX_ENTRIES) {
    throw new Error('ZIP exceeds 100 entry limit');
  }

  const seen = new Set<string>();
  let expanded = 0;
  let episodeJson: string | null = null;
  const assets: { path: string; bytes: Uint8Array }[] = [];

  for (const name of names) {
    const file = zip.files[name];
    if (!file || file.dir) continue;
    const normalized = name.replace(/\\/g, '/');
    if (normalized.includes('..') || normalized.startsWith('/') || normalized.includes('\0')) {
      throw new Error(`Unsafe path: ${name}`);
    }
    if (seen.has(normalized)) {
      throw new Error(`Duplicate entry: ${normalized}`);
    }
    seen.add(normalized);

    // JSZip does not expand symlinks as filesystem links; reject unix symlink bit if present.
    const unix = (file as { unixPermissions?: number }).unixPermissions;
    if (unix != null && (unix & 0o170000) === 0o120000) {
      throw new Error(`Symlink rejected: ${normalized}`);
    }

    const content = await file.async('uint8array');
    expanded += content.byteLength;
    if (expanded > MAX_EXPANDED) {
      throw new Error('ZIP exceeds 75 MiB expanded limit');
    }

    if (normalized === 'episode.json' || normalized.endsWith('/episode.json')) {
      episodeJson = new TextDecoder('utf-8').decode(content);
      continue;
    }
    if (normalized.startsWith('assets/') || normalized.includes('/assets/')) {
      if (!ASSET_EXT.test(normalized)) {
        throw new Error(`Unexpected asset type: ${normalized}`);
      }
      assets.push({ path: normalized, bytes: content });
      continue;
    }
    throw new Error(`Unexpected file: ${normalized}`);
  }

  if (!episodeJson) {
    throw new Error('episode.json missing');
  }
  const episode = parseEpisodeJson(JSON.parse(episodeJson));
  return { episode, assets };
}

export function exportEpisodeJson(episode: Episode): string {
  return JSON.stringify(EpisodeSchema.parse(episode), null, 2);
}
