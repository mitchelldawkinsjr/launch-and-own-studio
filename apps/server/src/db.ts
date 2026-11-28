import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { DeviceRole } from '@laos/contracts';

export interface DeviceRow {
  id: string;
  role: DeviceRole;
  label: string;
  token_hash: string;
  created_at: number;
  expires_at: number | null;
  revoked_at: number | null;
}

export interface Db {
  raw: DatabaseSync;
  createDevice(args: {
    role: DeviceRole;
    label: string;
    token: string;
    expiresAt?: number | null;
  }): DeviceRow;
  findDeviceByToken(token: string): DeviceRow | null;
  revokeDevice(id: string): boolean;
  listDevices(): DeviceRow[];
  putSetting(key: string, value: string): void;
  getSetting(key: string): string | null;
  saveCommandReceipt(args: {
    deviceId: string;
    commandId: string;
    status: string;
    revision: number;
    expiresAt: number;
  }): { inserted: boolean; existingStatus?: string; existingRevision?: number };
  close(): void;
}

const MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS migrations (
    id INTEGER PRIMARY KEY,
    applied_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY,
    role TEXT NOT NULL,
    label TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER,
    revoked_at INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS episodes (
    id TEXT PRIMARY KEY,
    schema_version INTEGER NOT NULL,
    json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS asset_metadata (
    id TEXT PRIMARY KEY,
    episode_id TEXT NOT NULL,
    file_path TEXT NOT NULL,
    digest TEXT NOT NULL,
    FOREIGN KEY(episode_id) REFERENCES episodes(id)
  )`,
  `CREATE TABLE IF NOT EXISTS scene_mappings (
    key TEXT PRIMARY KEY,
    obs_scene_name TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS production_sessions (
    id TEXT PRIMARY KEY,
    episode_snapshot TEXT NOT NULL,
    status TEXT NOT NULL,
    started_at INTEGER,
    ended_at INTEGER,
    last_section_id TEXT,
    owned_by_device_id TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS markers (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    recording_offset_ms INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY(session_id) REFERENCES production_sessions(id)
  )`,
  `CREATE TABLE IF NOT EXISTS command_receipts (
    device_id TEXT NOT NULL,
    command_id TEXT NOT NULL,
    status TEXT NOT NULL,
    revision INTEGER NOT NULL,
    expiry INTEGER NOT NULL,
    PRIMARY KEY(device_id, command_id)
  )`,
];

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function generateToken(): string {
  return randomBytes(32).toString('base64url');
}

export function openDatabase(dbPath: string): Db {
  mkdirSync(dirname(dbPath), { recursive: true });
  const raw = new DatabaseSync(dbPath);
  raw.exec('PRAGMA foreign_keys = ON');
  for (const sql of MIGRATIONS) {
    raw.exec(sql);
  }
  raw.prepare('INSERT OR IGNORE INTO migrations (id, applied_at) VALUES (1, ?)').run(Date.now());

  return {
    raw,
    createDevice({ role, label, token, expiresAt = null }) {
      const id = randomBytes(16).toString('hex');
      const created_at = Date.now();
      const token_hash = hashToken(token);
      raw
        .prepare(
          `INSERT INTO devices (id, role, label, token_hash, created_at, expires_at, revoked_at)
           VALUES (?, ?, ?, ?, ?, ?, NULL)`,
        )
        .run(id, role, label, token_hash, created_at, expiresAt);
      return {
        id,
        role,
        label,
        token_hash,
        created_at,
        expires_at: expiresAt,
        revoked_at: null,
      };
    },
    findDeviceByToken(token) {
      const row = raw
        .prepare(
          `SELECT id, role, label, token_hash, created_at, expires_at, revoked_at
           FROM devices WHERE token_hash = ?`,
        )
        .get(hashToken(token)) as unknown as DeviceRow | undefined;
      if (!row) return null;
      if (row.revoked_at != null) return null;
      if (row.expires_at != null && row.expires_at < Date.now()) return null;
      return row;
    },
    revokeDevice(id) {
      const result = raw
        .prepare(`UPDATE devices SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL`)
        .run(Date.now(), id);
      return Number(result.changes) > 0;
    },
    listDevices() {
      return raw
        .prepare(
          `SELECT id, role, label, token_hash, created_at, expires_at, revoked_at FROM devices ORDER BY created_at`,
        )
        .all() as unknown as DeviceRow[];
    },
    putSetting(key, value) {
      raw
        .prepare(
          `INSERT INTO settings (key, value) VALUES (?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        )
        .run(key, value);
    },
    getSetting(key) {
      const row = raw.prepare(`SELECT value FROM settings WHERE key = ?`).get(key) as unknown as
        | { value: string }
        | undefined;
      return row?.value ?? null;
    },
    saveCommandReceipt({ deviceId, commandId, status, revision, expiresAt }) {
      const existing = raw
        .prepare(
          `SELECT status, revision FROM command_receipts WHERE device_id = ? AND command_id = ?`,
        )
        .get(deviceId, commandId) as unknown as { status: string; revision: number } | undefined;
      if (existing) {
        return {
          inserted: false,
          existingStatus: existing.status,
          existingRevision: existing.revision,
        };
      }
      raw
        .prepare(
          `INSERT INTO command_receipts (device_id, command_id, status, revision, expiry)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(deviceId, commandId, status, revision, expiresAt);
      return { inserted: true };
    },
    close() {
      raw.close();
    },
  };
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}
