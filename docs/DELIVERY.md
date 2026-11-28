# MVP delivery — flexible staffing

Epic [#1](https://github.com/mitchelldawkinsjr/launch-and-own-studio/issues/1). This plan consolidates the eight technical workstreams in MVP_SPEC.md without dropping acceptance criteria.

| Track | Issue | Original scope | Gate |
|---|---|---|---|
| A | #2 | WS0 + WS1 | Start now; merged contracts unblock B/C |
| B | #3 | WS2 + WS3 | A merged |
| C | #4 | WS4 + WS5 + WS6 | A merged; use mock OBS adapter |
| D | #5 | WS7 | B/C merged; owner hardware acceptance |

## Staffing
- One agent: A → B → C → D; self-coordinate, small PRs, no artificial waits.
- Two agents: first A (second may review or perform isolated upstream research with a claim); after A, one B and one C; both assist D without overlapping edits.
- Three agents: coordinator owns A, contract review and D; builders own B and C once A lands. No separate coordinator required if only one/two agents.
- More agents: subdivide C into prompter/remote, episode/cues, graphics only after ownership and shared contracts are written in epic. Never require all workers.

## Milestones
1. Runnable mock scaffold, shared state and security contracts.
2. Usable recording controls plus synced presenter screens (B/C incremental PRs).
3. Complete episode package and overlays, chapters and retakes.
4. Real Mac/Chromebook/Fire rehearsal, documented fallbacks, owner-approved release.

## First agent prompt
```
Repository: mitchelldawkinsjr/launch-and-own-studio.
Read AGENTS.md, docs/MVP_SPEC.md, docs/DELIVERY.md, epic #1 and current claims/PRs.
Claim the earliest unblocked unowned issue, identify your model, branch and owned paths.
Start with #2 if unclaimed. Implement actual runnable code and tests; open a PR.
Use upstream libraries per the license gate; do not wait on unavailable hardware.
If working alone, continue through subsequent issues as their gates clear.
Report exact test outcomes, blockers and PR links in GitHub. No deployment or release without owner acceptance.
```

## Coordination
Epic #1 is the canonical status board. Issue comments are claims; GitHub assignees alone are insufficient when agents share the same login. Coordinator checks claims before assigning or splitting. Review and merge each gate before dependent feature work. A failed physical compatibility check remains visible until owner accepts fallback or fix.
