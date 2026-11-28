# Test report — Launch & Own Studio

Date: 2026-11-28 (updated after #5 rehearsal-prep)  
Agent: Composer (Cursor Auto)  
Node: 24.21.0 (local + CI)  
Main head at report time: see latest merge on `main`

## Automated results (exact, post-merge)

| Suite | Result |
|---|---|
| `@laos/contracts` | 6 passed |
| `@laos/obs-adapter` | 5 passed |
| `@laos/prompter-engine` | 3 passed (includes `displayCursor`) |
| `@laos/episode` | 4 passed (ZIP magic/roundtrip) |
| `@laos/cue-engine` | 3 passed (peek/dedupe) |
| `@laos/overlay` | 2 passed |
| `@laos/server` | **10 passed** (auth, ZIP import, overlay public, chapters, revoke) |
| `apps/remote` (`node --test`) | **3 passed** |
| **Unit/integration + remote** | **36 passed** |
| `npm run build` / `typecheck` | passed |
| Playwright `npm run test:e2e` | **6 passed** (smoke + transparent QR overlay) |
| `npm run measure:latency` | mock inject: p95 **4.87 ms** / 100 samples (pass &lt; 300); **not live OBS** |

## Merged software tracks

- A–D software scaffolds (#6–#9)
- #12 server gaps (#14) + ZIP body limit (#17)
- Legacy remote (#11) + prompter render (#13)
- Episode library/editor UI (#15)
- #5 agent prep: `docs/REHEARSAL.md`, setup polish, expanded mock coverage (#21)
- Transparent OBS overlay + local QR (#20)

## Spec targets not measured here

- p95 &lt; 300 ms local command latency (100 samples) — measured via **mock inject** only (`npm run measure:latency`); live network/OBS excluded
- 30-minute session stability — **not measured** (owner)
- Real OBS round-trip latency — **not measured** (owner)

## Hardware / physical (owner gate — unverified by agents)

| Item | Status |
|---|---|
| Mac M1 Max + OBS WebSocket v5 live | **Outstanding** |
| 49" prompter display | **Outstanding** |
| Chromebook `/studio` touch | **Outstanding** |
| Fire 7 Silk `/remote/` | **Outstanding** — do not claim Fire support until tested; fallback: other tablet browser |
| iPad Mini 2 / iOS 12 Safari remote | **Outstanding** |
| Disposable recording + audio sync | **Outstanding** |
| QR scan on overlay | **Outstanding** |
| Reconnect while recording continues | **Outstanding** |

Agents must not equate mock OBS tests with physical acceptance. Do not tag `v0.1.0` without owner sign-off on `docs/RELEASE_CHECKLIST.md`.
