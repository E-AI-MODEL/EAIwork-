# Proposal 0008: the factory says when it stands still
- Status: draft; requested by the owner on 2026-12-26, merging confirms it
- Affects: operations / CI / docs. Not the evidence core, spec, schema or packs.

## Problem

On 25 December every round failed for most of the day because of one test with an outdated date. The factory kept starting rounds, but nobody was told.

## Proposal

1. After three failed rounds in a row, the factory opens one issue for the owner. It names the failed job, the step and the failed tests.
2. The same happens when no round has started for four hours. A separate scheduled workflow checks this, because a stopped factory cannot report itself.
3. While the problem lasts the issue is updated without new messages. Only a different cause adds a comment.
4. After a round that succeeds, the issue is closed.

Two jobs get `issues: write`. Neither can write code or start workflows. With `AUTONOMY_ENABLED` not `true`, nothing is reported.

Unchanged: the gate, all limits, and the result of a round.

## Evidence (link bibliography ids, or say "untested")

See the pull request. `tests/factory-watch.test.ts` covers the streak, silence, cancelled and unfinished rounds, one report at a time, recovery, and misleading log text.

## Conformance vectors this adds or changes

None.

## Risks

- It names where a round failed, not why. It repairs nothing.
- GitHub also skips scheduled runs of the watcher, so silence may be noticed later than four hours.
- The first two failures are not reported, so a short outage passes unnoticed.
