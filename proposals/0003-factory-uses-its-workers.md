# Proposal 0003: the factory may use its own workers internally
- Status: draft; requested by the owner on 2026-12-23, merging confirms it
- Affects: operations / CI / docs. Not the evidence core, spec, schema or packs.

## Problem

Proposal 0002 lets workers be built, stored and repaired, but leaves running a worker on real work to a person. So the factory filled a shelf that nobody used. The owner asked that every admitted worker can take part in later build rounds where it fits.

## Proposal

An admitted worker or a reviewed signed package may calculate **for the factory itself**: planning and checking build rounds.

- **Only these bytes.** Identity, version, source hash and contract hash must match the ledger or the reviewed recipe.
- **Only in the container** used for untrusted candidates: inputs in, answer out. No network, files, secrets or repository access.
- **Only checked answers.** Fixed code recomputes or cross-checks each answer before it is used. A refused answer stops dependent tasks and admission in that round.
- **Only choices the factory could already make.** Workers do not change the gate, permissions, limits or this list of tasks. They cannot approve external work.
- **Always a receipt**, kept with the ledger.

Two seed builds per round instead of all missing ones. The daily maximum of three new workers stays.

Unchanged from 0002: a person decides about real work outside the factory, publishing, production, existing code, the gate and permissions. Contracts drafted by a model stay in the trial. A checked answer is not the evidence status `proven`.

## Evidence (link bibliography ids, or say "untested")

See the pull request for run IDs. `kim-2025` (models share errors) is why answers are checked by fixed code and not by another model.

## Conformance vectors this adds or changes

None in the evidence core. `tests/factory-round.test.ts` covers wrong, missing and late answers, changed bytes, contracts and versions, bad input, repeated and altered receipts, interruption and recovery.

## Risks

- Because fixed code can recompute these answers, the workers add organisation and a practised route, not knowledge. Tasks whose answers cannot be checked this way need another proposal.
- The order of builds now depends on recorded progress. A measuring mistake delays a role, but waiting adds priority, so no role waits forever.
- Receipts grow by one file per round.
