import { cpSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'static');
const dest = join(root, 'dist', 'static');
if (existsSync(src)) {
  mkdirSync(dest, { recursive: true });
  cpSync(src, dest, { recursive: true });
}
const remoteSrc = join(root, '../remote');
const remoteDest = join(root, 'dist', 'remote');
if (existsSync(remoteSrc)) {
  mkdirSync(remoteDest, { recursive: true });
  cpSync(remoteSrc, remoteDest, { recursive: true });
}
