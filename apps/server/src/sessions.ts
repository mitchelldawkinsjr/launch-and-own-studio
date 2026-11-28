import { randomBytes } from 'node:crypto';
import type { Episode } from '@laos/contracts';
import type { Db } from './db.js';

export function startOwnedSession(
  db: Db,
  args: { deviceId: string; episode: Episode | null; sectionId: string | null },
): string {
  const id = randomBytes(16).toString('hex');
  db.raw
    .prepare(
      `INSERT INTO production_sessions
        (id, episode_snapshot, status, started_at, ended_at, last_section_id, owned_by_device_id)
       VALUES (?, ?, 'active', ?, NULL, ?, ?)`,
    )
    .run(
      id,
      JSON.stringify(args.episode ?? null),
      Date.now(),
      args.sectionId,
      args.deviceId,
    );
  db.putSetting('active_production_session_id', id);
  return id;
}

export function getActiveSessionId(db: Db): string | null {
  return db.getSetting('active_production_session_id');
}

export function endOwnedSession(db: Db, sessionId: string): void {
  db.raw
    .prepare(
      `UPDATE production_sessions SET status = 'ended', ended_at = ? WHERE id = ? AND status = 'active'`,
    )
    .run(Date.now(), sessionId);
  if (db.getSetting('active_production_session_id') === sessionId) {
    db.putSetting('active_production_session_id', '');
  }
}

export function addMarker(
  db: Db,
  args: {
    sessionId: string;
    type: 'chapter' | 'retake';
    title: string;
    recordingOffsetMs: number;
  },
): { id: string } {
  const id = randomBytes(12).toString('hex');
  db.raw
    .prepare(
      `INSERT INTO markers (id, session_id, type, title, recording_offset_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(id, args.sessionId, args.type, args.title, args.recordingOffsetMs, Date.now());
  return { id };
}

export function listChapterMarkers(
  db: Db,
  sessionId: string,
): { title: string; recording_offset_ms: number }[] {
  return db.raw
    .prepare(
      `SELECT title, recording_offset_ms FROM markers
       WHERE session_id = ? AND type = 'chapter'
       ORDER BY recording_offset_ms ASC, created_at ASC`,
    )
    .all(sessionId) as unknown as { title: string; recording_offset_ms: number }[];
}

export function formatChaptersTxt(
  markers: { title: string; recording_offset_ms: number }[],
): string {
  const lines: string[] = ['00:00 Intro'];
  for (const row of markers) {
    // YouTube: first chapter must be 00:00; subsequent use recording offsets.
    if (row.recording_offset_ms <= 0) continue;
    const total = Math.floor(row.recording_offset_ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const ts =
      h > 0
        ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
        : `${m}:${String(s).padStart(2, '0')}`;
    lines.push(`${ts} ${row.title}`);
  }
  return lines.join('\n');
}
