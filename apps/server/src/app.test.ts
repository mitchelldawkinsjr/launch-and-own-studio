import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import JSZip from 'jszip';
import { MockObsAdapter } from '@laos/obs-adapter';
import { buildApp, type AppContext } from './app.js';
import type { AppConfig } from './config.js';

function testConfig(dataDir: string): AppConfig {
  return {
    host: '127.0.0.1',
    port: 0,
    lanMode: false,
    dataDir,
    dbPath: join(dataDir, 'test.sqlite'),
    obsMock: true,
    obsHost: '127.0.0.1',
    obsPort: 4455,
    obsPassword: '',
    allowedHosts: ['127.0.0.1', 'localhost'],
  };
}

describe('server foundation', () => {
  let ctx: AppContext | undefined;
  let dataDir: string | undefined;

  afterEach(async () => {
    if (ctx) await ctx.close();
    if (dataDir) rmSync(dataDir, { recursive: true, force: true });
    ctx = undefined;
    dataDir = undefined;
  });

  it('serves health without secrets', async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'laos-'));
    ctx = await buildApp(testConfig(dataDir), { obs: new MockObsAdapter() });
    const res = await ctx.app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.ok).toBe(true);
    expect(JSON.stringify(body)).not.toMatch(/password|token|secret/i);
  });

  it('rejects unauthenticated state and commands', async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'laos-'));
    ctx = await buildApp(testConfig(dataDir), { obs: new MockObsAdapter() });
    const state = await ctx.app.inject({ method: 'GET', url: '/api/state' });
    expect(state.statusCode).toBe(401);
    const cmd = await ctx.app.inject({
      method: 'POST',
      url: '/api/commands',
      headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1' },
      payload: {
        commandId: randomUUID(),
        type: 'prompter.pause',
        payload: {},
      },
    });
    expect(cmd.statusCode).toBe(401);
  });

  it('exposes dataDir on settings and pending cues endpoint', async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'laos-'));
    ctx = await buildApp(testConfig(dataDir), { obs: new MockObsAdapter() });
    const boot = await ctx.app.inject({
      method: 'GET',
      url: '/api/bootstrap',
      headers: { host: '127.0.0.1' },
    });
    const token = (boot.json() as { token: string }).token;
    const settings = await ctx.app.inject({
      method: 'GET',
      url: '/api/settings',
      headers: { authorization: `Bearer ${token}`, host: '127.0.0.1' },
    });
    expect(settings.statusCode).toBe(200);
    expect(settings.json().dataDir).toBe(dataDir);
    expect(String(settings.json().dbPath)).toContain('test.sqlite');

    const pending = await ctx.app.inject({
      method: 'GET',
      url: '/api/cues/pending',
      headers: { authorization: `Bearer ${token}`, host: '127.0.0.1' },
    });
    expect(pending.statusCode).toBe(200);
    expect(pending.json()).toMatchObject({ cues: [], sectionId: null });
  });

  it('lists devices for admin without token hashes', async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'laos-'));
    ctx = await buildApp(testConfig(dataDir), { obs: new MockObsAdapter() });
    const boot = await ctx.app.inject({
      method: 'GET',
      url: '/api/bootstrap',
      headers: { host: '127.0.0.1' },
    });
    const token = (boot.json() as { token: string }).token;
    const list = await ctx.app.inject({
      method: 'GET',
      url: '/api/devices',
      headers: { authorization: `Bearer ${token}`, host: '127.0.0.1' },
    });
    expect(list.statusCode).toBe(200);
    const body = list.json() as { id: string; role: string; token_hash?: string }[];
    expect(body.length).toBeGreaterThan(0);
    expect(JSON.stringify(body)).not.toMatch(/token_hash|password|secret/i);
  });

  it('bootstraps admin, returns state, applies command, rejects unauthorized role', async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'laos-'));
    ctx = await buildApp(testConfig(dataDir), { obs: new MockObsAdapter() });

    const boot = await ctx.app.inject({
      method: 'GET',
      url: '/api/bootstrap',
      headers: { host: '127.0.0.1' },
    });
    expect(boot.statusCode).toBe(200);
    const { token } = boot.json() as { token: string };

    const state = await ctx.app.inject({
      method: 'GET',
      url: '/api/state',
      headers: { authorization: `Bearer ${token}`, host: '127.0.0.1' },
    });
    expect(state.statusCode).toBe(200);
    expect(state.json().obs.connected).toBe(true);

    const play = await ctx.app.inject({
      method: 'POST',
      url: '/api/commands',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        origin: 'http://127.0.0.1',
        host: '127.0.0.1',
      },
      payload: {
        commandId: randomUUID(),
        type: 'prompter.play',
        payload: {},
      },
    });
    expect(play.statusCode).toBe(200);
    expect(play.json().status).toBe('applied');
    expect(ctx.store.get().prompter.playing).toBe(true);

    // Pair a remote and ensure record.stop is rejected
    const create = await ctx.app.inject({
      method: 'POST',
      url: '/api/pair/create',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        origin: 'http://127.0.0.1',
        host: '127.0.0.1',
      },
      payload: { role: 'remote', label: 'Fire' },
    });
    expect(create.statusCode).toBe(200);
    const { code } = create.json() as { code: string };

    const pair = await ctx.app.inject({
      method: 'POST',
      url: '/api/pair',
      headers: {
        'content-type': 'application/json',
        origin: 'http://127.0.0.1',
        host: '127.0.0.1',
      },
      payload: { code },
    });
    expect(pair.statusCode).toBe(200);
    const remoteToken = (pair.json() as { token: string }).token;

    const denied = await ctx.app.inject({
      method: 'POST',
      url: '/api/commands',
      headers: {
        authorization: `Bearer ${remoteToken}`,
        'content-type': 'application/json',
        origin: 'http://127.0.0.1',
        host: '127.0.0.1',
      },
      payload: {
        commandId: randomUUID(),
        type: 'record.stop',
        payload: {},
      },
    });
    expect(denied.statusCode).toBe(400);
    expect(denied.json().status).toBe('rejected');
    expect(denied.json().errorCode).toBe('unauthorized');
  });

  it('requires confirmation for record.stop', async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'laos-'));
    ctx = await buildApp(testConfig(dataDir), { obs: new MockObsAdapter() });
    const boot = await ctx.app.inject({
      method: 'GET',
      url: '/api/bootstrap',
      headers: { host: '127.0.0.1' },
    });
    const token = (boot.json() as { token: string }).token;
    const auth = {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      origin: 'http://127.0.0.1',
      host: '127.0.0.1',
    };

    await ctx.app.inject({
      method: 'POST',
      url: '/api/commands',
      headers: auth,
      payload: { commandId: randomUUID(), type: 'record.start', payload: {} },
    });

    const stop1 = await ctx.app.inject({
      method: 'POST',
      url: '/api/commands',
      headers: auth,
      payload: { commandId: randomUUID(), type: 'record.stop', payload: {} },
    });
    expect(stop1.json().confirmationToken).toBeTruthy();
    expect(ctx.store.get().obs.recordingActive).toBe(true);

    const stop2 = await ctx.app.inject({
      method: 'POST',
      url: '/api/commands',
      headers: auth,
      payload: {
        commandId: randomUUID(),
        type: 'record.stop',
        payload: {},
        confirmationToken: stop1.json().confirmationToken,
      },
    });
    expect(stop2.json().status).toBe('applied');
    expect(ctx.store.get().obs.recordingActive).toBe(false);
  });

  it('imports ZIP via API, rejects unsafe archive, and exports roundtrip', async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'laos-'));
    ctx = await buildApp(testConfig(dataDir), { obs: new MockObsAdapter() });
    const boot = await ctx.app.inject({
      method: 'GET',
      url: '/api/bootstrap',
      headers: { host: '127.0.0.1' },
    });
    const token = (boot.json() as { token: string }).token;
    const auth = {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      origin: 'http://127.0.0.1',
      host: '127.0.0.1',
    };

    const episode = {
      schemaVersion: 1,
      id: 'zip-api-001',
      title: 'ZIP API',
      sections: [
        {
          id: 's1',
          title: 'One',
          mode: 'scripted',
          spokenText: 'Hi',
          notes: 'private',
          cues: [],
        },
      ],
    };
    const zip = new JSZip();
    zip.file('episode.json', JSON.stringify(episode));
    const zipBase64 = Buffer.from(await zip.generateAsync({ type: 'uint8array' })).toString('base64');

    const imported = await ctx.app.inject({
      method: 'POST',
      url: '/api/episodes/import',
      headers: auth,
      payload: { zipBase64 },
    });
    expect(imported.statusCode).toBe(200);
    expect(imported.json().id).toBe('zip-api-001');

    const exported = await ctx.app.inject({
      method: 'GET',
      url: '/api/episodes/zip-api-001/export?format=zip',
      headers: { authorization: `Bearer ${token}`, host: '127.0.0.1' },
    });
    expect(exported.statusCode).toBe(200);
    expect(exported.headers['content-type']).toMatch(/zip|octet-stream/);

    const bad = new JSZip();
    bad.file('../evil.json', '{}');
    bad.file('episode.json', JSON.stringify(episode));
    const badB64 = Buffer.from(await bad.generateAsync({ type: 'uint8array' })).toString('base64');
    const rejected = await ctx.app.inject({
      method: 'POST',
      url: '/api/episodes/import',
      headers: auth,
      payload: { zipBase64: badB64 },
    });
    expect(rejected.statusCode).toBeGreaterThanOrEqual(400);
  });

  it('serves public overlay without private notes and exports chapters for owned recording', async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'laos-'));
    ctx = await buildApp(testConfig(dataDir), { obs: new MockObsAdapter() });
    const boot = await ctx.app.inject({
      method: 'GET',
      url: '/api/bootstrap',
      headers: { host: '127.0.0.1' },
    });
    const token = (boot.json() as { token: string }).token;
    const auth = {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      origin: 'http://127.0.0.1',
      host: '127.0.0.1',
    };

    await ctx.app.inject({
      method: 'POST',
      url: '/api/commands',
      headers: auth,
      payload: {
        commandId: randomUUID(),
        type: 'overlay.show',
        payload: { overlay: 'cta', title: 'Try DIY', durationMs: 5000 },
      },
    });

    const overlay = await ctx.app.inject({
      method: 'GET',
      url: '/api/overlay/public',
      headers: { host: '127.0.0.1' },
    });
    expect(overlay.statusCode).toBe(200);
    const body = overlay.json() as Record<string, unknown>;
    expect(body.visible).toBe(true);
    expect(body.kind).toBe('cta');
    expect(JSON.stringify(body)).not.toMatch(/notes|password|token|Bearer/i);

    await ctx.app.inject({
      method: 'POST',
      url: '/api/commands',
      headers: auth,
      payload: { commandId: randomUUID(), type: 'record.start', payload: {} },
    });
    await new Promise((r) => setTimeout(r, 1100));
    await ctx.app.inject({
      method: 'POST',
      url: '/api/commands',
      headers: auth,
      payload: {
        commandId: randomUUID(),
        type: 'chapter.add',
        payload: { title: 'Demo beat' },
      },
    });

    const sessionId = ctx.db.getSetting('active_production_session_id');
    expect(sessionId).toBeTruthy();
    const chapters = await ctx.app.inject({
      method: 'GET',
      url: `/api/sessions/${sessionId}/chapters.txt`,
      headers: { authorization: `Bearer ${token}`, host: '127.0.0.1' },
    });
    expect(chapters.statusCode).toBe(200);
    expect(chapters.body).toContain('00:00 Intro');
    expect(chapters.body).toMatch(/Demo beat/);
  });

  it('persists brand settings and serves them on public overlay CTA', async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'laos-'));
    ctx = await buildApp(testConfig(dataDir), { obs: new MockObsAdapter() });
    const boot = await ctx.app.inject({
      method: 'GET',
      url: '/api/bootstrap',
      headers: { host: '127.0.0.1' },
    });
    const token = (boot.json() as { token: string }).token;
    const auth = {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      origin: 'http://127.0.0.1',
      host: '127.0.0.1',
    };

    const bad = await ctx.app.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: auth,
      payload: { diyUrl: 'javascript:alert(1)' },
    });
    expect(bad.statusCode).toBe(400);

    const saved = await ctx.app.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: auth,
      payload: { diyUrl: 'https://example.com/diy', offerPrice: 399 },
    });
    expect(saved.statusCode).toBe(200);

    const settings = await ctx.app.inject({
      method: 'GET',
      url: '/api/settings',
      headers: { authorization: `Bearer ${token}`, host: '127.0.0.1' },
    });
    expect(settings.json().diyUrl).toBe('https://example.com/diy');
    expect(settings.json().offerPrice).toBe(399);

    await ctx.app.inject({
      method: 'POST',
      url: '/api/commands',
      headers: auth,
      payload: {
        commandId: randomUUID(),
        type: 'overlay.show',
        payload: { overlay: 'cta', durationMs: 5000 },
      },
    });
    const overlay = await ctx.app.inject({
      method: 'GET',
      url: '/api/overlay/public',
      headers: { host: '127.0.0.1' },
    });
    expect(overlay.json().url).toBe('https://example.com/diy');
    expect(overlay.json().title).toContain('399');

    const create = await ctx.app.inject({
      method: 'POST',
      url: '/api/pair/create',
      headers: auth,
      payload: { role: 'remote', label: 'BrandProbe' },
    });
    const pair = await ctx.app.inject({
      method: 'POST',
      url: '/api/pair',
      headers: {
        'content-type': 'application/json',
        origin: 'http://127.0.0.1',
        host: '127.0.0.1',
      },
      payload: { code: (create.json() as { code: string }).code },
    });
    const remoteDenied = await ctx.app.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: {
        authorization: `Bearer ${(pair.json() as { token: string }).token}`,
        'content-type': 'application/json',
        origin: 'http://127.0.0.1',
        host: '127.0.0.1',
      },
      payload: { brand: { diyUrl: 'https://evil.example/', offerPrice: 1 } },
    });
    expect(remoteDenied.statusCode).toBe(403);

    for (const kind of ['lowerThird', 'cta', 'qr', 'subscribe'] as const) {
      const shown = await ctx.app.inject({
        method: 'POST',
        url: '/api/commands',
        headers: auth,
        payload: {
          commandId: randomUUID(),
          type: 'overlay.show',
          payload: { overlay: kind, durationMs: 10000 },
        },
      });
      expect(shown.json().status).toBe('applied');
      const pub = (
        await ctx.app.inject({
          method: 'GET',
          url: '/api/overlay/public',
          headers: { host: '127.0.0.1' },
        })
      ).json() as { kind: string; url?: string; title?: string };
      expect(pub.kind).toBe(kind);
      if (kind === 'cta' || kind === 'qr') {
        expect(pub.url).toBe('https://example.com/diy');
      }
    }
  });

  it('revoked device cannot issue commands', async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'laos-'));
    ctx = await buildApp(testConfig(dataDir), { obs: new MockObsAdapter() });
    const boot = await ctx.app.inject({
      method: 'GET',
      url: '/api/bootstrap',
      headers: { host: '127.0.0.1' },
    });
    const token = (boot.json() as { token: string }).token;
    const auth = {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      origin: 'http://127.0.0.1',
      host: '127.0.0.1',
    };

    const create = await ctx.app.inject({
      method: 'POST',
      url: '/api/pair/create',
      headers: auth,
      payload: { role: 'remote', label: 'Temp' },
    });
    const { code } = create.json() as { code: string };
    const pair = await ctx.app.inject({
      method: 'POST',
      url: '/api/pair',
      headers: {
        'content-type': 'application/json',
        origin: 'http://127.0.0.1',
        host: '127.0.0.1',
      },
      payload: { code },
    });
    const { token: remoteToken, deviceId } = pair.json() as {
      token: string;
      deviceId: string;
    };

    const revoked = await ctx.app.inject({
      method: 'POST',
      url: `/api/devices/${deviceId}/revoke`,
      headers: auth,
      payload: {},
    });
    expect(revoked.statusCode).toBe(200);

    const denied = await ctx.app.inject({
      method: 'POST',
      url: '/api/commands',
      headers: {
        authorization: `Bearer ${remoteToken}`,
        'content-type': 'application/json',
        origin: 'http://127.0.0.1',
        host: '127.0.0.1',
      },
      payload: {
        commandId: randomUUID(),
        type: 'prompter.pause',
        payload: {},
      },
    });
    expect(denied.statusCode).toBe(401);
  });
});
