# Agent operating instructions

Read README.md, docs/MVP_SPEC.md, docs/DELIVERY.md and epic #1 (including comments) before making changes. The full specification is normative for technical requirements; DELIVERY.md supersedes its staffing/workstream numbering only.

## Claim and execution
- Identify your model, agent name, issue, intended paths, branch and starting commit in an issue comment. Read recent claims and PRs first; do not start an overlapping claim. Coordinator resolves races before coding. If one agent, self-coordinate; no minimum headcount.
- Start #2 first. #3 and #4 may run concurrently only after #2 is merged and contracts are stable. #5 follows reviewed merges. A single agent completes them in that order. If waiting, do non-overlapping review, tests, or documentation with a recorded claim.
- Use a branch per coherent slice (e.g. feat/a-foundation, feat/b-obs, feat/c-prompter). Open PRs referencing issues; split big tracks into smaller PRs. Do not close the track until all its acceptance criteria are met. Do not change another track's paths or contracts without coordination.
- Make actual code changes, run available tests, report exact results and unverified items. Never claim physical testing based on mocks. Keep lockfile and tests current. No fake progress, fabricated PRs, deployments or release claims.
- Coordinator tracks issue #1, reviews changes and integrates when authorized; owner retains hardware acceptance and release decisions. Never merge a failing or unreviewed change just to move the board. No direct main feature commits.
- Progress comment format: model | issue | branch/PR | completed | tests/evidence | blockers | next step. Before handing off, record current head and remaining tasks.

## Architecture and safety
Local-first, Node 24, Fastify, React/Vite, SQLite, Socket.IO, OBS WebSocket v5. Fire remote is plain HTML/CSS/legacy JS + HTTP polling. Use shared schema and server-only OBS credentials. Default loopback; opt-in trusted LAN with device pairing and revocation. Never expose secrets or private scripts in logs/overlays. Never auto-start/stop recording on connect, replay commands on reconnect or publish a video/live stream. Confirm stop and use assisted cues by default. Reject unsafe ZIPs and arbitrary actions. Audit upstream license and pin provenance before copying. No scope creep into Phase 2. Do not pick a project license on owner's behalf.

## Release
Use the spec checklist and #5. Physical owner rehearsal is a separate gate, not an agent simulation. Do not mark v0.1.0 released without evidence and owner acceptance.
