# Proposal 0002: what the repository may do without a person
- Status: accepted in direction by the owner on 2026-12-23; merging confirms it
- Affects: operations / CI / docs. Not the evidence core, spec or packs.

## Problem

The owner wants EAIwork to build and repair itself without approval per step. Earlier documents say there is no permission to merge to `main` automatically, and that a passed test gives a worker no rights. Both were right for their moment. This proposal says exactly which part changes.

## Proposal

**Evidence decides, not a model and not a person per step.** A fixed gate without a model may admit a worker.

| What | Who decides |
|---|---|
| Building, rechecking, switching off and rebuilding autonomously built workers, on `autonomy/workers` | The gate |
| Bringing that tested set to `main`, at most once a day, together with the generated README | All tests, run on the exact result |
| Undoing the last promotion when `main` then fails its tests twice | The same tests |
| Changes to existing code | A person merges |
| The gate, its refused set, workflows, permissions, spec, core and security | A person merges |
| Running a worker on real work, publishing, production | A person, through the existing registry |

Limits that stay:

- **Off by default.** Only the repository variable `AUTONOMY_ENABLED` with the exact value `true` turns it on. Any other value stops it before the next round.
- **Three repairs.** After three failed repairs a worker stays off until a person decides. Other work continues.
- **Three new workers a day.**
- **Seed contracts only.** Contracts drafted by a model stay in the trial: the gate checks code against a contract, not whether the contract means anything.
- **No evidence status.** A passed gate is a code test and never `proven`.

This replaces the sentence "Er is geen toestemming om automatisch naar `main` te mergen" in the roadmap of 11 November, only for the second and third row above.

## Evidence (link bibliography ids, or say "untested")

Untested in long use. Three trial rounds on 23 December 2026 gave the same four passing workers. `kim-2025` (models share errors) is why agreement between two models is not enough and fixed examples and deliberate faults are added.

## Conformance vectors this adds or changes

None in the evidence core. `conformance/gate/refused.json` keeps its 40 refused candidates. `tests/autonomy-round.test.ts` rehearses storing, breaking, repairing, stopping, promoting and undoing with real Git.

## Risks

- Whoever can push to `autonomy/workers` can replace the ledger as a whole; it is chained, not signed.
- Tests do not show that a worker is useful. Nothing uses these workers yet.
- A promotion changes `main`, so Cloudflare deploys again, at most once a day plus one undo.
- GitHub skips scheduled runs, so rounds are irregular.
