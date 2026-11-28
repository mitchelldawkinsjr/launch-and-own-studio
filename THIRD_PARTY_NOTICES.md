# Third-party notices

This file records provenance for dependencies and upstreams reviewed for Launch & Own Studio. Project license for this repository is not chosen in this document (owner decision).

## Runtime dependencies (pinned at install)

Exact versions live in `package-lock.json`. Summary of reviewed upstreams:

### obs-websocket-js

- Version: 5.0.8
- License: MIT
- Source: https://github.com/obs-websocket-community-projects/obs-websocket-js
- Provenance pin: git commit `15f515152d5c46be37343d4c74c607f5389154d7` (tag/release 5.0.8)
- Usage: OBS WebSocket v5 client (Track B live adapter; Track A interface only)

Copyright (c) 2016 Brendan Hagan / OBS Websocket Community

### Other npm packages

Fastify, Socket.IO, Zod, React, Vite, Vitest, and related packages are installed from the npm registry under their published SPDX licenses (typically MIT/ISC/Apache-2.0). See each package's `LICENSE` file under `node_modules/` after install.

## Evaluated, not vendored

### Eyevinn/teleprompter

- License: Apache License 2.0
- Source: https://github.com/Eyevinn/teleprompter
- Reviewed commit: `84d2cc32e2e037c10d04a05a0265ad3b156cccaa`
- Decision: not copied; independent prompter implementation planned

### BarrassDev/openDeck

- Claimed license: MIT (README)
- Source: https://github.com/BarrassDev/openDeck
- Decision: skipped — no LICENSE file present at audit time; no code copied

### Niek/obs-web

- License: GPL-3.0
- Decision: behavior/protocol reference only; no code copied

## Notices

No third-party source trees are currently vendored under this repository. When Apache-2.0 material is extracted in a later track, retain copyright, LICENSE, and NOTICE obligations here.
