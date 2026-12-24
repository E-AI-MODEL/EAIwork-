# Proposal 0006: one worker looks after open changes
- Status: draft; requested by the owner on 2026-12-24, merging confirms it
- Affects: operations / CI / docs. Not the evidence core, spec, schema or packs.

## Problem

The catalogue factory opens a pull request with new packages. Every promotion changes the generated README, so such a pull request soon conflicts. Its checks also wait for a person, and a newer pull request contains the older one. #107 and #108 both got stuck this way. Meanwhile the builder reported the same missing capability, `provenance-report`, every round, while a reviewed package for it lay waiting in #108.

## Proposal

The catalogue role `handoff-writer` becomes responsible. Each round it sorts all open changes: **land**, **close** or **hold** for a person.

1. Trusted code establishes the facts. A change counts as the factory's own only if the Actions bot made it in this repository, on a `candidate-factory/tree-…` branch, with whole new packages and the README and nothing else. Every package must equal the recipe reviewed in the checkout.
2. The worker sorts. A fixed rule checks the answer. A wrong answer changes nothing and switches the worker off for repair.
3. Packages to land join the existing daily promotion, after new facts and all tests on the exact result. The README is made again, never taken from the branch.
4. When main holds everything, a separate job comments on and closes the pull request.
5. A package on main takes part from the next round, if the factory has a task for it.

The factory builds the worker itself, from a hand-written contract. Until then the fixed rule decides and the gap is recorded.

**This changes one approval rule:** reviewed catalogue packages no longer wait for a person to merge them. Their recipes are already on main and were reviewed there; new recipes still need a person.

Two jobs get one permission each: planning `pull-requests: read`, closing `pull-requests: write`.

Unchanged: the gate, three attempts, three repairs, one promotion and three new workers a day, undoing a bad promotion, and the switch.

## Evidence (link bibliography ids, or say "untested")

See the pull request for real rounds. `tests/factory-changes.test.ts` and the Git rehearsal in `tests/autonomy-round.test.ts` cover foreign, incomplete, moved and altered changes, wrong and missing answers, landing beside an outdated README, and closing.

## Conformance vectors this adds or changes

None.

## Risks

- The worker sorts by facts. It does not read code or judge whether a change is a good idea.
- A landed package can wait up to a day, because there is one promotion a day.
- An undone promotion also removes the packages that came with it. A closed pull request then stays closed.
- Changes by people are listed, never touched.
