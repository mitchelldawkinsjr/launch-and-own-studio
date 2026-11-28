import JSZip from 'jszip';
import { createHash } from 'node:crypto';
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
  assets: { path: string; bytes: Uint8Array; digest: string }[];
}

function isUnsafePath(name: string): boolean {
  const normalized = name.replace(/\\/g, '/');
  return (
    normalized.includes('..') ||
    normalized.startsWith('/') ||
    normalized.includes('\0') ||
    /^[a-zA-Z]:/.test(normalized)
  );
}

function assetKind(bytes: Uint8Array): 'png' | 'jpeg' | 'webp' | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp';
  }
  return null;
}

function digestOf(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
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
  const assets: { path: string; bytes: Uint8Array; digest: string }[] = [];

  for (const name of names) {
    const file = zip.files[name];
    if (!file || file.dir) continue;

    // Reject before normalize collapses distinct traversal forms.
    if (isUnsafePath(name)) {
      throw new Error(`Unsafe path: ${name}`);
    }
    const normalized = name.replace(/\\/g, '/').replace(/^\.\//, '');
    if (isUnsafePath(normalized)) {
      throw new Error(`Unsafe path: ${name}`);
    }
    if (seen.has(normalized)) {
      throw new Error(`Duplicate entry: ${normalized}`);
    }
    seen.add(normalized);

    const unix = (file as { unixPermissions?: number }).unixPermissions;
    if (unix != null && (unix & 0o170000) === 0o120000) {
      throw new Error(`Symlink rejected: ${normalized}`);
    }

    // Prefer declared uncompressed size before full decode when present.
    const declared = (file as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize;
    if (typeof declared === 'number') {
      if (declared < 0 || declared > MAX_EXPANDED) {
        throw new Error(`Invalid uncompressed size for ${normalized}`);
      }
      if (expanded + declared > MAX_EXPANDED) {
        throw new Error('ZIP exceeds 75 MiB expanded limit');
      }
    }

    const content = await file.async('uint8array');
    expanded += content.byteLength;
    if (expanded > MAX_EXPANDED) {
      throw new Error('ZIP exceeds 75 MiB expanded limit');
    }

    if (normalized === 'episode.json' || /(^|\/)episode\.json$/.test(normalized)) {
      if (normalized !== 'episode.json' && !normalized.endsWith('/episode.json')) {
        throw new Error(`Unexpected file: ${normalized}`);
      }
      // Only accept root episode.json
      if (normalized !== 'episode.json') {
        throw new Error(`episode.json must be at archive root`);
      }
      episodeJson = new TextDecoder('utf-8').decode(content);
      continue;
    }
    if (normalized.startsWith('assets/')) {
      if (normalized.includes('/../') || !ASSET_EXT.test(normalized)) {
        throw new Error(`Unexpected asset type: ${normalized}`);
      }
      const kind = assetKind(content);
      if (!kind) {
        throw new Error(`Asset magic mismatch: ${normalized}`);
      }
      if (kind === 'png' && !/\.png$/i.test(normalized)) {
        throw new Error(`Asset extension mismatch: ${normalized}`);
      }
      if (kind === 'jpeg' && !/\.jpe?g$/i.test(normalized)) {
        throw new Error(`Asset extension mismatch: ${normalized}`);
      }
      if (kind === 'webp' && !/\.webp$/i.test(normalized)) {
        throw new Error(`Asset extension mismatch: ${normalized}`);
      }
      assets.push({ path: normalized, bytes: content, digest: digestOf(content) });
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

export async function exportEpisodeZip(
  episode: Episode,
  assets: { path: string; bytes: Uint8Array }[] = [],
): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file('episode.json', exportEpisodeJson(episode));
  for (const asset of assets) {
    if (!asset.path.startsWith('assets/') || isUnsafePath(asset.path)) {
      throw new Error(`Invalid asset path: ${asset.path}`);
    }
    zip.file(asset.path, asset.bytes);
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
