import type { CommandResult, StateSnapshot } from '@laos/contracts';

const TOKEN_KEY = 'laos_token';

export function getToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else sessionStorage.removeItem(TOKEN_KEY);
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
      commandId: crypto.randomUUID(),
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
  }>('/api/settings');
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
