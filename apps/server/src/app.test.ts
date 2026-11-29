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

  it('updates public CTA settings only as admin, validates inputs and preserves saved values', async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'laos-'));
    ctx = await buildApp(testConfig(dataDir), { obs: new MockObsAdapter() });
    const boot = await ctx.app.inject({ method: 'GET', url: '/api/bootstrap', headers: { host: '127.0.0.1' } });
    const auth = { authorization: 'Bearer ' + boot.json().token, host: '127.0.0.1', origin: 'http://127.0.0.1', 'content-type': 'application/json' };
    const valid = { brand: { diyUrl: 'https://example.com/start', offerPrice: 399 } };
    expect((await ctx.app.inject({ method:'PUT', url:'/api/settings', headers:auth, payload:valid })).statusCode).toBe(200);
    expect((await ctx.app.inject({ method:'GET', url:'/api/settings', headers:auth })).json().brand).toEqual(valid.brand);
    for (const brand of [{diyUrl:'javascript:alert(1)',offerPrice:399},{diyUrl:'https://user:pass@example.com',offerPrice:299},{diyUrl:'https://example.com',offerPrice:0},{diyUrl:'https://example.com',offerPrice:299.5}]) {
      expect((await ctx.app.inject({ method:'PUT', url:'/api/settings', headers:auth, payload:{brand} })).statusCode).toBe(400);
    }
    const created = await ctx.app.inject({method:'POST',url:'/api/pair/create',headers:auth,payload:{role:'remote',label:'Test'}});
    const paired = await ctx.app.inject({method:'POST',url:'/api/pair',headers:{host:'127.0.0.1',origin:'http://127.0.0.1'},payload:{code:created.json().code}});
    expect((await ctx.app.inject({method:'PUT',url:'/api/settings',headers:{...auth,authorization:'Bearer '+paired.json().token},payload:valid})).statusCode).toBe(403);
    for (const kind of ['lowerThird','cta','qr','subscribe']) {
      const shown = await ctx.app.inject({method:'POST',url:'/api/commands',headers:auth,payload:{commandId:randomUUID(),type:'overlay.show',payload:{overlay:kind,durationMs:10000}}});
      expect(shown.json().status).toBe('applied');
      const pub = (await ctx.app.inject({method:'GET',url:'/api/overlay/public',headers:{host:'127.0.0.1'}})).json();
      expect(pub.kind).toBe(kind);
      if (kind === 'cta') { expect(pub.title).toContain('$399'); expect(pub.url).toBe(valid.brand.diyUrl); }
      if (kind === 'qr') expect(pub.url).toBe(valid.brand.diyUrl);
    }
    expect((await ctx.app.inject({method:'GET',url:'/api/settings',headers:auth})).json().brand).toEqual(valid.brand);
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
