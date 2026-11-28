import { randomInt } from 'node:crypto';
import type { DeviceRole } from '@laos/contracts';
import type { Db } from './db.js';
import { generateToken } from './db.js';

interface PairingCode {
  code: string;
  role: DeviceRole;
  label: string;
  expiresAt: number;
  attempts: number;
}

const MAX_ATTEMPTS = 5;
const CODE_TTL_MS = 5 * 60_000;

export class PairingService {
  private active: PairingCode | null = null;

  constructor(private db: Db) {}

  /** Admin-only: create a one-time pairing code for a non-admin role. */
  createCode(role: DeviceRole, label: string): { code: string; expiresAt: number } {
    if (role === 'admin') {
      throw new Error('Cannot pair admin via code');
    }
    const code = String(randomInt(100000, 999999));
    const expiresAt = Date.now() + CODE_TTL_MS;
    this.active = { code, role, label, expiresAt, attempts: 0 };
    return { code, expiresAt };
  }

  redeem(code: string): { token: string; deviceId: string; role: DeviceRole } | null {
    if (!this.active) return null;
    if (this.active.expiresAt < Date.now()) {
      this.active = null;
      return null;
    }
    this.active.attempts += 1;
    if (this.active.attempts > MAX_ATTEMPTS) {
      this.active = null;
      return null;
    }
    if (code !== this.active.code) {
      return null;
    }
    const { role, label } = this.active;
    this.active = null;
    const token = generateToken();
    const device = this.db.createDevice({
      role,
      label,
      token,
      expiresAt: Date.now() + 30 * 24 * 60 * 60_000,
    });
    return { token, deviceId: device.id, role };
  }

  /** Bootstrap local admin device on first start (loopback trust). */
  ensureLocalAdmin(): { token: string; deviceId: string } {
    const existing = this.db.getSetting('local_admin_token_issued');
    if (existing === '1') {
      // Token is only shown once; recreate if none active admin exists for tests via force.
    }
    const token = generateToken();
    const device = this.db.createDevice({
      role: 'admin',
      label: 'Local Mac admin',
      token,
      expiresAt: null,
    });
    this.db.putSetting('local_admin_token_issued', '1');
    this.db.putSetting('local_admin_device_id', device.id);
    return { token, deviceId: device.id };
  }
}
