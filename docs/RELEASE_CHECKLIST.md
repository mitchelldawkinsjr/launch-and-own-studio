# v0.1.0 release checklist

Derived from `docs/MVP_SPEC.md` §10. **Owner sign-off required before tagging.**

## Software (agent-completable)

- [x] Fresh clone installs/builds/runs with Node 24
- [x] Lockfile committed; CI lint/typecheck/test/build
- [x] Shared contracts + mock OBS path
- [x] Auth rejects unauthorized commands
- [x] Episode schema + ZIP safety unit tests
- [x] Stop confirmation for recording
- [x] THIRD_PARTY_NOTICES + ADR 0001
- [x] Sample episode `sample-content/academy-001.json`
- [x] Setup runbook `docs/setup/README.md`
- [x] Playwright e2e smoke (see `tests/e2e`; wired in CI)
- [x] Legacy remote Node tests (`npm run test:remote`)
- [x] Episode ZIP import/export UI + server validation
- [x] Episode library editor (sections, cues, JSON/ZIP package UI)
- [x] Owner rehearsal evidence template (`docs/REHEARSAL.md`)
- [x] Mock latency harness (`npm run measure:latency`) — not a substitute for live OBS
- [x] Transparent overlay + local QR (browser-source safe; physical scan still owner)
- [x] Studio cue modes (manual/assisted/automatic) + pending cue preview
- [x] Settings storage/backup path display (`DATA_DIR`)
- [ ] Project SPDX license chosen by owner (not by agents)

## Owner physical gate (blocking)

- [ ] Real OBS discovery, mapping, scene switch, record start/pause/resume/stop, mute
- [ ] Three screens concurrent (prompter + studio + remote)
- [ ] Fire 7 Silk verified **or** fallback documented (no false Fire claim)
- [ ] Overlay transparent in OBS; CTA/QR validated
- [ ] Unauthorized/revoked device checks on real LAN pairing
- [ ] Rehearsal evidence attached; no public stream
- [ ] Explicit owner acceptance to tag `v0.1.0`

Do **not** publish a release tag until the owner checklist is complete.
