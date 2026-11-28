# Setup runbook (macOS)

## Requirements

- Node.js 24 (`.nvmrc`)
- OBS Studio with **WebSocket server** enabled (Tools → WebSocket Server Settings), loopback `127.0.0.1:4455`
- Optional: Chromebook (studio), Fire 7 (remote), 49" display (prompter)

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

Open `http://127.0.0.1:3000`. Bootstrap local admin (loopback only).

## OBS (owner)

1. Create 16:9 canvas **1920×1080**.
2. Create scenes matching defaults (or map in `/settings`): Starting Soon, Talking Head, Teaching, Live Demo + Camera, Full Demo, Slides, CTA, Outro.
3. Put OBS password in `.env` (`OBS_PASSWORD`). Never commit it.
4. Set `OBS_MOCK=false` for live control. Studio talks to OBS only from the Mac process.
5. Window capture: designate **demo window only**, not the ultrawide prompter.
6. Microphone: map RØDECaster/PodMic via OBS audio input once — do not duplicate the same USB input as global and scene sources.

## Devices

| Route | Device |
|---|---|
| `/studio` | Chromebook landscape |
| `/prompter` | Mac, top-center near camera |
| `/remote/` | Fire 7 Silk (ES5 + XHR polling) |
| `/overlay` | OBS Browser Source 1920×1080, transparent |
| `/settings` | Mac admin |

Trusted LAN: set `LAN_MODE=true`, bind host, create pairing codes from admin. Do not port-forward or use public Wi‑Fi.

## Emergency fallback

Close Studio. Control OBS and RØDECaster manually. Disconnecting Studio must not stop an active recording.

## Backup

Copy `DATA_DIR` (default `./data`) and any episode assets when idle. No cloud sync.
