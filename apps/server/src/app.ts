import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { Server as SocketServer } from 'socket.io';
import { DeviceRoleSchema, type DeviceRole, type ObsAdapter } from '@laos/contracts';
import { MockObsAdapter } from '@laos/obs-adapter';
import type { AppConfig } from './config.js';
import { openDatabase, type Db } from './db.js';
import { PairingService } from './pairing.js';
import { StateStore } from './state-store.js';
import { CommandDispatcher } from './dispatcher.js';
import {
  extractBearerOrCookie,
  hostAllowed,
  isLoopbackIp,
  originAllowed,
  PairAttemptLimiter,
} from './security.js';
import {
  exportZipBuffer,
  getEpisode,
  importSampleEpisode,
  importZipBuffer,
  listEpisodes,
  saveEpisode,
} from './episodes.js';
import { parseEpisodeJson } from '@laos/episode';
import {
  DEFAULT_DIY_URL,
  DEFAULT_OFFER_PRICE,
  isOverlayExpired,
  toPublicOverlay,
  validateBrandUrl,
  validateOfferPrice,
} from '@laos/overlay';
import { formatChaptersTxt, listChapterMarkers } from './sessions.js';

const SESSION_COOKIE = 'laos_session';

export interface AppContext {
  app: FastifyInstance;
  db: Db;
  store: StateStore;
  obs: ObsAdapter;
  pairing: PairingService;
  dispatcher: CommandDispatcher;
  adminBootstrap: { token: string; deviceId: string };
  io?: SocketServer;
  close: () => Promise<void>;
}

