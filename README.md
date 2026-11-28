# Launch & Own Studio

Local-first solo video production: OBS control center, synchronized teleprompter, Fire tablet remote and episode-driven cues for evergreen YouTube and Academy content.

**Status:** Tracks A–C merged (mock path). Track D docs/e2e in progress. **Owner hardware rehearsal required before v0.1.0.**

## Development

Read [AGENTS.md](AGENTS.md), [MVP specification](docs/MVP_SPEC.md) and [delivery plan](docs/DELIVERY.md). Claim an unclaimed, unblocked issue before coding.

Requires **Node.js 24** (see `.nvmrc`).

```bash
nvm use
npm install
npm test
npm run build
npm start
```

Open `http://127.0.0.1:3000` (home), `/studio` (Chromebook control), `/settings` (OBS mapping). Use **Bootstrap local admin** (or `GET /api/bootstrap` on loopback) to obtain a session token. Default bind is loopback; set `LAN_MODE=true` only on trusted private LAN. OBS credentials stay in `.env` on the Mac only — see `.env.example`. Set `OBS_MOCK=false` for live OBS WebSocket (owner Mac verification still required).

| Script | Purpose |
|---|---|
| `npm run dev` | Server with reload (mock OBS) |
| `npm start` | Production server from `dist` |
| `npm test` | Unit/integration tests |
| `npm run build` | Build contracts, adapter, server, web |
| `npm run typecheck` | TypeScript across workspaces |
| `npm run test:e2e` | Playwright mock smoke (Chromium) |

Demo mode uses the mock OBS adapter (`OBS_MOCK=true`). Set `OBS_MOCK=false` for live OBS on the Mac.

Setup: [docs/setup/README.md](docs/setup/README.md). Tests: [docs/TEST_REPORT.md](docs/TEST_REPORT.md). Release: [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md).

Upstream reuse decisions: [docs/adr/0001-reuse.md](docs/adr/0001-reuse.md) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Target setup

Mac hosts OBS and Studio; 49-inch monitor displays /prompter; Chromebook /studio; Fire 7 /remote. RØDECaster Pro and PodMic handle audio. No cloud dependency, no jailbreak. Keep OBS credentials on Mac only.

First release: v0.1.0. See issues for current progress. Do not use on real recordings until the acceptance rehearsal passes.
