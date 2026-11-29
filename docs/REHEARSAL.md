# Owner physical rehearsal — evidence template

Use this during the Mac / Chromebook / Fire rehearsal for issue **#5**. Agents fill automated rows only; **owner** fills hardware rows and decides whether to tag `v0.1.0`.

Do **not** publish a public stream. Use a disposable local recording.

## Environment (owner)

| Field | Value |
|---|---|
| Date | |
| Mac model / OS | |
| Node version (`node -v`) | |
| OBS Studio version | |
| OBS WebSocket enabled (host/port) | `127.0.0.1:4455` |
| Chromebook browser / version | |
| Fire 7 Silk version (or N/A) | |
| Other tablet/browser fallback | |
| Studio commit / tag | |
| `OBS_MOCK` | `false` |
| `LAN_MODE` | |

## Pre-flight (owner)

- [ ] Fresh clone, `nvm use`, `npm install`, `cp .env.example .env`, set `OBS_PASSWORD`, `npm run build && npm start`
- [ ] OBS 1920×1080 canvas; scenes mapped in `/settings`
- [ ] Window capture = **demo window only** (not 49" prompter)
- [ ] RØDECaster/PodMic mapped once in OBS (no duplicate global+scene USB input)
- [ ] Bootstrap admin on loopback (Mac only)
- [ ] Pair Chromebook via Settings → LAN pairing → code on Home (not loopback bootstrap)
- [ ] Pair Fire remote via `/remote/`

## Recording workflow (owner)

- [ ] OBS connect / disconnect reflects in Studio
- [ ] Scene switch (camera → demo → slides) from Studio
- [ ] Record start → pause → resume → stop (stop confirmation required)
- [ ] Mute toggle from Studio
- [ ] Disposable take recorded; audio sync acceptable
- [ ] Disconnect Studio while recording: OBS keeps recording (fallback)
- [ ] Reconnect Studio: state correct; no command replay; recording not auto-stopped

## Three screens (owner)

- [ ] `/prompter` on Mac / 49" — scroll, pause, WPM, section advance
- [ ] `/studio` on Chromebook — controls usable
- [ ] `/remote/` on Fire 7 Silk **or** documented fallback tablet
- [ ] Concurrent use for a short take; no unintended script advance

## Overlay / chapters (owner)

- [ ] OBS Browser Source → `http://127.0.0.1:3000/overlay` (1920×1080, transparent)
- [ ] CTA / QR visible; QR scans to expected DIY URL
- [ ] Overlay never shows private notes or tokens
- [ ] Chapter markers during owned recording; export `chapters.txt` usable

## Security (owner)

- [ ] Unauthenticated `/api/state` and commands rejected
- [ ] Revoked device cannot command
- [ ] Pairing code expires / wrong code rejected
- [ ] LAN mode only if intentional; no public Wi‑Fi / port-forward

## Stability (owner)

- [ ] ~30-minute session: no unintended advance; reconnect OK
- [ ] Optional: note ~100 Studio→state samples and OBS round-trip separately (spec local p95 &lt; 300 ms excluding OBS)

## Automated evidence (agent — attach CI / local)

| Suite | Result | Notes |
|---|---|---|
| `npm test` | | |
| `npm run typecheck` | | |
| `npm run test:e2e` | | mock only |
| Mock latency script (if run) | | not live OBS |

## Outcome (owner only)

- [ ] Fire 7 Silk: **pass** / **fail → fallback documented:** _______________
- [ ] Rehearsal failures / surprises:
- [ ] Explicit acceptance to tag `v0.1.0`: **yes / no** (date/signature)

See also: `docs/setup/README.md`, `docs/RELEASE_CHECKLIST.md`, `docs/TEST_REPORT.md`.