export async function buildApp(config: AppConfig, options?: { obs?: ObsAdapter }): Promise<AppContext> {
  const db = openDatabase(config.dbPath);
  const store = new StateStore();
  store.resetTransient();

  const obs: ObsAdapter = options?.obs ?? new MockObsAdapter();
  await obs.connect();
  store.applyObsSnapshot(obs.getSnapshot());
  obs.onEvent((event) => {
    if (event.type === 'snapshot') {
      store.applyObsSnapshot(event.snapshot);
    }
  });

  const pairing = new PairingService(db);
  const adminBootstrap = pairing.ensureLocalAdmin();
  const dispatcher = new CommandDispatcher(store, obs, db);
  const pairLimiter = new PairAttemptLimiter();

  // Keep server-side cursor materialization while playing (end-of-section pause).
  const cursorTimer = setInterval(() => {
    if (store.get().prompter.playing) {
      dispatcher.materializeCursor();
    }
  }, 250);

  // Spec ZIP max 25 MiB compressed; base64 JSON wrapper needs ~4/3 overhead → 36 MiB.
  const app = Fastify({
    logger: false,
    bodyLimit: 36 * 1024 * 1024,
  });
  await app.register(cookie);

  const here = dirname(fileURLToPath(import.meta.url));
  const staticRoot = [
    join(here, '../../web/dist'),
    join(here, '../../../apps/web/dist'),
    join(here, 'static'),
    join(here, '../static'),
  ].find((p) => existsSync(join(p, 'index.html')));
  if (staticRoot) {
    await app.register(fastifyStatic, {
      root: staticRoot,
      prefix: '/',
      wildcard: false,
    });
  }
  const remoteRoot = [
    join(here, 'remote'),
    join(here, '../remote'),
    join(here, '../../remote'),
  ].find((p) => existsSync(join(p, 'index.html')));
  if (remoteRoot) {
    await app.register(fastifyStatic, {
      root: remoteRoot,
      prefix: '/remote/',
      decorateReply: false,
    });
  }

  app.addHook('onRequest', async (request, reply) => {
    if (!hostAllowed(request.headers.host, config)) {
      return reply.code(400).send({ error: 'invalid_host' });
    }
  });

  function requireAuth(roles?: DeviceRole[]) {
    return async (request: Parameters<typeof extractBearerOrCookie>[0], reply: { code: (n: number) => { send: (b: unknown) => unknown } }) => {
      const method = (request as { method?: string }).method ?? 'GET';
      if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
        const origin = (request.headers as { origin?: string }).origin;
        const host = (request.headers as { host?: string }).host ?? '';
        if (!originAllowed(origin, config, host)) {
          return reply.code(403).send({ error: 'invalid_origin' });
        }
      }
      const token = extractBearerOrCookie(request as never);
      if (!token) {
        return reply.code(401).send({ error: 'unauthorized' });
      }
      const device = db.findDeviceByToken(token);
      if (!device) {
        return reply.code(401).send({ error: 'unauthorized' });
      }
      if (roles && !roles.includes(device.role) && device.role !== 'admin') {
        return reply.code(403).send({ error: 'forbidden' });
      }
      (request as { device?: typeof device }).device = device;
    };
  }

  app.get('/api/health', async () => ({
    ok: true,
    revision: store.get().revision,
    obsConnected: store.get().obs.connected,
    lanMode: config.lanMode,
  }));

  /** Dev/bootstrap: loopback Host + client IP only. */
  app.get('/api/bootstrap', async (request, reply) => {
    if (!hostAllowed(request.headers.host, config)) {
      return reply.code(400).send({ error: 'invalid_host' });
    }
    const host = request.headers.host?.split(':')[0];
    if (host !== '127.0.0.1' && host !== 'localhost') {
      return reply.code(403).send({ error: 'loopback_only' });
    }
    if (!isLoopbackIp(request.ip) && !isLoopbackIp(request.socket.remoteAddress)) {
      return reply.code(403).send({ error: 'loopback_ip_only' });
    }
    return {
      deviceId: adminBootstrap.deviceId,
      token: adminBootstrap.token,
      role: 'admin' as const,
      note: 'Loopback admin bootstrap for local setup. Store securely; not logged.',
    };
  });

  app.post('/api/pair', async (request, reply) => {
    if (!originAllowed(request.headers.origin, config, request.headers.host ?? '')) {
      return reply.code(403).send({ error: 'invalid_origin' });
    }
    const ip = request.ip || request.socket.remoteAddress || 'unknown';
    if (!pairLimiter.allow(ip)) {
      return reply.code(429).send({ error: 'rate_limited' });
    }
    const body = request.body as { code?: string };
    if (!body?.code || typeof body.code !== 'string') {
      return reply.code(400).send({ error: 'code_required' });
    }
    const result = pairing.redeem(body.code.trim());
    if (!result) {
      return reply.code(401).send({ error: 'invalid_code' });
    }
    reply.setCookie(SESSION_COOKIE, result.token, {
      path: '/',
      httpOnly: true,
      sameSite: 'strict',
      secure: false,
    });
    return { deviceId: result.deviceId, role: result.role, token: result.token };
  });

  app.post('/api/pair/create', { preHandler: requireAuth(['admin']) }, async (request, reply) => {
    const body = request.body as { role?: string; label?: string };
    const roleParsed = DeviceRoleSchema.safeParse(body?.role);
    if (!roleParsed.success || roleParsed.data === 'admin') {
      return reply.code(400).send({ error: 'invalid_role' });
    }
    try {
      const created = pairing.createCode(roleParsed.data, body?.label ?? roleParsed.data);
      return created;
    } catch (err) {
      return reply.code(400).send({
        error: 'pair_create_failed',
        message: err instanceof Error ? err.message : 'failed',
      });
    }
  });

  app.post('/api/logout', { preHandler: requireAuth() }, async (request, reply) => {
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/state', { preHandler: requireAuth() }, async (request, reply) => {
    const device = (request as { device?: { role: DeviceRole } }).device;
    if (device?.role === 'overlay') {
      const snap = store.get();
      return {
        revision: snap.revision,
        overlay: snap.overlay,
        serverTimeMs: snap.serverTimeMs,
      };
    }
    return store.get();
  });

  app.post('/api/commands', { preHandler: requireAuth() }, async (request, reply) => {
    const device = (request as { device?: { id: string; role: DeviceRole } }).device!;
    const result = await dispatcher.dispatch({
      deviceId: device.id,
      role: device.role,
      raw: request.body,
    });
    const status = result.status === 'rejected' ? 400 : 200;
    return reply.code(status).send(result);
  });

  app.get('/api/settings', { preHandler: requireAuth(['admin', 'studio']) }, async () => ({
    lanMode: config.lanMode,
    obsMock: config.obsMock,
    obsConnected: store.get().obs.connected,
    obsScenes: store.get().obs.scenes,
    obsInputs: Object.keys(store.get().obs.inputMute),
    sceneMappings: Object.fromEntries(
      (
        db.raw.prepare(`SELECT key, obs_scene_name FROM scene_mappings`).all() as unknown as {
          key: string;
          obs_scene_name: string;
        }[]
      ).map((r) => [r.key, r.obs_scene_name]),
    ),
    diyUrl: validateBrandUrl(db.getSetting('diy_url')) ?? DEFAULT_DIY_URL,
    offerPrice: validateOfferPrice(Number(db.getSetting('offer_price'))) ?? DEFAULT_OFFER_PRICE,
    brand: {
      diyUrl: validateBrandUrl(db.getSetting('diy_url')) ?? DEFAULT_DIY_URL,
      offerPrice: validateOfferPrice(Number(db.getSetting('offer_price'))) ?? DEFAULT_OFFER_PRICE,
    },
    micInputName: db.getSetting('mic_input_name') ?? '',
    dataDir: config.dataDir,
    dbPath: config.dbPath,
  }));

  app.get('/api/cues/pending', { preHandler: requireAuth(['admin', 'studio']) }, async () =>
    dispatcher.peekPendingCues(),
  );

  app.put('/api/settings', { preHandler: requireAuth(['admin']) }, async (request, reply) => {
    const body = request.body as {
      sceneMappings?: Record<string, string>;
      micInputName?: string;
      diyUrl?: unknown;
      offerPrice?: unknown;
      brand?: { diyUrl?: unknown; offerPrice?: unknown };
    };
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return reply.code(400).send({ error: 'invalid_settings' });
    }
    if (body.sceneMappings) {
      for (const [key, name] of Object.entries(body.sceneMappings)) {
        if (typeof name !== 'string' || name.length > 200) {
          return reply.code(400).send({ error: 'invalid_mapping' });
        }
        db.raw
          .prepare(
            `INSERT INTO scene_mappings (key, obs_scene_name) VALUES (?, ?)
             ON CONFLICT(key) DO UPDATE SET obs_scene_name = excluded.obs_scene_name`,
          )
          .run(key, name);
      }
    }
    if (body.micInputName != null) {
      if (typeof body.micInputName !== 'string' || body.micInputName.length > 200) {
        return reply.code(400).send({ error: 'invalid_mic' });
      }
      db.putSetting('mic_input_name', body.micInputName);
    }
    const brandInput =
      body.brand && typeof body.brand === 'object' && !Array.isArray(body.brand)
        ? body.brand
        : body.diyUrl != null || body.offerPrice != null
          ? { diyUrl: body.diyUrl, offerPrice: body.offerPrice }
          : null;
    if (brandInput) {
      const diyUrl =
        brandInput.diyUrl !== undefined
          ? validateBrandUrl(brandInput.diyUrl)
          : validateBrandUrl(db.getSetting('diy_url')) ?? DEFAULT_DIY_URL;
      const offerPrice =
        brandInput.offerPrice !== undefined
          ? validateOfferPrice(brandInput.offerPrice)
          : validateOfferPrice(Number(db.getSetting('offer_price'))) ?? DEFAULT_OFFER_PRICE;
      if (diyUrl === null || offerPrice === null) {
        return reply.code(400).send({
          error: 'invalid_brand',
          message:
            'Use an HTTP(S) URL without credentials (max 512 characters) and a whole-dollar price from 1 to 100000.',
        });
      }
      db.putSetting('diy_url', diyUrl);
      db.putSetting('offer_price', String(offerPrice));
    }
    return { ok: true };
  });

  app.post('/api/settings/obs-test', { preHandler: requireAuth(['admin']) }, async () => {
    const snap = obs.getSnapshot();
    return {
      connected: snap.connected,
      stale: snap.stale,
      scenes: snap.scenes,
      inputs: snap.inputs,
      currentScene: snap.currentScene,
      recordingActive: snap.recordingActive,
    };
  });

  app.get('/api/devices', { preHandler: requireAuth(['admin']) }, async () =>
    db.listDevices().map((d) => ({
      id: d.id,
      role: d.role,
      label: d.label,
      createdAt: d.created_at,
      expiresAt: d.expires_at,
      revokedAt: d.revoked_at,
    })),
  );

  app.post('/api/devices/:id/revoke', { preHandler: requireAuth(['admin']) }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const ok = db.revokeDevice(id);
    if (!ok) return reply.code(404).send({ error: 'not_found' });
    return { ok: true };
  });

  app.get('/api/episodes', { preHandler: requireAuth() }, async () => listEpisodes(db));

  app.get('/api/episodes/:id', { preHandler: requireAuth() }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const ep = getEpisode(db, id);
    if (!ep) return reply.code(404).send({ error: 'not_found' });
    return ep;
  });

  app.post('/api/episodes', { preHandler: requireAuth(['admin', 'studio']) }, async (request, reply) => {
    try {
      const episode = parseEpisodeJson(request.body);
      if (store.get().obs.recordingActive) {
        return reply.code(409).send({ error: 'recording_active' });
      }
      saveEpisode(db, episode);
      return episode;
    } catch (err) {
      return reply.code(400).send({
        error: 'invalid_episode',
        message: err instanceof Error ? err.message : 'invalid',
      });
    }
  });

  app.post('/api/episodes/sample', { preHandler: requireAuth(['admin', 'studio']) }, async (_request, reply) => {
    if (store.get().obs.recordingActive) {
      return reply.code(409).send({ error: 'recording_active' });
    }
    return importSampleEpisode(db);
  });

  app.post('/api/episodes/import', { preHandler: requireAuth(['admin', 'studio']) }, async (request, reply) => {
    if (store.get().obs.recordingActive) {
      return reply.code(409).send({ error: 'recording_active' });
    }
    const body = request.body;
    if (!(body instanceof Uint8Array) && !Buffer.isBuffer(body)) {
      const as = body as { zipBase64?: string };
      if (!as?.zipBase64) return reply.code(400).send({ error: 'zip_required' });
      try {
        const buf = Buffer.from(as.zipBase64, 'base64');
        const ep = await importZipBuffer(db, buf, config.dataDir);
        return ep;
      } catch (err) {
        return reply.code(400).send({
          error: 'import_failed',
          message: err instanceof Error ? err.message : 'failed',
        });
      }
    }
    try {
      const ep = await importZipBuffer(db, new Uint8Array(body as Buffer), config.dataDir);
      return ep;
    } catch (err) {
      return reply.code(400).send({
        error: 'import_failed',
        message: err instanceof Error ? err.message : 'failed',
      });
    }
  });

  app.get('/api/episodes/:id/export', { preHandler: requireAuth() }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const format = (request.query as { format?: string }).format ?? 'json';
    if (format === 'zip') {
      const zip = await exportZipBuffer(db, id);
      if (!zip) return reply.code(404).send({ error: 'not_found' });
      return reply
        .header('content-type', 'application/zip')
        .header('content-disposition', `attachment; filename="${id}.zip"`)
        .send(Buffer.from(zip));
    }
    const ep = getEpisode(db, id);
    if (!ep) return reply.code(404).send({ error: 'not_found' });
    return ep;
  });

  /** Read-only public overlay — loopback only (OBS on Mac). */
  app.get('/api/overlay/public', async (request, reply) => {
    const host = request.headers.host?.split(':')[0];
    if (host !== '127.0.0.1' && host !== 'localhost') {
      return reply.code(403).send({ error: 'loopback_only' });
    }
    if (!isLoopbackIp(request.ip) && !isLoopbackIp(request.socket.remoteAddress)) {
      return reply.code(403).send({ error: 'loopback_ip_only' });
    }
    const snap = store.get();
    if (isOverlayExpired(snap.overlay)) {
      store.update((d) => {
        d.overlay.visible = false;
        d.overlay.kind = null;
        d.overlay.payload = null;
        d.overlay.expiresAt = null;
      });
    }
    const diy = db.getSetting('diy_url') ?? undefined;
    const price = Number(db.getSetting('offer_price') ?? 299);
    return toPublicOverlay(store.get().overlay, store.get().revision, {
      diyUrl: diy,
      offerPrice: price,
    });
  });

  app.get('/api/sessions/:id/chapters.txt', { preHandler: requireAuth() }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const text = formatChaptersTxt(listChapterMarkers(db, id));
    return reply.type('text/plain; charset=utf-8').send(text);
  });

  // Overlay auto-hide ticker
  const overlayTimer = setInterval(() => {
    const snap = store.get();
    if (isOverlayExpired(snap.overlay)) {
      store.update((d) => {
        d.overlay.visible = false;
        d.overlay.kind = null;
        d.overlay.payload = null;
        d.overlay.expiresAt = null;
      });
    }
  }, 500);

  // Seed default scene mappings once
  for (const [key, name] of Object.entries({
    starting: 'Starting Soon',
    camera: 'Talking Head',
    teaching: 'Teaching',
    demo: 'Live Demo + Camera',
    demoFull: 'Full Demo',
    slides: 'Slides',
    cta: 'CTA',
    outro: 'Outro',
  })) {
    db.raw
      .prepare(
        `INSERT OR IGNORE INTO scene_mappings (key, obs_scene_name) VALUES (?, ?)`,
      )
      .run(key, name);
  }

  // SPA fallback for React routes (after API routes)
  if (staticRoot) {
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api') || request.url.startsWith('/socket.io')) {
        return reply.code(404).send({ error: 'not_found' });
      }
      return reply.sendFile('index.html');
    });
  }

  return {
    app,
    db,
    store,
    obs,
    pairing,
    dispatcher,
    adminBootstrap,
    close: async () => {
      clearInterval(cursorTimer);
      clearInterval(overlayTimer);
      await obs.disconnect();
      await app.close();
      db.close();
    },
  };
}

