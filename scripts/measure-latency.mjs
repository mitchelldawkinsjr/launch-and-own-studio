#!/usr/bin/env node
/**
 * Mock-only local command latency samples (spec: p95 < 300 ms excluding OBS).
 * Not a live OBS measurement. Physical OBS round-trips remain an owner gate.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
const SAMPLES = 100;
const dataDir = mkdtempSync(join(tmpdir(), 'laos-latency-'));

async function main() {
  const { MockObsAdapter } = await import('../packages/obs-adapter/dist/index.js');
  const { buildApp } = await import('../apps/server/dist/app.js');

  const ctx = await buildApp(
    {
      host: '127.0.0.1',
      port: 0,
      lanMode: false,
      dataDir,
      dbPath: join(dataDir, 'latency.sqlite'),
      obsMock: true,
      obsHost: '127.0.0.1',
      obsPort: 4455,
      obsPassword: '',
      allowedHosts: ['127.0.0.1', 'localhost'],
    },
    { obs: new MockObsAdapter() },
  );

  const boot = await ctx.app.inject({
    method: 'GET',
    url: '/api/bootstrap',
    headers: { host: '127.0.0.1' },
  });
  const token = boot.json().token;
  const headers = {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    origin: 'http://127.0.0.1',
    host: '127.0.0.1',
  };

  const times = [];
  for (let i = 0; i < SAMPLES; i++) {
    const type = i % 2 === 0 ? 'prompter.pause' : 'prompter.play';
    const t0 = performance.now();
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/commands',
      headers,
      payload: { commandId: randomUUID(), type, payload: {} },
    });
    const t1 = performance.now();
    if (res.statusCode !== 200 || res.json().status !== 'applied') {
      throw new Error(`sample ${i} failed: ${res.statusCode} ${res.body}`);
    }
    times.push(t1 - t0);
  }

  times.sort((a, b) => a - b);
  const pct = (p) => times[Math.min(times.length - 1, Math.ceil((p / 100) * times.length) - 1)];
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  const report = {
    samples: SAMPLES,
    mode: 'mock-obs inject (no network, no live OBS)',
    meanMs: Number(mean.toFixed(2)),
    p50Ms: Number(pct(50).toFixed(2)),
    p95Ms: Number(pct(95).toFixed(2)),
    p99Ms: Number(pct(99).toFixed(2)),
    maxMs: Number(times[times.length - 1].toFixed(2)),
    targetP95Ms: 300,
    pass: pct(95) < 300,
  };
  console.log(JSON.stringify(report, null, 2));

  await ctx.close();
  rmSync(dataDir, { recursive: true, force: true });
  if (!report.pass) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  try {
    rmSync(dataDir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
  process.exit(1);
});
