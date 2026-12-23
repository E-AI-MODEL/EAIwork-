# Proposal 0005: a round starts the next round
- Status: draft; requested by the owner on 2026-12-23, merging confirms it
- Affects: operations / CI / docs. Not the evidence core, spec, schema or packs.

## Problem

GitHub skips many scheduled runs. Every round of the autonomous builder on `main` so far was started by hand. A loop that waits for a person is not autonomous.

## Proposal

The last job of a round on `main` starts the next round, one hour after its own round began. It needs one extra permission, `actions: write`, in that job only.

- **Separate job.** It cannot write code, runs no generated code and reads no artifact.
- **One chain.** If any other round is unfinished, it starts nothing. A manual start therefore waits about a minute, not an hour.
- **Same switch.** With `AUTONOMY_ENABLED` not `true`, nothing is started and the chain ends.
- **The schedule stays**, and starts the chain again after an interruption.

Unchanged: the gate, three attempts, three repairs, three new workers and one promotion a day.

## Evidence (link bibliography ids, or say "untested")

See the pull request for a real chain on a trial branch. `tests/autonomy-next.test.ts` covers one chain, the switch, an unreadable run list, the interval and the permissions.

## Conformance vectors this adds or changes

None.

## Risks

- `actions: write` also allows cancelling or starting other workflows in this repository. The job runs only the short script from `main`.
- The job waits on a runner for most of the hour. That is free for this public repository, but would cost minutes in a private one.
- Up to 24 rounds a day, also when nothing new can be built.
- If a round is cancelled, the chain stops until the schedule or a person starts a round.
