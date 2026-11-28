# Test report — Launch & Own Studio

Date: 2026-11-28  
Agent: Composer (Cursor Auto)  
Node: 24.21.0 (local + CI)

## Automated results (exact)

| Suite | Result |
|---|---|
| `@laos/contracts` | 6 passed |
| `@laos/obs-adapter` | 5 passed |
| `@laos/prompter-engine` | 2 passed |
| `@laos/episode` | 3 passed |
| `@laos/cue-engine` | 2 passed |
| `@laos/overlay` | 2 passed |
| `@laos/server` | 6 passed |
| **Total unit/integration** | **26 passed** |
| `npm run build` | passed |
| `npm run typecheck` | passed |
| CI (Tracks A–C PRs) | green on merge |
| Playwright `npm run test:e2e` | **2 passed** (health/auth + bootstrap home) |

Smoke (Track A): `/api/health` OK; unauthenticated `/api/state` → 401; bootstrap → authenticated state; `prompter.play` → applied.

## Spec targets not measured here

- p95 &lt; 300 ms local command latency (100 samples) — **not measured**
- 30-minute session stability — **not measured**
- Real OBS round-trip latency — **not measured**

## Hardware / physical (owner gate — unverified by agents)

| Item | Status |
|---|---|
| Mac M1 Max + OBS WebSocket v5 live | **Outstanding** |
| 49" prompter display | **Outstanding** |
| Chromebook `/studio` touch | **Outstanding** |
| Fire 7 Silk `/remote/` | **Outstanding** — do not claim Fire support until tested; fallback: other tablet browser |
| Disposable recording + audio sync | **Outstanding** |
| QR scan on overlay | **Outstanding** |
| Reconnect while recording continues | **Outstanding** |

Agents must not equate mock OBS tests with physical acceptance.
