# Launch & Own Studio — MVP technical specification

Version: 0.1.0 proposal | 2026-11-28

## 1. Goal and non-goals
Deliver a local-first solo video production application for evergreen YouTube tutorials and Academy lessons. A presenter loads an episode, reads the prompter on a 49-inch ultrawide, operates OBS on a 15.1-inch Chromebook, and advances the script using a Fire 7. A RØDECaster Pro and XLR PodMic handle audio independently. Mac M1 Max hosts OBS and Studio. The product must work without cloud accounts or internet after dependencies are installed.

Non-goals: replacing OBS, custom video encoding, live video preview on tablets, custom RØDECaster driver, AI script generation in-app, voice tracking, multi-user collaboration, arbitrary macros/shell commands, full drag-and-drop deck editor, streaming start/stop automation, Electron packaging, cloud sync, and public internet access. Support manual streaming control in OBS itself. Keep future extensibility but do not implement deferred features.

## 2. Reuse strategy and license gate
- Install [obs-websocket-js](https://github.com/obs-websocket-community-projects/obs-websocket-js) v5 (MIT); use [OBS WebSocket protocol](https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md) as the contract.
- Evaluate [Eyevinn/teleprompter](https://github.com/Eyevinn/teleprompter) (Apache-2.0) for scroll math, controller/display state patterns and accessibility. Prefer extracting small compatible modules over adopting its entire server. Preserve license, attribution, NOTICE if applicable, and mark modifications.
- Evaluate [BarrassDev/openDeck](https://github.com/BarrassDev/openDeck) (README states MIT) for control surfaces and feedback. Its documented build is Windows-oriented; do not inherit its desktop stack. Verify actual license file and dependency provenance before copying any code. If absent/unclear, implement independently.
- [Niek/obs-web](https://github.com/Niek/obs-web) (GPL-3.0) and [Bitfocus Companion OBS module](https://github.com/bitfocus/companion-module-obs-studio) are behavior/protocol references only; no code copying without explicit license review. Companion may remain a separate fallback tool.
- [manifestinteractive/teleprompter](https://github.com/manifestinteractive/teleprompter) for UX ideas. [react-grid-layout](https://github.com/react-grid-layout/react-grid-layout) is deferred until layout customization is needed.
- No source code has been audited, vendored or executed yet. Gate implementation on pinned commit SHAs, license review and a small OBS/teleprompter spike. Record dependencies and provenance in THIRD_PARTY_NOTICES.md and docs/adr/0001-reuse.md. Prefer independent implementations if adaptation is more expensive than a small new module.

## 3. Stack and topology
Node.js 24 LTS on macOS ARM64, npm workspaces, TypeScript, Fastify with @fastify/static, React/Vite for modern interfaces, Socket.IO for live state, SQLite (choose a Node 24 ARM64 compatible driver after install smoke test; prefer built-in node:sqlite if appropriate), Zod schemas, Lucide icons, react-markdown with raw HTML disabled, qrcode, Vitest, Playwright. Commit lockfile; pin Node major in .nvmrc and CI. Use plain HTML/CSS/ES5-compatible JS plus XMLHttpRequest for legacy remote; no required service worker, WebSocket, modern JS or CDN assets there. Test actual Fire browser, do not infer compatibility from emulator.

One process serves production UI + APIs + socket endpoint on one origin. Default bind 127.0.0.1:3000; explicit LAN mode binds configured private interface or 0.0.0.0 with firewall and pairing. Mac only connects to ws://127.0.0.1:4455. Keep OBS password in local protected env/config ignored by Git. App stores local DB and media outside repo. No external runtime services. All commands are routed through the same server validation, authorization, and dispatch layer. Read-only overlay uses loopback and separate capability; no OBS credentials in browser responses. Use npm run dev, npm run build, npm start, npm test, npm run test:e2e. README provides macOS setup, OBS WebSocket password, firewall, IP discovery, backup, troubleshooting, demo mode and emergency manual OBS fallback.

## 4. Screens and interactions
| Route | Device | Acceptance |
|---|---|---|
| /studio | Chromebook landscape | Large 48px minimum touch targets, scene buttons with confirmed active scene, explicit recording start/pause/resume/stop, timer, mic mute, episode rundown, cue preview/apply, 4 overlay toggles, chapter/retake marker. Connection/stale/error status visible. Stop confirmed. No preview video in v0.1. |
| /prompter | Mac narrow top-center browser | Black/white, narrow readable column, adjustable font/width/WPM, play/pause, jump sections, previous/next, reading guide, keyboard controls, nonspoken cue and notes. Pauses for demos. No accidental scroll through sections. |
| /remote | Fire 7 Silk | Large 3x3 grid, previous/next/play-pause, +/- WPM, restart section, camera/demo scene shortcuts, retake marker. Status and polling. No stop-recording button required. |
| /episodes | Mac or Chromebook | Create, edit, load, duplicate, validate and import/export episode JSON/ZIP, list sections, preview spoken vs production instructions; cannot mutate active episode mid-recording. |
| /settings | Mac local admin | OBS connection test, microphone mapping, semantic scene mapping, LAN pairing and device revocation, brand settings, storage/backup location. |
| /overlay | OBS browser source, 1920x1080 transparent | Local lower third, CTA, QR, subscribe graphic; show/hide and timed auto-hide, safe-area layout. No presenter notes. |

Studio layout: top connection and recording status; episode rundown and cue panel; 6 scene buttons; recording/audio/markers row; graphics row. Default scenes: Starting Soon/Intro, Talking Head, Teaching, Live Demo + Camera, Full Demo, Slides, CTA, Outro. Map logical keys to existing OBS scene names. Missing mapping shows unavailable, never silently chooses another scene. RØDECaster audio via OBS audio input; never duplicate same USB input as global and scene audio. Window capture designated demo only, not full ultrawide. Record 16:9 canvas 1920x1080; test OBS on Mac. Scene templates and actual capture permissions are manually configured for MVP.

## 5. Data contracts
Versioned Zod schema, shared by server and modern UI. Store JSON as UTF-8; do not execute content. Episode IDs/section IDs stable UUID or safe slug; all title/script strings bounded. Episode package manifest `episode.json`, optional `assets/` (png/jpeg/webp only for MVP, validate decoded file type); no executable HTML/JS or arbitrary URL imports. `schemaVersion: 1`; reject unsupported versions with useful error. ZIP import limits: 25 MiB compressed, 75 MiB expanded, 100 entries, no path traversal/absolute paths/symlinks/duplicate names, reject invalid sizes and unexpected files, extract in temp dir then atomically commit. Store generated asset IDs, never arbitrary paths. JSON import/export supported as simplest path.

Example episode:
```json
{
  "schemaVersion": 1,
  "id": "academy-001",
  "title": "Why You Should Own Your Website",
  "youtube": {"title": "Why You Should Own Your Website", "description": "A practical introduction to website ownership."},
  "sections": [
    {"id":"hook","title":"Opening hook","mode":"scripted","spokenText":"What if you could launch your website and own it yourself?","notes":"Look into the lens.","cues":[{"type":"scene.set","sceneKey":"camera"}]},
    {"id":"demo","title":"Live demonstration","mode":"manual-demo","spokenText":"Let me show you how this works.","notes":"Open the designated demo browser window.","cues":[{"type":"scene.set","sceneKey":"demo"},{"type":"prompter.pause"},{"type":"chapter.add","title":"Live demonstration"}]},
    {"id":"cta","title":"Closing","mode":"scripted","spokenText":"Visit Launch & Own to get started.","notes":"Return to camera.","cues":[{"type":"scene.set","sceneKey":"camera"},{"type":"overlay.show","overlay":"cta","durationMs":10000}]}
  ]
}
```
Use plain text spokenText in v1 to make reading speed deterministic; optional Markdown metadata can be rendered safely separately. A manual-demo section shows its spoken lead-in but auto-scroll stays paused; presenter advances explicitly when done. Production cues never appear in public overlay. Brand profile independent from episode; CTA reads current offer rather than baking changing prices into evergreen scripts; default DIY URL https://onboard.360web.cloud and introductory service offer $299 configurable to $399 by owner, never automatically changed. Do not claim domain fees or other third-party costs are zero.

DB tables: migrations, settings (nonsecret), devices (hashed session token, role, expiry, revokedAt), episodes (id, schemaVersion, JSON, updatedAt), asset metadata (id, episodeId, file path, digest), sceneMappings (key, obsSceneName), productionSessions (id, episode snapshot, status, start/end, lastSectionId), markers (id, sessionId, type, title, recordingOffsetMs, createdAt), commandReceipts (deviceId, commandId, status, expiry). Persist last script section, settings and markers; process restart always pauses prompter and clears overlays. Recording state derives from OBS, never restored as an action. Record session ownership explicitly; external recordings can be observed but not silently adopted for chapter tracking.

Authoritative state snapshot: revision, serverTimeMs, obs {connected, stale, currentScene, scenes, inputMute, recordingActive, recordingPaused, recordingTimecode, streamingActive}, session {episodeId, sectionId, mode, status}, prompter {playing, wpm, fontPx, textWidth, anchorWord, anchorTimeMs}, overlay {visible, kind, payload, expiresAt}, lastCueResult. Client updates are commands, not arbitrary state mutations. Server increments revision, broadcasts full snapshot on connect and changes; clients discard older revisions. Use monotonic time for elapsed durations; transmit clock/anchor for render, interpolate locally, reconcile after resume/reconnect. OBS is source of truth for recording and scene; use GetRecordStatus and event resync. Recording timer must not count paused duration as video offset; chapters tied to confirmed OBS recording output duration and export YouTube timestamps with first chapter 00:00 and validated chapter spacing where possible. Markers may remain separate from chapters. Log ambiguity on external changes.

## 6. API and command processing
Same-origin JSON endpoints:
- GET /api/health (minimal, no secrets); POST /api/pair (one-time code, rate limited); POST /api/logout; GET /api/state (authenticated); POST /api/commands (authenticated); GET /api/episodes; POST /api/episodes; PUT /api/episodes/:id; POST /api/episodes/import; GET /api/episodes/:id/export; GET /api/sessions/:id/markers; GET /api/sessions/:id/chapters.txt; GET /api/settings; PUT /api/settings (admin only); POST /api/devices/:id/revoke (admin only).
- Socket.IO: authenticated handshake; `state:snapshot`, `command:result` from server, `command:submit` from modern clients using same dispatcher as HTTP; reconnect requests snapshot. Legacy remote uses XMLHttpRequest polling 1s while visible and slower when hidden (if visibility supported), JSON POST, explicit timeout, disables controls on stale status. No replay of commands queued while offline.
- Command shape `{commandId, expectedRevision?, type, payload}`. Supported types: `scene.set`, `record.start`, `record.stop`, `record.pause`, `record.resume`, `input.setMute`, `prompter.play`, `prompter.pause`, `prompter.setSpeed`, `prompter.setFont`, `prompter.seek`, `section.next`, `section.previous`, `section.restart`, `section.select`, `cue.apply`, `overlay.show`, `overlay.hide`, `chapter.add`, `retake.add`, `episode.load`. Explicit types and bounded parameters; role allowlists. No raw OBS command, no shell, no arbitrary script hooks.
- Results `{commandId, status: accepted|applied|rejected|unknown, revision, errorCode?, message?}`. Persist receipts for dedupe, serialize OBS-affecting commands; use optimistic expectedRevision for conflicting section/overlay actions. Idempotent state-setting, not toggles for OBS. On timeout reconcile with OBS; if uncertain return unknown and require operator check, never auto-retry start/stop. Reject stale command or unauthorized device. Confirmation for stop uses explicit second action and server short-lived confirmation token scoped to command and current recording session. Rate limit abuse, cap body size, CSRF/origin validation.

OBS adapter: connect, disconnect, get snapshot, list scenes/inputs, set current program scene, start/stop/pause/resume record, set input mute, get recording duration. Protocol requests: GetVersion, GetSceneList, GetCurrentProgramScene, SetCurrentProgramScene, GetRecordStatus, StartRecord, StopRecord, PauseRecord, ResumeRecord, GetInputList, GetInputMute, SetInputMute, GetStreamStatus. Subscribe CurrentProgramSceneChanged, RecordStateChanged, InputMuteStateChanged, StreamStateChanged and refresh on scene collection/scene list changes; verify exact protocol with installed version. Reconnect exponential backoff capped 10s; stale indicators, no action buffering. Mock adapter simulates states/events/failures for CI, live adapter isolated behind interface. Do not change OBS configuration or start recording at connection time.

## 7. Prompter, cue and overlay behavior
Server owns section ID and logical cursor (word index/fraction); local renderer maps word anchors to measured DOM coordinates. Adjustable WPM (60–240 default 140), font size (24–80 px), width (30–90%). requestAnimationFrame on modern display, not server scroll events. Clamp to section end, pause; do not automatically advance. Font or resize changes reflow without losing logical cursor. Keyboard shortcuts Space, left/right, up/down, only outside editing fields. Fire sends explicit play/pause after known snapshot; no blind toggle on stale state.

Cue modes: manual (no suggestions/actions), assisted default (show pending cue and explicit Apply), automatic opt-in per session (only allowlisted scene/overlay/prompter/marker actions, never recording start/stop or streaming). Section change and cursor reset committed once; cue actions ordered and individually reported; if failure stop remaining actions, show partial result, manual recovery. No fictitious transactional rollback across OBS. Previous/restart never auto-replay cue or duplicate marker. Auto mode only on explicit forward navigation, not reconnect/load. Keep cue execution IDs session/section/visit scoped; dedupe repeated requests. Manual demo entry always pauses even in manual mode. Overlay state and auto-hide scheduled server side with generation token; new overlay invalidates old timer. Overlay client receives read-only sanitized public payload via loopback capability; default transparent if stale or disconnected. QR encodes validated configured http(s) URL. No personal notes or credentials in overlay.

## 8. LAN security and recovery
Default loopback; explicit trusted LAN only, no router port forwarding/UPnP or public tunnel. Admin setup on Mac creates random short-lived one-time pairing code, with attempt limits, operator approval, per-device random session token hashed at rest, revoke/expiry; admin not granted to paired remote. HTTP on trusted private LAN is a documented MVP limitation (tokens/commands may be observed by LAN attackers); use trusted Wi-Fi, not public networks, and optional HTTPS with trusted cert for broader use. Same-origin cookie HttpOnly/SameSite=Strict; Secure when HTTPS; CSRF token and Origin checks including WebSocket handshake, Host validation against loopback and configured LAN names/IPs; read-only overlay separate credential scoped to local requests. No unauthenticated commands or state broadcast. Never log credentials. Rate-limit pairing/commands, reject unsupported actions, sanitize script rendering, restrict file storage permissions. No shell macro facility. Safe fallback: close app, manually control OBS/RØDECaster; disconnect must not stop recording. Backup DB + assets with consistent snapshot when idle. No destructive migrations without backup.

## 9. Workstreams and dependency gates
| ID | Scope / owned paths | Deliverable / gate |
|---|---|---|
| WS0 | docs/adr, spikes/ | Audit two upstreams, pin deps, confirm OBS v5 Mac, Fire HTTP compatibility and license plan. Decide adopt vs independent. |
| WS1 | apps/server foundation, packages/contracts, migrations | Local server, auth, shared state, dispatcher, mock interfaces; contract freeze before WS2–5. |
| WS2 | packages/obs-adapter | Mock + real adapter, command/event mapping, reconnect and test. |
| WS3 | apps/web/studio, settings | Touch UI, scene feedback, status, confirmation, error states. |
| WS4 | apps/web/prompter, apps/remote, packages/prompter-engine | Scroll and synchronization, legacy remote, browser test. |
| WS5 | packages/episode, packages/cue-engine, apps/web/episodes | Schema/ZIP validation, editor, cue modes, markers/export. |
| WS6 | apps/web/overlay, assets/brand, packages/overlay | Browser source, branding and configurable CTA, QR, timers. |
| WS7 | tests/e2e, docs/setup, sample-content, release | Cross-device integration, installer/runbook, actual recording rehearsal and QA report. |
WS2–6 run concurrently after WS1 contract gate; WS6 consumes overlay contract and WS5 consumes command interface. Coordinator owns cross-cutting changes and merges after review; no agent changes other workstream paths without coordination. Each workstream separate issue/branch/PR; no unapproved scope expansion. Tests accompany feature PRs, report unverified physical-device items. WS7 integrates only reviewed changes. Repo not created by this specification.

Suggested tree:
```
apps/server/  apps/web/  apps/remote/
packages/contracts/  packages/obs-adapter/  packages/prompter-engine/
packages/episode/  packages/cue-engine/  packages/overlay/
assets/brand/  sample-content/  tests/e2e/  docs/adr/  docs/setup/
```

## 10. Acceptance criteria and release checklist
- Fresh Mac install follows README; start via one command; local UI and pairing work without internet after installation; no leaked OBS secret.
- Real OBS connection: discover scenes and inputs, map 8 logical scene keys, switch at least camera/demo, observe native OBS scene change, confirm recording start/pause/resume/stop and mute feedback. Use disposable test recording; no public stream. Stop confirmation enforced.
- Three physical screens open concurrently; Chromebook command changes appear on Mac; Fire script action updates Mac prompter and Chromebook section display. If Fire browser fails, document tested model/browser and fallback (other tablet) and do not claim Fire support.
- 100 local command latency samples target p95 <300 ms for state propagation excluding OBS round trips; measured actual OBS response separately; no offline command replay. 30-minute session no unintended advance; after reconnect state correct; OBS recording continues during Studio outage.
- Import sample episode and reject malformed schema, unsupported version, traversal ZIP, oversized archives and duplicate entries. Export/import round-trip and no executable content. Episode edits during recording blocked.
- Assisted mode never automatically switches scenes; automatic mode only explicit forward cues; demo section pauses; failed cue halts and gives actionable error; previous/restart does not replay cues. Duplicate command cannot duplicate marker or restart recording.
- Overlay in OBS transparent; CTA/QR scan validated on 1080p sample; hidden on timeout; no script/notes visible. Capturing demo window does not expose prompter.
- Unauthorized and revoked devices cannot read private state or send commands; CSRF/origin, pairing brute-force, schema and rate-limit tests. Read-only overlay cannot control OBS. Secrets absent from exported packages and logs.
- Unit tests for schemas, reducers, scroll math, cue order/dedupe, reconnect, timer and marker logic; integration tests with mock OBS and HTTP/socket/polling; Playwright modern desktop + mobile viewport; physical Mac/Chromebook/Fire acceptance not replaced by simulation. CI lint, typecheck, tests, build. README notes exact tested versions and failures.
- Final deliverable: repo, lockfile, sample evergreen Academy episode, JSON schema, mock demo, install/run guide, device setup, manual OBS scene mapping, third-party notices, test report, recorded rehearsal evidence (owner verifies real hardware). No real-world testing or code implementation has occurred at spec stage.

## 11. First recording walkthrough
1. Start OBS and Studio on Mac; test connection, map scenes and audio input, set designated 16:9 capture. RØDECaster remains hardware audio controller.
2. Open /prompter at top center near camera. Open /studio on Chromebook and /remote on Fire; pair on LAN.
3. Load sample episode, choose assisted mode, verify cue mappings and overlay URL in OBS. Confirm camera, microphone, window capture, levels and sync with a short private recording.
4. Start recording from Chromebook, read hook, advance via Fire, apply demo cue from Chromebook. Prompt pauses for live demo. Resume when ready; mark retakes as needed.
5. Show CTA, return to camera, stop via confirmation. Export YouTube chapter timestamps and review recording. Do not publish from MVP.

## 12. Phase 2 candidates
Live previews (low-rate snapshots first), drag/drop pages, Companion integration, richer cue editor, voice-following teleprompter, AI episode generator, brand packs, audio MIDI integration if supported, OBS profile/scene bundle generation, desktop packaging. Keep Academy content format versioned and independent; allow other channels to reuse the tool.
