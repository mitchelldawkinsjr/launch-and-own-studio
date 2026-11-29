# Setup runbook (macOS)

## Requirements

- Node.js 24 (`.nvmrc`)
- OBS Studio with **WebSocket server** enabled (Tools → WebSocket Server Settings), loopback `127.0.0.1:4455`
- Optional: Chromebook (studio), Fire 7 (remote), 49" display (prompter)

Physical acceptance uses [`docs/REHEARSAL.md`](../REHEARSAL.md). Do not tag `v0.1.0` until the owner checklist there is complete.

## Install

```bash
git clone https://github.com/mitchelldawkinsjr/launch-and-own-studio.git
cd launch-and-own-studio
nvm use
npm install
cp .env.example .env
npm run build
npm start
```

Open `http://127.0.0.1:3000`. Bootstrap local admin (loopback only). Keep `OBS_MOCK=true` until OBS is ready; then set `OBS_MOCK=false` and restart.

## OBS (owner)

1. Create 16:9 canvas **1920×1080** (not ultrawide).
2. Create scenes matching defaults (or map in `/settings`): Starting Soon, Talking Head, Teaching, Live Demo + Camera, Full Demo, Slides, CTA, Outro.
3. Put OBS password in `.env` (`OBS_PASSWORD`). Never commit it.
4. Set `OBS_MOCK=false` for live control. Studio talks to OBS only from the Mac process.
5. Window capture: designate **demo window only**, not the ultrawide prompter or Studio UI.
6. Microphone: map RØDECaster/PodMic via OBS audio input once — do not duplicate the same USB input as global and scene sources.
7. Overlay: add Browser Source → `http://127.0.0.1:3000/overlay`, width 1920, height 1080, **transparent** background. Control-room only; not a public stream.

## Devices

| Route | Device |
|---|---|
| `/studio` | Chromebook landscape |
| `/prompter` | Mac, top-center near camera / 49" |
| `/remote/` | Fire 7 Silk (ES5 + XHR polling) — verify on device; if unsupported, use another tablet and note fallback in `REHEARSAL.md` |
| `/overlay` | OBS Browser Source 1920×1080, transparent |
| `/settings` | Mac admin |
| `/episodes` | Mac admin — scripts, cues, JSON/ZIP packages |

Trusted LAN: set `LAN_MODE=true`, bind host, create pairing codes from **Settings → LAN pairing** on the Mac. On Chromebook open the Studio URL (LAN IP) and enter the six-digit code on Home (admin bootstrap is loopback-only). Fire remote still pairs from `/remote/`. Revoke lost devices from Settings. Do not port-forward or use public Wi‑Fi.

## Emergency fallback

Close Studio. Control OBS and RØDECaster manually. Disconnecting Studio must not stop an active recording. Studio must not auto-start recording on connect or replay queued commands after reconnect.

## Backup

Copy `DATA_DIR` (default `./data`) and any episode assets when idle. No cloud sync.

## Automated checks (agents / CI)

```bash
npm test
npm run typecheck
npm run test:e2e
npm run measure:latency   # mock local command p95; not live OBS
```
