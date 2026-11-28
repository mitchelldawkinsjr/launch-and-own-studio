# ADR 0001 — Upstream reuse decisions

Status: Accepted  
Date: 2026-11-28  
Issue: #2

## Context

MVP_SPEC §2 requires a license gate before copying or adopting teleprompter/control-surface code. Physical OBS and Fire hardware verification remains an owner gate; this ADR records software decisions that unblock Track A.

## Decisions

| Candidate | License / provenance | Decision |
|---|---|---|
| [obs-websocket-js](https://github.com/obs-websocket-community-projects/obs-websocket-js) v5.0.8 | MIT (`LICENSE.md`); npm pin `5.0.8`; git tag commit `15f515152d5c46be37343d4c74c607f5389154d7` | **Adopt** as the only OBS WebSocket client. Live adapter lands in Track B (#3). Track A ships the adapter interface + mock. |
| [Eyevinn/teleprompter](https://github.com/Eyevinn/teleprompter) | Apache-2.0 (`LICENSE`); HEAD reviewed `84d2cc32e2e037c10d04a05a0265ad3b156cccaa` | **Do not vendor**. Independent `packages/prompter-engine` in Track C. May study scroll/controller patterns; any extracted code must preserve Apache-2.0 attribution. |
| [BarrassDev/openDeck](https://github.com/BarrassDev/openDeck) | README claims MIT; GitHub `license` field null; **no LICENSE file in tree** (audit 2026-11-28) | **Skip**. Implement studio/remote controls independently. |
| [Niek/obs-web](https://github.com/Niek/obs-web) | GPL-3.0 | **Reference only** — no code copy. |
| Bitfocus Companion OBS module | Separate product | **Reference only** — optional operator fallback, not a dependency. |

## SQLite driver

Node 24.21.0 exposes `node:sqlite` (`DatabaseSync`). Prefer built-in over native addons for ARM64 macOS CI simplicity.

## Outstanding owner / hardware risks

- Real OBS WebSocket v5 on Mac (connect, scenes, record, mute) not exercised in Track A.
- Fire 7 Silk browser compatibility for `/remote` polling not tested; Track C must document model/browser or fallback.
- Project SPDX license for *this* repository is intentionally unset (owner decision).

## Consequences

Tracks B/C consume frozen contracts from `packages/contracts` and the mock OBS adapter. Live OBS wiring must stay behind `ObsAdapter` and never expose credentials to browsers.