export async function attachSocket(ctx: AppContext, config: AppConfig): Promise<SocketServer> {
  const io = new SocketServer(ctx.app.server, {
    path: '/socket.io',
    cors: { origin: false },
  });

  io.use((socket, next) => {
    const host = socket.handshake.headers.host;
    if (!hostAllowed(host, config)) {
      return next(new Error('invalid_host'));
    }
    const origin = socket.handshake.headers.origin;
    if (!originAllowed(origin, config, host ?? '')) {
      return next(new Error('invalid_origin'));
    }
    const token =
      (socket.handshake.auth as { token?: string })?.token ||
      extractCookie(socket.handshake.headers.cookie, SESSION_COOKIE);
    if (!token) return next(new Error('unauthorized'));
    const device = ctx.db.findDeviceByToken(token);
    if (!device) return next(new Error('unauthorized'));
    (socket.data as { deviceId: string; role: DeviceRole }).deviceId = device.id;
    (socket.data as { deviceId: string; role: DeviceRole }).role = device.role;
    next();
  });

  io.on('connection', (socket) => {
    socket.emit('state:snapshot', ctx.store.get());
    const unsub = ctx.store.subscribe((snap) => {
      socket.emit('state:snapshot', snap);
    });
    socket.on('command:submit', async (raw, ack) => {
      const data = socket.data as { deviceId: string; role: DeviceRole };
      const result = await ctx.dispatcher.dispatch({
        deviceId: data.deviceId,
        role: data.role,
        raw,
      });
      socket.emit('command:result', result);
      if (typeof ack === 'function') ack(result);
    });
    socket.on('disconnect', () => unsub());
  });

  ctx.io = io;
  return io;
}

function extractCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

export function newCommandId(): string {
  return randomUUID();
}
