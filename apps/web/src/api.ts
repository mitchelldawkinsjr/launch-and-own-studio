import type { CommandResult, DeviceRole, StateSnapshot } from '@laos/contracts';

const TOKEN_KEY = 'laos_token';

export function getToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else sessionStorage.removeItem(TOKEN_KEY);
}

/** Loopback only — LAN Chromebook/Fire must redeem a pairing code instead. */
export function isLoopbackHost(hostname = location.hostname): boolean {
  return hostname === '127.0.0.1' || hostname === 'localhost';
}

/** Works on HTTP LAN (non-secure context) where crypto.randomUUID may be missing. */
export function newCommandId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(path, { ...init, headers });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${res.status} ${text}`);
  }
  return res.json() as Promise<T>;
}

export function bootstrapAdmin() {
  return api<{ token: string; role: string; deviceId: string }>('/api/bootstrap');
}

/** Bootstrap on loopback; otherwise require an existing session or pairing. */
export async function ensureSession(): Promise<void> {
  if (getToken()) return;
  if (!isLoopbackHost()) {
    throw new Error('Not paired. Enter a pairing code from Settings on the Mac.');
  }
  const boot = await bootstrapAdmin();
  setToken(boot.token);
}

export function pairWithCode(code: string) {
  return api<{ token: string; role: DeviceRole; deviceId: string }>('/api/pair', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}

export function createPairCode(role: Exclude<DeviceRole, 'admin'>, label?: string) {
  return api<{ code: string; expiresAt: number }>('/api/pair/create', {
    method: 'POST',
    body: JSON.stringify({ role, label }),
  });
}

export function listDevices() {
  return api<
    {
      id: string;
      role: DeviceRole;
      label: string;
      createdAt: number;
      expiresAt: number | null;
      revokedAt: number | null;
    }[]
  >('/api/devices');
}

export function revokeDevice(id: string) {
  return api<{ ok: boolean }>(`/api/devices/${encodeURIComponent(id)}/revoke`, {
    method: 'POST',
    body: '{}',
  });
}

export function fetchState() {
  return api<StateSnapshot>('/api/state');
}

export function sendCommand(type: string, payload: Record<string, unknown> = {}, extra?: {
  confirmationToken?: string;
  expectedRevision?: number;
}) {
  return api<CommandResult>('/api/commands', {
    method: 'POST',
    body: JSON.stringify({
      commandId: newCommandId(),
      type,
      payload,
      confirmationToken: extra?.confirmationToken,
      expectedRevision: extra?.expectedRevision,
    }),
  });
}

export function fetchSettings() {
  return api<{
    lanMode: boolean;
    obsMock: boolean;
    obsConnected: boolean;
    obsScenes: string[];
    obsInputs: string[];
    sceneMappings: Record<string, string>;
    diyUrl: string;
    offerPrice: number;
    brand: { diyUrl: string; offerPrice: number };
    micInputName: string;
    dataDir: string;
    dbPath: string;
  }>('/api/settings');
}

export function fetchPendingCues() {
  return api<{
    sectionId: string | null;
    mode: string;
    cues: unknown[];
    alreadyApplied: boolean;
  }>('/api/cues/pending');
}

export function saveSettings(body: {
  sceneMappings?: Record<string, string>;
  micInputName?: string;
  diyUrl?: string;
  offerPrice?: number;
  brand?: { diyUrl: string; offerPrice: number };
}) {
  return api<{ ok: boolean }>('/api/settings', {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function testObs() {
  return api<{
    connected: boolean;
    stale: boolean;
    scenes: string[];
    inputs: string[];
    currentScene: string | null;
  }>('/api/settings/obs-test', { method: 'POST', body: '{}' });
}
