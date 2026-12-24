# Proposal 0007: every round makes its own signing key
- Status: draft; requested by the owner on 2026-12-24, merging confirms it
- Affects: operations / CI / docs. Not the evidence core, spec, schema or packs.

## Problem

`repo-review` waited for two stored keys and one variable, and only a person could start its first round. All seven runs failed. It was the last workflow that needed a stored secret. Such a key can also leak, expire or be lost.

## Proposal

1. Every round makes a new Ed25519 key pair. The private half stays inside one step and is deleted. It is never uploaded.
2. The public half reaches the separate review job as a job output, not through the files under review.
3. The next round gets that public key with the journal. It checks the old packages with it, compares them with the reviewed recipe and signs them with its own key. A package that differs is held, as before.
4. A scheduled run may make the first start, if the complete history contains only failures without a journal.
5. A test refuses any workflow that depends on a stored secret. GitHub's own short-lived token is not one.

Unchanged: read-only permissions, the reviewed recipes and the separate review job. Local use with your own key still works.

## Evidence (link bibliography ids, or say "untested")

See the pull request for real rounds. `tests/catalogue-builder.test.ts` covers three rounds with different keys, a foreign key, changed code and a missing previous key.

## Conformance vectors this adds or changes

None.

## Risks

- The signature proves that a package came from this round, not who stands behind it over time. Trust across rounds rests on GitHub's record of the run and on equality with the reviewed recipe.
- The previous public key travels with the journal. Whoever can replace that artifact can replace both, but still cannot change the code: it must equal the recipe.
- After more than 30 days without a successful round the journal expires and the workflow stops, as before.
